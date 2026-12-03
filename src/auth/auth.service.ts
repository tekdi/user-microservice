import {
  BadGatewayException,
  BadRequestException,
  ServiceUnavailableException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { UserService } from "src/user/user.service";
import axios from "axios";
import jwt_decode from "jwt-decode";
import APIResponse from "src/common/responses/response";
import { KeycloakService } from "src/common/utils/keycloak.service";
import { APIID } from "src/common/utils/api-id.config";
import { Response } from "express";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { User } from "src/user/entities/user-entity";
import { LoggerUtil } from "src/common/logger/LoggerUtil";
import { PasswordEncryptionService } from "src/common/services/password-encryption.service";
import { CaptchaService } from "src/common/services/captcha.service";
import { SessionRevocationService } from "src/cache/session-revocation.service";

type LoginResponse = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  refresh_expires_in: number;
};
@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly keycloakService: KeycloakService,
    private readonly passwordEncryptionService: PasswordEncryptionService,
    private readonly captchaService: CaptchaService,
    private readonly sessionRevocationService: SessionRevocationService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>
  ) { }

  async login(authDto, response: Response) {
    const apiId = APIID.LOGIN;
    const { username, password, captchaToken } = authDto;

    // CAPTCHA must pass before any Keycloak call; kept outside the try so the
    // 400 is not converted into a 500 by the catch below.
    const isCaptchaValid = await this.captchaService.verify(captchaToken);
    if (!isCaptchaValid) {
      throw new BadRequestException("CAPTCHA verification failed");
    }

    try {
      // Accepts either an RSA-OAEP encrypted password (once the client fetches
      // /auth/public-key and encrypts client-side) or plaintext during rollout.
      const decryptedPassword =
        this.passwordEncryptionService.decryptIfEncrypted(password);
      const {
        access_token,
        expires_in,
        refresh_token,
        refresh_expires_in,
        token_type,
      } = await this.keycloakService.login(username, decryptedPassword);

      const res = {
        access_token,
        refresh_token,
        expires_in,
        refresh_expires_in,
        token_type,
      };

      return APIResponse.success(
        response,
        apiId,
        res,
        HttpStatus.OK,
        "Auth Token fetched Successfully."
      );
    } catch (error) {
      if (error.response && error.response.status === 401) {
        throw new NotFoundException("Invalid username or password");
      } else {
        const errorMessage = error?.message || "Something went wrong";
        return APIResponse.error(
          response,
          apiId,
          "Internal Server Error",
          `Error : ${errorMessage}`,
          HttpStatus.INTERNAL_SERVER_ERROR
        );
      }
    }
  }

  public async getUserByAuth(request: any, tenantId, response: Response) {
    const apiId = APIID.USER_AUTH;
    try {
      const decoded: any = jwt_decode(request.headers.authorization);
      const username = decoded.preferred_username;
      const data = await this.userService
        .findUserDetails(null, username, tenantId);

      // Update lastLogin timestamp for the user (stored in UTC/GMT)
      if (data && data.userId) {
        await this.userRepository.update(
          { userId: data.userId },
          { lastLogin: new Date() } // Stored as UTC/GMT in timestamptz column
        );
      }

      // Send response to the client first (low latency)
      const apiResponse = APIResponse.success(
        response,
        apiId,
        data,
        HttpStatus.OK,
        "User fetched by auth token Successfully."
      );

      // Publish user login event to Kafka asynchronously - after response is sent to client
      // Using 'login' event type which only sends lastLogin timestamp (lightweight)
      if (data && data.userId) {
        this.userService
          .publishUserEvent('login', data.userId, apiId)
          .catch(error => {
            // Log error but don't block - Kafka failures shouldn't affect auth flow
            LoggerUtil.error(
              `Failed to publish user login event to Kafka for ${username}`,
              `Error: ${error.message}`,
              apiId
            );
          });
      }
    } catch (e) {
      const errorMessage = e?.message || "Something went wrong";
      return APIResponse.error(
        response,
        apiId,
        "Internal Server Error",
        `Error : ${errorMessage}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  async refreshToken(
    refreshToken: string,
    response: Response
  ) {
    const apiId = APIID.REFRESH;
    const { access_token, expires_in, refresh_token, refresh_expires_in } =
      await this.keycloakService.refreshToken(refreshToken).catch(() => {
        throw new UnauthorizedException();
      });

    const res = {
      access_token,
      refresh_token,
      expires_in,
      refresh_expires_in,
    };
    return APIResponse.success(
      response,
      apiId,
      res,
      HttpStatus.OK,
      "Refresh Token fetched Successfully."
    );
  }

  async logout(
    refreshToken: string,
    user: { sid?: string; userId?: string; exp?: number },
    response: Response
  ) {
    const apiId = APIID.LOGOUT;

    const sid = user?.sid;
    if (!sid) {
      throw new BadRequestException("Session id missing in access token");
    }

    // The refresh token must belong to the same session/user as the access
    // token, so one user cannot terminate another user's session. The token
    // itself is validated by Keycloak; we only compare identifying claims.
    let refreshClaims: any;
    try {
      refreshClaims = jwt_decode(refreshToken);
    } catch {
      throw new BadRequestException("Invalid refresh token");
    }
    const refreshSid = refreshClaims?.sid || refreshClaims?.session_state;
    if (refreshSid !== sid || refreshClaims?.sub !== user.userId) {
      throw new UnauthorizedException();
    }

    // 1. Block the session locally first so the old access token is rejected
    //    immediately. If Redis is unavailable we cannot guarantee that, so
    //    fail without reporting a successful logout.
    try {
      await this.sessionRevocationService.revoke(
        sid,
        this.sessionRevocationService.computeTtlSeconds(user.exp)
      );
    } catch (error) {
      LoggerUtil.error(
        "Failed to store revoked session",
        error?.message,
        apiId
      );
      throw new ServiceUnavailableException(
        "Unable to complete logout, please try again"
      );
    }

    // 2. Terminate the Keycloak session. The local block stays in place even
    //    if this fails; the call is idempotent so the client can retry.
    try {
      const logout = await this.keycloakService.logout(refreshToken);
      return APIResponse.success(
        response,
        apiId,
        logout,
        HttpStatus.OK,
        "Logged Out Successfully."
      );
    } catch (error) {
      const status = error?.response?.status;
      const kcError = error?.response?.data?.error;
      if (status === 400 && kcError === "invalid_grant") {
        // Keycloak session already ended/expired: logout goal is met.
        return APIResponse.success(
          response,
          apiId,
          {},
          HttpStatus.OK,
          "Logged Out Successfully."
        );
      }
      // Never include the refresh token, client secret or Keycloak payload.
      LoggerUtil.error(
        "Keycloak logout failed",
        `status=${status ?? "n/a"} error=${kcError ?? error?.code ?? "unknown"}`,
        apiId
      );
      throw new BadGatewayException(
        "Logout could not be completed with the identity provider, please retry"
      );
    }
  }
}
