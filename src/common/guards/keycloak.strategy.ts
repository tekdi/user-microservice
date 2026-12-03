import { ExtractJwt, Strategy } from "passport-jwt";
import { PassportStrategy } from "@nestjs/passport";
import { Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SessionRevocationService } from "src/cache/session-revocation.service";
import { LoggerUtil } from "src/common/logger/LoggerUtil";

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, "jwt-keycloak") {
  constructor(
    configService: ConfigService,
    private readonly sessionRevocationService: SessionRevocationService
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get("KEYCLOAK_REALM_RSA_PUBLIC_KEY"),
    });
  }

  async validate(payload: any) {
    // Signature and expiry are already verified by passport-jwt at this point.
    // Reject access tokens that belong to a session revoked by /auth/logout.
    const sid = payload.sid || payload.session_state;
    if (sid) {
      let revoked = false;
      try {
        revoked = await this.sessionRevocationService.isRevoked(sid);
      } catch (error) {
        LoggerUtil.error(
          "Session revocation check failed",
          error instanceof Error ? error.message : String(error),
          "JwtStrategy"
        );
        if (this.sessionRevocationService.isFailClosed()) {
          throw new UnauthorizedException();
        }
      }
      if (revoked) {
        throw new UnauthorizedException();
      }
    }

    /**
     * This can be obtained via req.user in the Controllers
     * This is where we validate that the user is valid and delimit the payload returned to req.user
     */
    return {
      userId: payload.sub,
      name: payload.name,
      username: payload.preferred_username,
      sid,
      exp: payload.exp,
    };
  }
}
