import { BadRequestException, HttpStatus, Injectable } from "@nestjs/common";
import { AuditLoggerService } from "@tekdi/audit-logger/nestjs";
import { User } from "./entities/user-entity";
import { FieldValues } from "src/fields/entities/fields-values.entity";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, ILike, In, Repository } from "typeorm";
import { tenantRoleMappingDto, UserCreateDto } from "./dto/user-create.dto";
import jwt_decode from "jwt-decode";
import {
  getKeycloakAdminToken,
  invalidateKeycloakAdminToken,
  createUserInKeyCloak,
  updateUserInKeyCloak,
  checkIfUsernameExistsInKeycloak,
  updateUserEnabledStatusInKeycloak,
  checkIfEmailExistsInKeycloak,
} from "src/common/utils/keycloak.adapter.util";
import { ErrorResponse } from "src/error-response";
import { SuccessResponse } from "src/success-response";
import { CohortMembers } from "src/cohortMembers/entities/cohort-member.entity";
import { isUUID } from "class-validator";
import { ExistUserDto, SuggestUserDto, UserSearchDto } from "./dto/user-search.dto";
import { HierarchicalLocationFiltersDto } from "./dto/user-hierarchical-search.dto";
import { UserHierarchyViewDto } from "./dto/user-hierarchy-view.dto";
import { UserTenantMapping, UserTenantMappingStatus } from "src/userTenantMapping/entities/user-tenant-mapping.entity";
import { UserRoleMapping } from "src/rbac/assign-role/entities/assign-role.entity";
import { Tenants } from "src/userTenantMapping/entities/tenant.entity";
import { Cohort } from "src/cohort/entities/cohort.entity";
import { Role } from "src/rbac/role/entities/role.entity";
import { UserData } from "./user.controller";
import APIResponse from "src/common/responses/response";
import { Request, Response, query } from "express";
import { APIID } from "src/common/utils/api-id.config";
import { FieldsService } from "src/fields/fields.service";
import { buildCustomFieldExists } from "src/fields/customFieldExists";
import { CacheService } from "../cache/cache.service";
import { hashCacheKey } from "../cache/cache-key.util";
import { RoleService } from "src/rbac/role/role.service";
import { CustomFieldsValidation } from "@utils/custom-field-validation";
import { NotificationRequest } from "@utils/notification.axios";
import { JwtUtil } from "@utils/jwt-token";
import { ConfigService } from "@nestjs/config";
import { formatTime } from "@utils/formatTimeConversion";
import { API_RESPONSES } from "@utils/response.messages";
import { TokenExpiredError, JsonWebTokenError, verify as jwtVerify } from "jsonwebtoken";
import { CohortAcademicYearService } from "src/cohortAcademicYear/cohortAcademicYear.service";
import { AcademicYearService } from "src/academicyears/academicyears.service";
import { LoggerUtil } from "src/common/logger/LoggerUtil";
import { AuthUtils } from "@utils/auth-util";
import { getAuditContext } from "@utils/audit-helper";
import { requestContext } from "@utils/request-context";


import { OtpSendDTO } from "./dto/otpSend.dto";
import { OtpVerifyDTO } from "./dto/otpVerify.dto";
import {
  SIGNUP_TOKEN_HEADER,
  checkSignupToken,
  deriveSignupTokenSecret,
  issueSignupToken,
} from "./utils/signup-token.util";
import { SendPasswordResetOTPDto } from "./dto/passwordReset.dto";
import { ActionType, UserUpdateDTO } from "./dto/user-update.dto";
import { randomInt } from 'crypto';
// UUID type - avoiding deprecated AWS SDK v2 types
type UUID = string;
import { AutomaticMemberService } from "src/automatic-member/automatic-member.service";
import { KafkaService } from "src/kafka/kafka.service";
import { PasswordEncryptionService } from "src/common/services/password-encryption.service";
import { CaptchaService } from "src/common/services/captcha.service";
import { KeycloakService } from "src/common/utils/keycloak.service";
import { DistrictUserCountDto } from "./dto/district-user-count.dto";
import { USER_FIELD_IDS } from "./user.constants";

interface UpdateField {
  userId: string; // Required
  firstName?: string; // Optional
  lastName?: string; // Optional
  username?: string; // Optional
  email?: string; // Optional
}
const USERLIST_TTL_SECONDS = 180; // userlist:{tenantId}, 3 min
const USER_CORE_TTL_SECONDS = 900; // GET /read/:userId, 15 min

@Injectable()
export class UserService {
  axios = require("axios");
  jwt_password_reset_expires_In: any;
  jwt_secret: any;
  reset_frontEnd_url: any;
  //SMS notification
  private readonly otpExpiry: number;
  private readonly otpDigits: number;
  private readonly smsKey: string;
  private readonly staticOtpEnabled: boolean;
  private readonly staticOtp: string;
  private readonly dataSource: DataSource;
  private readonly msg91TemplateKey: string;
  // Learner self-signup: proof of OTP verification required by create
  private readonly signupOtpRequired: boolean;
  private readonly signupTokenExpiresIn: string;
  private readonly signupTokenSecret: string;

  constructor(
    // private axiosInstance: AxiosInstance,
    @InjectRepository(User)
    private usersRepository: Repository<User>,
    @InjectRepository(FieldValues)
    private fieldsValueRepository: Repository<FieldValues>,
    @InjectRepository(CohortMembers)
    private cohortMemberRepository: Repository<CohortMembers>,
    @InjectRepository(UserTenantMapping)
    private userTenantMappingRepository: Repository<UserTenantMapping>,
    @InjectRepository(Tenants)
    private tenantsRepository: Repository<Tenants>,
    @InjectRepository(UserRoleMapping)
    private userRoleMappingRepository: Repository<UserRoleMapping>,
    @InjectRepository(Role)
    private roleRepository: Repository<Role>,
    private fieldsService: FieldsService,
    private readonly roleService: RoleService,
    private readonly notificationRequest: NotificationRequest,
    private readonly jwtUtil: JwtUtil,
    private readonly keycloakService: KeycloakService,
    private readonly captchaService: CaptchaService,
    private configService: ConfigService,
    private academicYearService: AcademicYearService,
    private readonly cohortAcademicYearService: CohortAcademicYearService,
    private readonly authUtils: AuthUtils,
    private readonly automaticMemberService: AutomaticMemberService,
    private readonly kafkaService: KafkaService,
    private readonly cacheService: CacheService,
    private readonly auditLoggerService: AuditLoggerService,
    private readonly passwordEncryptionService: PasswordEncryptionService,
    dataSource: DataSource
  ) {
    this.jwt_secret = this.configService.get<string>("RBAC_JWT_SECRET");
    this.jwt_password_reset_expires_In = this.configService.get<string>(
      "PASSWORD_RESET_JWT_EXPIRES_IN"
    );
    this.reset_frontEnd_url =
      this.configService.get<string>("RESET_FRONTEND_URL");
    this.otpExpiry = this.configService.get<number>('OTP_EXPIRY') || 10; // default: 10 minutes
    this.otpDigits = this.configService.get<number>('OTP_DIGITS') || 6;
    this.smsKey = this.configService.get<string>('SMS_KEY');
    this.staticOtpEnabled = this.configService.get<string>('STATIC_OTP_ENABLED') === 'true';
    this.staticOtp = this.configService.get<string>('STATIC_OTP') || '1234';
    this.msg91TemplateKey = this.configService.get<string>('MSG91_TEMPLATE_KEY');
    this.dataSource = dataSource; // Store dataSource in class property
    this.signupOtpRequired =
      this.configService.get<string>("SIGNUP_OTP_REQUIRED") === "true";
    this.signupTokenExpiresIn =
      this.configService.get<string>("SIGNUP_TOKEN_EXPIRES_IN") || "30m";
    this.signupTokenSecret = this.jwt_secret
      ? deriveSignupTokenSecret(this.jwt_secret)
      : undefined;
  }

  private emitAuditSafely(event: any): void {
    try {
      this.auditLoggerService.emit(event);
    } catch (err: any) {
      LoggerUtil.error(`Audit emission failed: ${err?.message || err}`, "", "AuditLogger");
    }
  }

  // Entity metadata is immutable per deploy, so compute once per process — no
  // Redis involved.
  private coreColumnNamesMemo: string[] | null = null;

  public async getCoreColumnNames() {
    if (!this.coreColumnNamesMemo) {
      const userMetadata = this.dataSource.getMetadata(User);
      this.coreColumnNamesMemo = userMetadata.columns.map((column) => column.propertyName);
    }
    return this.coreColumnNamesMemo;
  }


  public async sendPasswordResetLink(
    username: string,
    redirectUrl: string,
    response: Response
  ) {
    const apiId = APIID.USER_RESET_PASSWORD_LINK;
    try {
      // Fetch user details
      const userData: any = await this.findUserDetails(null, username);
      if (!userData) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.NOT_FOUND,
          API_RESPONSES.USERNAME_NOT_FOUND,
          HttpStatus.NOT_FOUND
        );
      }
      // Determine email address
      let emailOfUser = userData?.email;
      if (!emailOfUser) {
        const createdByUser = await this.usersRepository.findOne({
          where: { userId: userData.createdBy },
        });
        emailOfUser = createdByUser?.email;
      }
      if (!emailOfUser) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.EMAIL_NOT_FOUND_FOR_RESET,
          HttpStatus.BAD_REQUEST
        );
      }

      //Generate Token for password Reset
      const tokenPayload = {
        sub: userData.userId,
        email: emailOfUser,
      };
      const jwtExpireTime = this.jwt_password_reset_expires_In;
      const jwtSecretKey = this.jwt_secret;
      const frontEndUrl = `${this.reset_frontEnd_url}/reset-password`;
      const resetToken = await this.jwtUtil.generateTokenForForgotPassword(
        tokenPayload,
        jwtExpireTime,
        jwtSecretKey
      );

      // Format expiration time
      const time = formatTime(jwtExpireTime);
      const programName = userData?.tenantData[0]?.tenantName;
      const capilatizeFirstLettterOfProgram = programName
        ? programName.charAt(0).toUpperCase() + programName.slice(1)
        : "Learner Account";

      //Send Notification
      const notificationPayload = {
        isQueue: false,
        context: "USER",
        key: "OnForgotPasswordReset",
        replacements: {
          "{username}": userData?.firstName + " " + userData?.lastName,
          "{resetToken}": resetToken,
          "{programName}": capilatizeFirstLettterOfProgram,
          "{expireTime}": time,
          "{frontEndUrl}": frontEndUrl,
          "{redirectUrl}": redirectUrl,
        },
        email: {
          receipients: [emailOfUser],
        },
      };

      const mailSend = await this.notificationRequest.sendNotification(
        notificationPayload
      );

      if (mailSend?.result?.email?.errors.length > 0) {
        LoggerUtil.error(
          `${API_RESPONSES.BAD_REQUEST}`,
          `Error: ${API_RESPONSES.RESET_PASSWORD_LINK_FAILED}`,
          apiId
        );
        return APIResponse.error(
          response,
          apiId,
          mailSend?.result?.email?.errors,
          API_RESPONSES.RESET_PASSWORD_LINK_FAILED,
          HttpStatus.BAD_REQUEST
        );
      }

      return await APIResponse.success(
        response,
        apiId,
        { email: emailOfUser },
        HttpStatus.OK,
        API_RESPONSES.RESET_PASSWORD_LINK_SUCCESS
      );
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.INTERNAL_SERVER_ERROR}`,
        `Error: ${e.message}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.INTERNAL_SERVER_ERROR,
        `Error : ${e.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  async forgotPassword(
    body: any,
    response: Response<any, Record<string, any>>
  ) {
    const apiId = APIID.USER_FORGOT_PASSWORD;
    try {
      const jwtSecretKey = this.jwt_secret;
      const decoded = await this.jwtUtil.validateToken(
        body.token,
        jwtSecretKey
      );
      const userDetail = await this.usersRepository.findOne({
        where: { userId: decoded.sub },
      });
      if (!userDetail) {
        LoggerUtil.error(
          `${API_RESPONSES.NOT_FOUND}`,
          API_RESPONSES.USERNAME_NOT_FOUND,
          apiId
        );
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.NOT_FOUND,
          API_RESPONSES.USER_NOT_FOUND,
          HttpStatus.NOT_FOUND
        );
      }
      const userData: any = await this.findUserDetails(
        null,
        userDetail.username
      );
      const keycloakResponse = await getKeycloakAdminToken();
      const keyClocktoken = keycloakResponse.data.access_token;
      let apiResponse: any;
      try {
        apiResponse = await this.resetKeycloakPassword(
          userData,
          keyClocktoken,
          body.newPassword,
          userDetail.userId
        );
        //update tempPassword status
        if (apiResponse?.statusCode === 204) {
          if (userData.temporaryPassword) {
            await this.usersRepository.update(userData.userId, {
              temporaryPassword: false,
            });
          }
        }
      } catch (e) {
        LoggerUtil.error(
          `${API_RESPONSES.INTERNAL_SERVER_ERROR}`,
          `Error: ${e.message}`,
          apiId
        );

        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.INTERNAL_SERVER_ERROR,
          `Error : ${e?.response?.data.error}`,
          HttpStatus.INTERNAL_SERVER_ERROR
        );
      }

      return await APIResponse.success(
        response,
        apiId,
        {},
        HttpStatus.OK,
        API_RESPONSES.FORGOT_PASSWORD_SUCCESS
      );
    } catch (e) {
      if (e instanceof TokenExpiredError) {
        // Handle the specific case where the token is expired
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.LINK_EXPIRED,
          API_RESPONSES.INVALID_LINK,
          HttpStatus.UNAUTHORIZED
        );
      } else if (e.name === "InvalidTokenError") {
        // Handle the case where the token is invalid
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.INVALID_TOKEN,
          API_RESPONSES.UNAUTHORIZED,
          HttpStatus.UNAUTHORIZED
        );
      } else if (e instanceof JsonWebTokenError) {
        // Handle the case where the token is invalid
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.INVALID_TOKEN,
          API_RESPONSES.UNAUTHORIZED,
          HttpStatus.UNAUTHORIZED
        );
      }
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.INTERNAL_SERVER_ERROR,
        `Error : ${e?.response?.data.error}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  async searchUser(
    tenantId: string,
    response: any,
    userSearchDto: UserSearchDto,
    includeCustomFields: boolean = true
  ) {
    const apiId = APIID.USER_LIST;
    const request = requestContext.getStore() as any;
    try {
      const findData = await this.findAllUserDetails(userSearchDto, tenantId, includeCustomFields);
      if (findData === false) {
        LoggerUtil.error(
          `${API_RESPONSES.NOT_FOUND}: ${request.url}`,
          API_RESPONSES.USER_NOT_FOUND,
          apiId
        );
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.USER_NOT_FOUND,
          API_RESPONSES.NOT_FOUND,
          HttpStatus.NOT_FOUND
        );
      }
      LoggerUtil.log(API_RESPONSES.USER_GET_SUCCESSFULLY, apiId);
      return await APIResponse.success(
        response,
        apiId,
        findData,
        HttpStatus.OK,
        API_RESPONSES.USER_GET_SUCCESSFULLY
      );
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}: ${request.url}`,
        `Error: ${e.message}`,
        apiId
      );

      const errorMessage = e.message || API_RESPONSES.SERVER_ERROR;
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  /**
 * Multi-tenant user list service function
 * Fetches user hierarchy by email
 */
  async searchUserMultiTenant(
    tenantId: string,
    response: any,
    userHierarchyViewDto: UserHierarchyViewDto
  ) {
    const apiId = APIID.USER_HIERARCHY_VIEW;
    const { email } = userHierarchyViewDto;

    // Step 1: Fetch tenant from Tenants table
    const tenant = await this.tenantsRepository.findOne({
      where: { tenantId: tenantId }
    });

    if (!tenant) {
      return APIResponse.error(
        response,
        apiId,
        "Tenant not found",
        API_RESPONSES.TENANT_NOT_FOUND,
        HttpStatus.NOT_FOUND
      );
    }

    // Step 2: Fetch parent tenant using parentId
    if (!tenant.parentId) {
      return APIResponse.error(
        response,
        apiId,
        "Parent tenant not configured",
        "This tenant does not have a parent tenant configured",
        HttpStatus.BAD_REQUEST
      );
    }

    const parentTenant = await this.tenantsRepository.findOne({
      where: { tenantId: tenant.parentId }
    });

    if (!parentTenant) {
      return APIResponse.error(
        response,
        apiId,
        "Parent tenant not found",
        `Parent tenant with ID ${tenant.parentId} not found`,
        HttpStatus.NOT_FOUND
      );
    }

    // Step 3: Extract domain from email
    const emailDomain = email.split('@')[1];
    
    if (!emailDomain) {
      return APIResponse.error(
        response,
        apiId,
        "Invalid email format",
        "Email must contain a valid domain",
        HttpStatus.BAD_REQUEST
      );
    }

    // Step 4: Compare email domain with parent tenant domain
    if (emailDomain.toLowerCase() !== parentTenant.domain.toLowerCase()) {
      LoggerUtil.error(
        `Domain mismatch: Email domain '${emailDomain}' does not match parent tenant domain '${parentTenant.domain}'`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        `Email domain mismatch. Expected domain: ${parentTenant.domain}, but got: ${emailDomain}`,
        "Domain validation failed",
        HttpStatus.FORBIDDEN
      );
    }

    LoggerUtil.log(`Domain validation passed for tenant ${tenantId} with parent tenant ${parentTenant.tenantId} (domain: ${parentTenant.domain})`);

    // Create search DTO with email filter
    const userSearchDto: UserSearchDto = {
      limit: 0,
      offset: 0,
      filters: {
        email: [email]
      }
    } as any;

    let searchUserData = await this.findAllUserDetails(userSearchDto, null, false);

    if (!(searchUserData && searchUserData.getUserDetails?.length)) {
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.USER_NOT_FOUND,
        API_RESPONSES.NOT_FOUND,
        HttpStatus.NOT_FOUND
      );
    }

    // Get only the first user from the results
    const firstUser = searchUserData.getUserDetails[0];

    // Fetch and assign custom fields
    const parentTenantCustomFieldData = await this.fieldsService.getCustomFieldDetails(firstUser.userId, 'Users', false);
    firstUser.customFields = parentTenantCustomFieldData || [];

    // Fetch tenant and role data grouped by tenant
    const tenantRoleData = await this.userTenantRoleData(firstUser.userId);

    // Transform tenantRoleData to match the required structure
    // Filter out tenants without roles and map to the expected format
    const tenantData = tenantRoleData
      .filter((tenant: any) => tenant.roles && Array.isArray(tenant.roles) && tenant.roles.length > 0)
      .map((tenant: any) => ({
        tenantId: tenant.tenantId,
        tenantName: tenant.tenantName,
        tenantStatus: tenant.tenantStatus || null,
        roleData: tenant.roles.map((role: any) => ({
          roleId: role.roleId,
          roleName: role.roleName
        }))
      }));

    // Remove tenantId, total_count, old role field, and tenantStatus from the response
    delete firstUser.tenantId;
    delete firstUser.total_count;
    delete firstUser.role;
    delete firstUser.tenantStatus;

    // Add tenantData to user object
    firstUser.tenantData = tenantData;

    LoggerUtil.log(API_RESPONSES.USER_HIERARCHY_VIEW_SUCCESS, apiId);
    return await APIResponse.success(
      response,
      apiId,
      { user: firstUser },
      HttpStatus.OK,
      API_RESPONSES.USER_HIERARCHY_VIEW_SUCCESS
    );
  }


  // async findAllUserDetails1(userSearchDto, tenantId?: string, includeCustomFields: boolean = true) {
  //   let { limit, offset, filters, exclude, sort } = userSearchDto;
  //   let excludeCohortIdes;
  //   let excludeUserIdes;

  //   offset = offset ? `OFFSET ${offset}` : "";
  //   limit = limit ? `LIMIT ${limit}` : "";
  //   const result = {
  //     totalCount: 0,
  //     getUserDetails: [],
  //   };

  //   let whereCondition = `WHERE`;
  //   let index = 0;
  //   const searchCustomFields: any = {};

  //   const userAllKeys = this.usersRepository.metadata.columns.map(
  //     (column) => column.propertyName
  //   );
  //   const userKeys = userAllKeys.filter(
  //     (key) => key !== "district" && key !== "state"
  //   );

  //   if (filters && Object.keys(filters).length > 0) {
  //     //Fwtch all core fields
  //     let coreFields = await this.getCoreColumnNames();
  //     const allCoreField = [...coreFields, 'fromDate', 'toDate', 'role', 'tenantId', 'name'];

  //     for (const [key, value] of Object.entries(filters)) {
  //       //Check request filter are proesent on core file or cutom fields
  //       if (allCoreField.includes(key)) {
  //         if (index > 0 && index < Object.keys(filters).length) {
  //           whereCondition += ` AND `;
  //         }
  //         switch (key) {
  //           case "firstName":
  //           case "name":
  //             whereCondition += ` U."${key}" ILIKE '%${value}%'`;
  //             index++;
  //             break;

  //           case "status":
  //           case "email":
  //           case "username":
  //           case "userId":
  //             if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
  //               const status = value.map((item) => `'${item.trim().toLowerCase()}'`).join(",");
  //               whereCondition += ` U."${key}" IN(${status})`;
  //             } else {
  //               if (key === "username") {
  //                 whereCondition += ` U."${key}" ILIKE '${value}'`;
  //               } else {
  //                 whereCondition += ` U."${key}" = '${value}'`;
  //               }
  //             }
  //             index++;
  //             break;

  //           case "role":
  //             whereCondition += ` R."name" = '${value}'`;
  //             index++;
  //             break;

  //           case "status":
  //             whereCondition += ` U."status" IN('${value}')`;
  //             index++;

  //           case "fromDate":
  //             whereCondition += ` DATE(U."createdAt") >= '${value}'`;
  //             index++;
  //             break;

  //           case "toDate":
  //             whereCondition += ` DATE(U."createdAt") <= '${value}'`;
  //             index++;
  //             break;

  //           case "tenantId":
  //             whereCondition += `UTM."tenantId" = '${value}'`;
  //             index++;
  //             break;

  //           default:
  //             whereCondition += ` U."${key}" = '${value}'`;
  //             index++;
  //             break;
  //         }
  //       } else {
  //         //For custom field store the data in key value pear
  //         searchCustomFields[key] = value;
  //       }
  //     }
  //   }

  //   if (exclude && Object.keys(exclude).length > 0) {
  //     Object.entries(exclude).forEach(([key, value]) => {
  //       if (key == "cohortIds") {
  //         excludeCohortIdes = value;
  //       }
  //       if (key == "userIds") {
  //         excludeUserIdes = value;
  //       }
  //     });
  //   }

  //   let orderingCondition = "";
  //   if (sort && Object.keys(sort).length > 0) {
  //     orderingCondition = `ORDER BY U."${sort[0]}" ${sort[1]}`;
  //   }

  //   let getUserIdUsingCustomFields;

  //   //If source config in source details from fields table is not exist then return false
  //   if (Object.keys(searchCustomFields).length > 0) {

  //     const context = "USERS";
  //     getUserIdUsingCustomFields =
  //       await this.fieldsService.filterUserUsingCustomFieldsOptimized(
  //         context,
  //         searchCustomFields
  //       );

  //     if (getUserIdUsingCustomFields == null) {
  //       return false;
  //     }
  //   }

  //   if (getUserIdUsingCustomFields && getUserIdUsingCustomFields.length > 0) {
  //     const userIdsDependsOnCustomFields = getUserIdUsingCustomFields
  //       .map((userId) => `'${userId}'`)
  //       .join(",");
  //     whereCondition += `${index > 0 ? " AND " : ""} U."userId" IN (${userIdsDependsOnCustomFields})`;
  //     index++;
  //   }

  //   const userIds =
  //     excludeUserIdes?.length > 0
  //       ? excludeUserIdes.map((userId) => `'${userId}'`).join(",")
  //       : null;

  //   const cohortIds =
  //     excludeCohortIdes?.length > 0
  //       ? excludeCohortIdes.map((cohortId) => `'${cohortId}'`).join(",")
  //       : null;

  //   if (userIds || cohortIds) {
  //     const userCondition = userIds ? ` U."userId" NOT IN (${userIds})` : "";
  //     const cohortCondition = cohortIds
  //       ? `CM."cohortId" NOT IN (${cohortIds})`
  //       : "";
  //     const combinedCondition = [userCondition, cohortCondition]
  //       .filter(String)
  //       .join(" AND ");
  //     whereCondition += (index > 0 ? " AND " : "") + combinedCondition;
  //   } else if (index === 0) {
  //     whereCondition = "";
  //   }

  //   // Apply tenant filtering conditionally if tenantId is provided from headers
  //   if (tenantId && tenantId.trim() !== '') {
  //     if (index === 0 && whereCondition === "") {
  //       whereCondition = `WHERE UTM."tenantId" = '${tenantId}'`;
  //     } else {
  //       whereCondition += ` AND UTM."tenantId" = '${tenantId}'`;
  //     }
  //     LoggerUtil.log(`Applying tenant filter for tenantId: ${tenantId}`, APIID.USER_LIST);
  //   } else {
  //     LoggerUtil.warn(`No tenantId provided - returning users from all tenants`, APIID.USER_LIST);
  //   }

  //   //Get user core fields data
  //   const query = `SELECT U."userId",U."enrollmentId", U."username",U."email", U."firstName", U."name",UTM."tenantId", U."middleName", U."lastName", U."gender", U."dob", R."name" AS role, U."mobile", U."createdBy",U."updatedBy", U."createdAt", U."updatedAt", U."status", UTM."status" AS "tenantStatus", COUNT(*) OVER() AS total_count 
  //     FROM  public."Users" U
  //     LEFT JOIN public."CohortMembers" CM 
  //     ON CM."userId" = U."userId"
  //     LEFT JOIN public."UserRolesMapping" UR
  //     ON UR."userId" = U."userId"
  //     LEFT JOIN public."UserTenantMapping" UTM
  //     ON UTM."userId" = U."userId"
  //     LEFT JOIN public."Roles" R
  //     ON R."roleId" = UR."roleId" ${whereCondition} GROUP BY U."userId",UTM."tenantId", UTM."status", R."name" ${orderingCondition} ${offset} ${limit}`;
  //   const userDetails = await this.usersRepository.query(query);

  //   if (userDetails.length > 0) {
  //     result.totalCount = parseInt(userDetails[0].total_count, 10);

  //     // OPTIMIZED: Conditionally fetch custom fields only when requested
  //     if (includeCustomFields) {
  //       // OPTIMIZED: Batch fetch custom fields for all users in one query (instead of N+1 queries)
  //       const userIds = userDetails.map(user => user.userId);
  //       const bulkCustomFields = await this.fieldsService.getBulkCustomFieldDetails(
  //         userIds, 'Users'
  //       );

  //       // Map custom fields back to users (in-memory operation - fast!)
  //       for (const userData of userDetails) {
  //         const customFields = bulkCustomFields[userData.userId] || [];

  //         userData["customFields"] = Array.isArray(customFields)
  //           ? customFields.map((data) => ({
  //             fieldId: data?.fieldId,
  //             label: data?.label,
  //             selectedValues: data?.selectedValues,
  //             type: data?.type,
  //           }))
  //           : [];

  //         result.getUserDetails.push(userData);
  //       }
  //     } else {
  //       // Skip custom fields fetch - much faster for listing
  //       for (const userData of userDetails) {
  //         userData["customFields"] = [];
  //         result.getUserDetails.push(userData);
  //       }
  //     }
  //   } else {
  //     return false;
  //   }
  //   return result;
  // }
  // Full response cache of the POST /list search under userlist:{tenantId}.
  // The tenant-less caller (domain email lookup) bypasses the cache: no
  // tenant to key by, and it feeds an auth-adjacent flow that must not be
  // cached. `false` (no results) is never cached.
  //
  // A free-text `filters.search` (partial match across username/name/firstName)
  // is high-cardinality and rarely repeats — caching it would fill the store
  // with near-unique keys that almost never hit. So a search request bypasses
  // the cache entirely and runs the live query.
  async findAllUserDetails(userSearchDto, tenantId?: string, includeCustomFields: boolean = true) {
    if (!tenantId || tenantId.trim() === "" || userSearchDto?.filters?.search || userSearchDto?.filters?.firstName) {
      return this.findAllUserDetailsUncached(userSearchDto, tenantId, includeCustomFields);
    }
    return this.cacheService.getOrLoad({
      namespace: `userlist:${tenantId}`,
      key: hashCacheKey({ userSearchDto, includeCustomFields }),
      ttlSeconds: USERLIST_TTL_SECONDS,
      loader: () => this.findAllUserDetailsUncached(userSearchDto, tenantId, includeCustomFields),
    });
  }

  private async findAllUserDetailsUncached(userSearchDto, tenantId?: string, includeCustomFields: boolean = true) {
  let { limit, offset, filters, exclude, sort } = userSearchDto;
  let excludeCohortIdes;
  let excludeUserIdes;
  const result = {
    totalCount: 0,
    getUserDetails: [],
  };

  const searchCustomFields: any = {};

  const queryBuilder = this.usersRepository
    .createQueryBuilder("U")
    .leftJoin("UserRolesMapping", "UR", "UR.userId = U.userId")
    .leftJoin("UserTenantMapping", "UTM", "UTM.userId = U.userId AND UR.tenantId = UTM.tenantId" )
    .leftJoin("Roles", "R", "R.roleId = UR.roleId")
    .select([
      'U.userId AS "userId"',
      'U.enrollmentId AS "enrollmentId"',
      'U.username AS "username"',
      'U.email AS "email"',
      'U.firstName AS "firstName"',
      'U.name AS "name"',
      'UTM.tenantId AS "tenantId"',
      'U.middleName AS "middleName"',
      'UTM.createdAt As "tenantJoinedAt"',
      'U.lastName AS "lastName"',
      'U.gender AS "gender"',
      'U.dob AS "dob"',
      'R.name AS "role"',
      'U.mobile AS "mobile"',
      'U.createdBy AS "createdBy"',
      'U.updatedBy AS "updatedBy"',
      'U.createdAt AS "createdAt"',
      'U.updatedAt AS "updatedAt"',
      'U.status AS "status"',
      'UTM.status AS "tenantStatus"',
      'COUNT(*) OVER() AS "total_count"',
    ])
    .groupBy('U.userId')
    .addGroupBy('UTM.tenantId')
    .addGroupBy('UTM.status')
    .addGroupBy('R.name')
    .addGroupBy('UTM.createdAt');

  // --- Filters ---
  if (filters && Object.keys(filters).length > 0) {
    const coreFields = await this.getCoreColumnNames();
    const allCoreField = [...coreFields, 'fromDate', 'toDate', 'role', 'tenantId', 'name', 'tenantStatus', 'search'];

    for (const [key, avalue] of Object.entries(filters)) {
      if (allCoreField.includes(key)) {
        const value = Array.isArray(avalue) ? avalue : avalue;

        switch (key) {
          case "search": {
            const searchTerm = Array.isArray(value) ? value[0] : value;
            if (typeof searchTerm === "string" && searchTerm.trim() !== "") {
              const sanitizedSearch = searchTerm.trim();
              queryBuilder.andWhere(
                `(U.name ILIKE :search OR U.username ILIKE :search)`,
                { search: `%${sanitizedSearch}%` }
              );
            }
            break;
          }

          case "firstName":
          case "name": {
            const nameValue = Array.isArray(value) ? value[0] : value;
            queryBuilder.andWhere(`U.${key} ILIKE :${key}`, {
              [key]: `%${nameValue}%`,
            });
            break;
          }

            case "enrollmentId":
              const enrollmentValue = Array.isArray(value) ? value[0] : value;
              queryBuilder.andWhere(`U.enrollmentId = :${key}`, {
                [key]: enrollmentValue,
              });
              break;


          case "username":
            if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
              queryBuilder.andWhere(`U.${key} IN (:...${key})`, {
                [key]: value.map((item) => item.trim()),
              });
            } else {
              queryBuilder.andWhere(`U.${key} ILIKE :${key}`, { [key]: String(value) });
            }
            break;

          case "status":
          case "email":
          case "userId":
            if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
              queryBuilder.andWhere(`U.${key} IN (:...${key})`, {
                [key]: value.map((item) => item.trim().toLowerCase()),
              });
            } else {
              queryBuilder.andWhere(`U.${key} = :${key}`, { [key]: String(value) });
            }
            break;

          case "tenantStatus":
            if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
              queryBuilder.andWhere(`UTM.status IN (:...tenantStatus)`, {
                tenantStatus: value.map((item) => item.trim().toLowerCase()),
              });
            } else {
              queryBuilder.andWhere(`UTM.status = :tenantStatus`, { tenantStatus: String(value).toLowerCase() });
            }
            break;

          case "role":
            // normalize single or array to uppercase list
            const roles = (Array.isArray(value) ? value : [value])
              .filter((item) => typeof item === "string")
              .map((item) => item.trim().toUpperCase())
              .filter(Boolean);

            if (roles.length > 0) {
              queryBuilder.andWhere(`UPPER(R.name) IN (:...roles)`, { roles });
            }
            break;

          case "fromDate":
            queryBuilder.andWhere(`DATE(U.createdAt AT TIME ZONE 'Asia/Kolkata') >= :fromDate`, { fromDate: String(value) });
            break;

          case "toDate":
            queryBuilder.andWhere(`DATE(U.createdAt AT TIME ZONE 'Asia/Kolkata') <= :toDate`, { toDate: String(value) });
            break;

          case "tenantId":
            queryBuilder.andWhere(`UTM.tenantId = :tenantId`, { tenantId: String(value) });
            break;

          default:
            queryBuilder.andWhere(`U.${key} = :${key}`, { [key]: String(value) });
            break;
        }
      } else {
        searchCustomFields[key] = avalue;
      }
    }
  }

  // --- Exclusions ---
  if (exclude && Object.keys(exclude).length > 0) {
    Object.entries(exclude).forEach(([key, value]) => {
      if (key == "cohortIds") excludeCohortIdes = value;
      if (key == "userIds") excludeUserIdes = value;
    });
  }

  // --- Custom Field Filtering ---
  if (Object.keys(searchCustomFields).length > 0) {
    const { sql, params } = buildCustomFieldExists("USERS", searchCustomFields, `"U"."userId"`);
    // Kept for the slow-query investigation: which custom field / how many values per request
    for (const [fieldName, fieldValues] of Object.entries(searchCustomFields)) {
      LoggerUtil.log(
        `Custom field filter query: context=USERS field=${fieldName} valueCount=${Array.isArray(fieldValues) ? fieldValues.length : 1} mode=exists`,
        "UserService.findAllUserDetails"
      );
    }
    // No match yields zero rows, which the userDetails.length === 0 check below turns into `false`
    queryBuilder.andWhere(sql, params);
  }

  if (excludeUserIdes?.length > 0) {
    queryBuilder.andWhere(`U.userId NOT IN (:...excludeUserIds)`, {
      excludeUserIds: excludeUserIdes,
    });
  }

  if (excludeCohortIdes?.length > 0) {
    // CohortMembers is only needed here; joining it always multiplied rows for every list call
    queryBuilder.leftJoin("CohortMembers", "CM", "CM.userId = U.userId");
    queryBuilder.andWhere(`CM.cohortId NOT IN (:...excludeCohortIds)`, {
      excludeCohortIds: excludeCohortIdes,
    });
  }

  // --- Tenant filter ---
  if (tenantId && tenantId.trim() !== "") {
    queryBuilder.andWhere(`UTM.tenantId = :headerTenantId`, { headerTenantId: tenantId });
  }

  // --- Sorting ---
  if (sort && Array.isArray(sort) && sort.length === 2) {
    const [column, direction] = sort;
    const order = direction.toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
    queryBuilder.orderBy(`U.${column}`, order as 'ASC' | 'DESC');
  }

  // --- Pagination ---
  if (offset) queryBuilder.offset(parseInt(offset, 10));
  if (limit) queryBuilder.limit(parseInt(limit, 10));

  // --- Execute ---
  const userDetails = await queryBuilder.getRawMany();

  if (userDetails.length === 0) return false;

  result.totalCount = parseInt(userDetails[0].total_count, 10);

  // --- Fetch & attach custom fields ---
  if (includeCustomFields) {
    const userIds = userDetails.map((u) => u.userId);
    const bulkCustomFields = await this.fieldsService.getBulkCustomFieldDetails(userIds, 'Users');

    for (const userData of userDetails) {
      const customFields = bulkCustomFields[userData.userId] || [];
      userData["customFields"] = customFields.map((data) => ({
        fieldId: data?.fieldId,
        label: data?.label,
        selectedValues: data?.selectedValues,
        type: data?.type,
        createdAt: data?.createdAt,
        updatedAt: data?.updatedAt, 
        createdBy: data?.createdBy,
        updatedBy: data?.updatedBy,
      }));
      result.getUserDetails.push(userData);
    }
  } else {
    for (const userData of userDetails) {
      userData["customFields"] = [];
      result.getUserDetails.push(userData);
    }
  }

  return result;
}


  /**
   * user:{userId} core-row cache for GET /read/:userId. Purely additive: it
   * runs exactly the same two fetches the endpoint already ran and returns
   * the same [userDetails, userRole] pair, only skipping the DB round-trips
   * on a hit. Keyed by tenantId because findUserRoles is tenant-scoped;
   * dependsOn ufields:{userId}. `false`/null results are never cached, so a
   * missing user or a failed lookup always re-reads.
   *
   * NOTE: the cached pair carries role + tenantStatus (via tenantData and
   * userRole), so every role / user-tenant write must bump user:{id}.
   */
  private async getCachedUserCoreRow(userData: UserData): Promise<[any, any]> {
    const loadPair = (): Promise<[any, any]> =>
      Promise.all([
        this.findUserDetails(userData?.userId),
        userData && userData?.tenantId
          ? this.findUserRoles(userData?.userId, userData?.tenantId)
          : Promise.resolve(null),
      ]) as Promise<[any, any]>;

    const cached = await this.cacheService.getOrLoad<[any, any]>({
      namespace: `user:${userData.userId}`,
      key: `core:${userData?.tenantId ?? "no-tenant"}`,
      dependsOn: [`ufields:${userData.userId}`],
      ttlSeconds: USER_CORE_TTL_SECONDS,
      // findUserDetails returns `false` when the user doesn't exist. The pair
      // would still be a non-empty array, so return null instead to keep the
      // "not found" out of the cache.
      loader: async () => {
        const pair = await loadPair();
        return pair[0] ? pair : null;
      },
    });

    return cached ?? [false, null];
  }

  async getUsersDetailsById(userData: UserData, response: any) {
    const apiId = APIID.USER_GET;
    try {
      if (!isUUID(userData.userId)) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          `Error: ${API_RESPONSES.UUID_VALIDATION}`,
          HttpStatus.BAD_REQUEST
        );
      }
      const checkExistUser = await this.usersRepository.find({
        where: {
          userId: userData.userId,
        },
      });

      if (checkExistUser.length == 0) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.NOT_FOUND,
          API_RESPONSES.USERID_NOT_FOUND(userData.userId),
          HttpStatus.NOT_FOUND
        );
      }

      const result = {
        userData: {},
      };

      const [userDetails, userRole] = await this.getCachedUserCoreRow(userData);

      let roleInUpper;
      if (userRole) {
        roleInUpper = userRole ? userRole.title.toUpperCase() : null;
        userDetails["role"] = userRole.title;
      }

      if (!userDetails) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.NOT_FOUND,
          API_RESPONSES.USERNAME_NOT_FOUND,
          HttpStatus.NOT_FOUND
        );
      }
      if (!userData.fieldValue) {
        LoggerUtil.log(API_RESPONSES.USER_GET_SUCCESSFULLY, apiId);
        return await APIResponse.success(
          response,
          apiId,
          { userData: userDetails },
          HttpStatus.OK,
          API_RESPONSES.USER_GET_SUCCESSFULLY
        );
      }

      let customFields;

      if (userData && userData?.fieldValue) {
        const context = "USERS";
        const contextType = roleInUpper;
        // customFields = await this.fieldsService.getFieldValuesData(userData.userId, context, contextType, ['All'], true);
        customFields = await this.fieldsService.getCustomFieldDetails(
          userData.userId, 'Users'
        );
      }

      result.userData = userDetails;
      result.userData["customFields"] = customFields;

      LoggerUtil.log(
        API_RESPONSES.USER_GET_SUCCESSFULLY,
        apiId,
        userData?.userId
      );

      return await APIResponse.success(
        response,
        apiId,
        { ...result },
        HttpStatus.OK,
        API_RESPONSES.USER_GET_SUCCESSFULLY
      );
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${e.message}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${e.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  async findUserName(cohortId: string, role: string) {
    let query = `SELECT U."userId", U.username, U.name, U.role, U.mobile FROM public."CohortMembers" CM   
    LEFT JOIN public."Users" U 
    ON CM."userId" = U."userId"
    where CM."cohortId" =$1 `;
    if (role !== null) {
      query += ` AND U."role" = $2`;
    }
    let result: any[];
    if (role !== null) {
      result = await this.usersRepository.query(query, [cohortId, role]);
    } else {
      result = await this.usersRepository.query(query, [cohortId]);
    }
    return result;
  }

  async findUserRoles(userId: string, tenantId: string) {
    const getRole = await this.userRoleMappingRepository.findOne({
      where: {
        userId: userId,
        tenantId: tenantId,
      },
    });
    if (!getRole) {
      return false;
    }
    let role;
    role = await this.roleRepository.findOne({
      where: {
        roleId: getRole.roleId,
      },
      select: ["title", "code"],
    });
    return role;
  }

  async findUserDetails(userId, username?: any, tenantId?: string) {
    const whereClause: any = { userId: userId };
    if (username && userId === null) {
      delete whereClause.userId;
      whereClause.username = ILike(username);
    }
    const userDetails = await this.usersRepository.findOne({
      where: whereClause,
      select: [
        "userId",
        "enrollmentId",
        "username",
        "firstName",
        "name",
        "middleName",
        "lastName",
        "gender",
        "dob",
        "mobile",
        "email",
        "temporaryPassword",
        "createdAt",
        "updatedAt",
        "createdBy",
        "updatedBy",
        "deviceId",
      ],
    });
    if (!userDetails) {
      return false;
    }
    const tenentDetails = await this.userTenantRoleData(userDetails.userId);
    if (!tenentDetails) {
      return userDetails;
    }
    const tenantData = tenantId
      ? tenentDetails.filter((item) => item.tenantId === tenantId)
      : tenentDetails;
    userDetails["tenantData"] = tenantData;

    return userDetails;
  }

  async userTenantRoleData(userId: string) {
    const query = `
  SELECT 
    T."tenantId", 
    T."templateId",
    T."contentFramework",
    T."collectionFramework",
    T."channelId",
    T.name AS tenantName, 
    T.params,
    T."type",
    UTM."Id" AS userTenantMappingId,
    UTM."status" AS tenantStatus
  FROM 
    public."UserTenantMapping" UTM
  LEFT JOIN 
    public."Tenants" T 
  ON 
    T."tenantId" = UTM."tenantId" 
  WHERE 
    UTM."userId" = $1
  ORDER BY 
    T."tenantId", UTM."Id";`;

    const result = await this.usersRepository.query(query, [userId]);
    const tenantMap = new Map();

    for (const data of result) {
      const roleData = await this.roleService.findUserRoleData(
        userId,
        data.tenantId
      );

      if (roleData.length > 0) {
        const tenantId = data.tenantId;

        // If tenant already exists in map, just add roles to existing entry
        if (tenantMap.has(tenantId)) {
          const existingTenant = tenantMap.get(tenantId);
          roleData.forEach(role => {
            // Avoid duplicate roles
            const roleExists = existingTenant.roles.some(existingRole =>
              existingRole.roleId === role.roleid
            );
            if (!roleExists) {
              existingTenant.roles.push({
                roleId: role.roleid,
                roleName: role.title,
                userRoleStatus: role.status,
              });
            }
          });
        } else {
          // Create new tenant entry with all roles
          const roles = roleData.map(role => ({
            roleId: role.roleid,
            roleName: role.title,
            userRoleStatus: role.status,
          }));

          tenantMap.set(tenantId, {
            tenantName: data.tenantname,
            tenantId: tenantId,
            tenantStatus: data.tenantstatus,
            templateId: data.templateId,
            contentFramework: data.contentFramework,
            collectionFramework: data.collectionFramework,
            channelId: data.channelId,
            userTenantMappingId: data.usertenantmappingid,
            params: data.params,
            roles: roles,
            tenantType: data.type,
          });
        }
      }
    }

    return Array.from(tenantMap.values());
  }

  public async updateUser(
    userDto: any,
    response: Response
  ) {
    const apiId = APIID.USER_UPDATE;
    try {
      const updatedData = {};
      const editIssues = {};

      const user = await this.usersRepository.findOne({ where: { userId: userDto.userId } });
      if (!user) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.USER_NOT_FOUND,
          HttpStatus.BAD_REQUEST
        );
      }

      //mutideviceId
      if (userDto?.userData?.deviceId) {
        let deviceIds: any;
        if (userDto.userData.action === ActionType.ADD) {
          // add deviceId
          deviceIds = await this.loginDeviceIdAction(userDto.userData.deviceId, userDto.userId, user.deviceId)
          userDto.userData.deviceId = deviceIds;

        } else if (userDto.userData.action === ActionType.REMOVE) {
          //remove deviceId
          deviceIds = await this.onLogoutDeviceId(userDto.userData.deviceId, userDto.userId, user.deviceId)
          userDto.userData.deviceId = deviceIds;
        }
      }

      const { username, firstName, lastName, email } = userDto.userData;
      const userId = userDto.userId;
      const keycloakReqBody = { username, firstName, lastName, userId, email };

      //Update userdetails on keycloak
      if (username || firstName || lastName || email) {
        try {
          const keycloakUpdateResult = await this.updateUsernameInKeycloak(keycloakReqBody);

          if (keycloakUpdateResult === 'exists') {
            return APIResponse.error(
              response,
              apiId,
              API_RESPONSES.USERNAME_EXISTS_KEYCLOAK,
              API_RESPONSES.USERNAME_EXISTS_KEYCLOAK,
              HttpStatus.CONFLICT
            );
          }

          if (!keycloakUpdateResult) {
            return APIResponse.error(
              response,
              apiId,
              API_RESPONSES.UPDATE_USER_KEYCLOAK_ERROR,
              API_RESPONSES.UPDATE_USER_KEYCLOAK_ERROR,
              HttpStatus.BAD_REQUEST
            );
          }
        } catch (error) {
          LoggerUtil.error(
            API_RESPONSES.SERVER_ERROR,
            `Keycloak update failed: ${error.message}`,
            apiId
          );
          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.SERVER_ERROR,
            API_RESPONSES.UPDATE_USER_KEYCLOAK_ERROR,
            HttpStatus.INTERNAL_SERVER_ERROR
          );
        }
      }

      if (userDto.userData) {
        await this.updateBasicUserDetails(userDto.userId, userDto.userData);
        updatedData["basicDetails"] = userDto.userData;
      }

      LoggerUtil.log(
        API_RESPONSES.USER_BASIC_DETAILS_UPDATE,
        apiId,
        userDto?.userId
      );


      // Synchronize user status with Keycloak
      if (userDto.userData?.status) {
        const isUserActive = userDto.userData.status === 'active';

        // Async Keycloak status synchronization - non-blocking
        this.syncUserStatusWithKeycloak(userDto.userId, isUserActive, apiId)
          .catch(error => LoggerUtil.error(
            'Keycloak user status sync failed',
            `Error: ${error.message}`,
            apiId
          ));
      }

      if (userDto?.customFields?.length > 0) {
        // additionalData?: { tenantId?: string, contextType?: string, createdBy?: string, updatedBy?: string }
        let additionalData = {
          tenantId: userDto.userData?.tenantId,
          contextType: "USER",
          createdBy: userDto.userData?.createdBy,
          updatedBy: userDto.userData?.updatedBy
        }
        const getFieldsAttributes =
          await this.fieldsService.getEditableFieldsAttributes(userDto.userData.tenantId);

        const isEditableFieldId = [];
        const fieldIdAndAttributes = {};
        for (const fieldDetails of getFieldsAttributes) {
          isEditableFieldId.push(fieldDetails.fieldId);
          fieldIdAndAttributes[`${fieldDetails.fieldId}`] = fieldDetails;
        }

        const unEditableIdes = [];
        const editFailures = [];
        for (const data of userDto.customFields) {
          if (isEditableFieldId.includes(data.fieldId)) {
            const result = await this.fieldsService.updateCustomFields(
              userDto.userId,
              data,
              fieldIdAndAttributes[data.fieldId], additionalData
            );
            if (result.correctValue) {
              if (!updatedData["customFields"])
                updatedData["customFields"] = [];
              updatedData["customFields"].push(result);
            } else {
              editFailures.push(
                `${data.fieldId}: ${result?.valueIssue} - ${result.fieldName}`
              );
            }
          } else {
            unEditableIdes.push(data.fieldId);
          }
        }
        if (unEditableIdes.length > 0) {
          editIssues["uneditableFields"] = unEditableIdes;
        }
        if (editFailures.length > 0) {
          editIssues["editFieldsFailure"] = editFailures;
        }
        if (updatedData["customFields"]?.length > 0) {
          await this.cacheService.invalidate(`ufields:${userDto.userId}`);
        }
      }

      // List/filter caches go stale on any Users or FieldValues change; the
      // update DTO doesn't carry a tenant, so bump every tenant the user maps to.
      if (userDto.userData || updatedData["customFields"]?.length > 0) {
        const tenantRows = await this.userTenantMappingRepository.find({
          where: { userId: userDto.userId },
          select: ["tenantId"],
        });
        await this.cacheService.invalidate([
          `user:${userDto.userId}`,
          "userfilter",
          ...tenantRows.map((row) => `userlist:${row.tenantId}`),
        ]);
      }

      if (userDto.automaticMember && userDto?.automaticMember?.value === true) {

        let assignTo;
        //Find Assign field value from custom fields
        let foundField = userDto.customFields.find(field => field.fieldId === userDto.automaticMember.fieldId);
        if (foundField) {
          assignTo = foundField.value;
        }

        // Check if an active automated member exists for the given userId, tenantId, and assigned ID.
        const checkAutomaticMemberExists = await this.automaticMemberService.checkAutomaticMemberExists(userId, userDto.userData.tenantId, foundField.value[0]);

        if (checkAutomaticMemberExists.length > 0 && checkAutomaticMemberExists[0].isActive === true) {
          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.BAD_REQUEST,
            `User already assign to that ${userDto.automaticMember.fieldName}`, // which uuid is needed ?
            HttpStatus.BAD_REQUEST
          );
        }


        if (checkAutomaticMemberExists.length > 0 && checkAutomaticMemberExists[0].isActive === false) {
          // deactivate the current active automatic membership for the user in tenantId.
          const getActiveAutomaticMembershipId = await this.automaticMemberService.getUserbyUserIdAndTenantId(userId, userDto.userData.tenantId, true);

          if (getActiveAutomaticMembershipId && getActiveAutomaticMembershipId.isActive === true) {
            await this.automaticMemberService.update(getActiveAutomaticMembershipId.id, { isActive: false })
          }

          // Activate the old inactive automatic membership for the user in tenantId and assigned ID.
          await this.automaticMemberService.update(checkAutomaticMemberExists[0].id, { isActive: true })
          return await APIResponse.success(
            response,
            apiId,
            { ...updatedData, editIssues },
            HttpStatus.OK,
            API_RESPONSES.USER_UPDATED_SUCCESSFULLY
          );
        }

        await this.updateAutomaticMemberMapping(userDto.automaticMember, assignTo, userId, userDto.userData.tenantId)
      }

      LoggerUtil.log(
        API_RESPONSES.USER_UPDATED_SUCCESSFULLY,
        apiId,
        userDto?.userId
      );

      const auditCtx = getAuditContext();
      this.emitAuditSafely({
        entityType: "USER",
        entityId: userDto.userId,
        eventAction: "UPDATED",
        ...auditCtx,
        metadata: {
          tenantId: userDto.userData?.tenantId,
          updatedFields: userDto.userData // Capturing the update payload as requested by BRD
        }
      });

      // Send response to the client
      const apiResponse = await APIResponse.success(
        response,
        apiId,
        { ...updatedData, editIssues },
        HttpStatus.OK,
        API_RESPONSES.USER_UPDATED_SUCCESSFULLY
      );

      // Produce user updated event to Kafka asynchronously - after response is sent to client
      this.publishUserEvent('updated', userDto.userId, apiId)
        .catch(error => LoggerUtil.error(
          `Failed to publish user updated event to Kafka`,
          `Error: ${error.message}`,
          apiId
        ));

      return apiResponse;
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${e.message}`,
        apiId
      );

      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        API_RESPONSES.SOMETHING_WRONG,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }
  checkAutomaticMemberExists(userId: any, tenantId: any, arg2: any) {
    throw new Error("Method not implemented.");
  }

  async updateAutomaticMemberMapping(automaticMember: any, fieldValue: any, userId: UUID, tenantId: UUID) {

    try {
      // deactivate the current active automatic membership for the user in tenantId.
      const getActiveAutomaticMembershipId = await this.automaticMemberService.getUserbyUserIdAndTenantId(userId, tenantId, true);

      if (getActiveAutomaticMembershipId && getActiveAutomaticMembershipId.isActive === true) {
        await this.automaticMemberService.update(getActiveAutomaticMembershipId.id, { isActive: false })
      }

      let createAutomaticMember = {
        userId: userId,
        rules: {
          condition: {
            value: fieldValue,
            fieldId: automaticMember.fieldId,
            // "operator": "="
          },
          cohortField: automaticMember.fieldName,
          // allowedActions: {
          //   user: ["create","view", "edit", "delete"],
          //   cohort: ["create","view", "edit", "delete"]
          // }
        },
        tenantId: tenantId,
        isActive: true
      }

      //Assgn member to sdb
      await this.automaticMemberService.create(createAutomaticMember)

    } catch (error) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${error.message}`
      );
      throw new Error(error);
    }
  }

  async updateUsernameInKeycloak(updateField: UpdateField): Promise<'exists' | false | true> {
    try {

      const keycloakResponse = await getKeycloakAdminToken();
      const token = keycloakResponse.data.access_token;

      //Check user is exist in keycloakDB or not
      const checkUserinKeyCloakandDb = await this.checkUserinKeyCloakandDb(updateField);
      if (checkUserinKeyCloakandDb) {
        return 'exists';
      }

      //Update user in keyCloakService
      let updateResult = await updateUserInKeyCloak(updateField, token)
      if (updateResult.success === false) {
        return false;
      }
      return true;

    } catch (error) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `KeyCloak Error: ${error.message}`,
      );
      return false;
    }
  }


  private async syncUserStatusWithKeycloak(userId: string, isActive: boolean, apiId: string): Promise<void> {
    try {
      const keycloakResponse = await getKeycloakAdminToken();
      const token = keycloakResponse.data.access_token;

      const result = await updateUserEnabledStatusInKeycloak(
        { userId, enabled: isActive },
        token
      );

      if (result.success) {
        LoggerUtil.log(
          `Keycloak user status synchronized successfully: ${isActive ? 'enabled' : 'disabled'}`,
          apiId,
          userId
        );
      } else {
        LoggerUtil.error(
          'Keycloak user status synchronization failed',
          `Status: ${result.statusCode}, Message: ${result.message}`,
          apiId
        );
      }
    } catch (error) {
      LoggerUtil.error(
        'Keycloak user status synchronization error',
        `Failed to sync user status: ${error.message}`,
        apiId
      );
      throw error;
    }
  }

  async loginDeviceIdAction(userDeviceId: string, userId: string, existingDeviceId: string[]): Promise<string[]> {
    let deviceIds = existingDeviceId || [];
    // Check if the device ID already exists
    if (deviceIds.includes(userDeviceId)) {
      return deviceIds; // No action if device ID already exists
    }
    // If there are already 3 devices, remove the first one (oldest)
    if (deviceIds.length === 3) {
      deviceIds.shift(); // Remove the oldest device ID
    }
    // Add the new device ID to the list
    deviceIds.push(userDeviceId);
    return deviceIds; // Return the updated device list
  }

  async onLogoutDeviceId(deviceIdforRemove: string, userId: string, existingDeviceId: string[]) {
    let deviceIds = existingDeviceId || [];
    // Check if the device ID exists
    if (!deviceIds.includes(deviceIdforRemove)) {
      return deviceIds; // No action if device ID does not exist
    }
    // Remove the device ID
    deviceIds = deviceIds.filter(id => id !== deviceIdforRemove);
    return deviceIds;
  }

  async updateBasicUserDetails(userId: string, userData: Partial<User>): Promise<User | null> {
    try {
      // Fetch the user by ID
      const user = await this.usersRepository.findOne({ where: { userId } });

      if (!user) {
        return null;
      }

      await Object.assign(user, userData);
      return this.usersRepository.save(user);

    } catch (error) {
      // Re-throw or handle the error as needed
      throw new Error('An error occurred while updating user details');
    }
  }


  async createUser(
    userCreateDto: UserCreateDto,
    academicYearId: string,
    response: Response
  ) {
    const request = requestContext.getStore() as any;
    const apiId = APIID.USER_CREATE;

    const userContext = {
      username: userCreateDto?.username,
      email: userCreateDto?.email,
      firstName: userCreateDto?.firstName,
      lastName: userCreateDto?.lastName
    };

    // Log user creation attempt with context
    LoggerUtil.log(
      `User creation attempt started for ${userContext.username}`,
      apiId,
      userContext.username
    );

    const totalStart = Date.now();
    try {
      if (request.headers.authorization) {
        const decoded: any = jwt_decode(request.headers.authorization);
        userCreateDto.createdBy = decoded?.sub;
        userCreateDto.updatedBy = decoded?.sub;
      }

      let customFieldError;
      if (userCreateDto.customFields && userCreateDto.customFields.length > 0) {
        const cfStart = Date.now();
        customFieldError = await this.validateCustomField(
          userCreateDto,
          response,
          apiId
        );
        LoggerUtil.log(`[TIMING] validateCustomField: ${Date.now() - cfStart}ms`, apiId);

        if (customFieldError) {
          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.BAD_REQUEST,
            `${customFieldError}`,
            HttpStatus.BAD_REQUEST
          );
        }
      }

      const rbStart = Date.now();
      const validatedRoles: any = await this.validateRequestBody(
        userCreateDto,
        academicYearId
      );
      LoggerUtil.log(`[TIMING] validateRequestBody: ${Date.now() - rbStart}ms`, apiId);

      // check if roles are invalid and academic year is provided
      if (
        Array.isArray(validatedRoles) &&
        validatedRoles.some((item) => item?.code === undefined)
      ) {
        LoggerUtil.error(
          `Role validation failed for ${userContext.username}`,
          validatedRoles.join("; "),
          apiId,
          userContext.username
        );
        return APIResponse.error(
          response,
          apiId,
          "BAD_REQUEST",
          validatedRoles.join("; "),
          HttpStatus.BAD_REQUEST
        );
      }

      // If any requested role is NOT learner, a valid access token is required.
      const hasNonLearnerRole =
        Array.isArray(validatedRoles) &&
        validatedRoles.some(
          (role) => role?.code?.toLowerCase() !== "learner"
        );

      if (hasNonLearnerRole) {
        const authHeader: string | undefined = request.headers.authorization;
        const bearerToken =
          authHeader && authHeader.startsWith("Bearer ")
            ? authHeader.slice(7)
            : null;

        if (!bearerToken) {
          LoggerUtil.warn(
            `Access token required for non-learner role registration (user: ${userContext.username})`,
            apiId
          );
          return APIResponse.error(
            response,
            apiId,
            "UNAUTHORIZED",
            "An access token is required to register a user with this role.",
            HttpStatus.UNAUTHORIZED
          );
        }

        try {
          const publicKey = this.configService.get<string>(
            "KEYCLOAK_REALM_RSA_PUBLIC_KEY"
          );
          jwtVerify(bearerToken, publicKey);
        } catch (tokenErr) {
          LoggerUtil.warn(
            `Invalid or expired access token for non-learner role registration (user: ${userContext.username}): ${tokenErr.message}`,
            apiId
          );
          return APIResponse.error(
            response,
            apiId,
            "UNAUTHORIZED",
            "The provided access token is invalid or has expired.",
            HttpStatus.UNAUTHORIZED
          );
        }

        // Token is valid — extract caller identity for audit trail
        const decoded: any = jwt_decode(request.headers.authorization);
        userCreateDto.createdBy = userCreateDto.createdBy ?? decoded?.sub;
        userCreateDto.updatedBy = userCreateDto.updatedBy ?? decoded?.sub;
        LoggerUtil.log(
          `Non-learner role registration authorized for ${userContext.username} by caller ${decoded?.sub}`,
          apiId
        );
      }

      // Learner self-registration has no account yet, so no access token.
      // When SIGNUP_OTP_REQUIRED is on, it must instead carry the signup token
      // issued by verify-otp for this same mobile number. A caller with a valid
      // access token (e.g. an admin creating a learner) is exempt.
      if (!hasNonLearnerRole && this.signupOtpRequired) {
        const signupError = await this.checkLearnerSelfSignup(
          request,
          userCreateDto.mobile
        );
        if (signupError) {
          LoggerUtil.warn(
            `Learner self-registration rejected for ${userContext.username}: ${signupError}`,
            apiId
          );
          return APIResponse.error(
            response,
            apiId,
            "UNAUTHORIZED",
            signupError,
            HttpStatus.UNAUTHORIZED
          );
        }
      }

      if (userCreateDto.automaticMember?.value === true && userCreateDto.tenantCohortRoleMapping?.[0]?.cohortIds?.length > 0) {
        LoggerUtil.error(
          `Invalid operation for ${userContext.username}: Cannot assign automatic member with cohort`,
          `User cannot be assigned as automatic member while also being assigned to a center`,
          apiId,
          userContext.username
        );
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          `Error : Invalid operation: A user cannot be assigned as an automatic member while also being assigned to a center simultaneously. Please select only one option.`,
          HttpStatus.BAD_REQUEST
        );
      }

      const userSchema = new UserCreateDto(userCreateDto);
      // Accepts either an RSA-OAEP encrypted password (once the client fetches
      // /auth/public-key and encrypts client-side) or plaintext during rollout.
      userSchema.password = this.passwordEncryptionService.decryptIfEncrypted(
        userSchema.password
      );
      const kcTokenStart = Date.now();
      const keycloakResponse = await getKeycloakAdminToken();
      const token = keycloakResponse.data.access_token;
      LoggerUtil.log(`[TIMING] getKeycloakAdminToken: ${Date.now() - kcTokenStart}ms`, apiId);

      LoggerUtil.log(
        `Creating user ${userContext.username} in Keycloak`,
        apiId,
        userContext.username
      );

      const kcCreateStart = Date.now();
      let resKeycloak = await createUserInKeyCloak(userSchema, token, validatedRoles[0]?.title)

      // The cached admin token can be rejected by Keycloak as 401 even though it
      // looked unexpired to us (e.g. invalidated by a concurrent admin login).
      // Retry once with a freshly-issued token before giving up.
      if (typeof resKeycloak !== 'string' && resKeycloak.statusCode === 401) {
        LoggerUtil.error(
          `Keycloak admin token rejected (401) for ${userContext.username} — retrying once with a fresh token`,
          `email: ${userSchema.email || 'No email provided'}`,
          apiId,
          userContext.username
        );
        invalidateKeycloakAdminToken();
        const retryKeycloakResponse = await getKeycloakAdminToken();
        const retryToken = retryKeycloakResponse?.data?.access_token;
        resKeycloak = await createUserInKeyCloak(userSchema, retryToken, validatedRoles[0]?.title);
      }

      LoggerUtil.log(`[TIMING] createUserInKeyCloak: ${Date.now() - kcCreateStart}ms`, apiId);

      if (typeof resKeycloak === 'string') {
        LoggerUtil.error(
          `Keycloak user creation failed for ${userContext.username}`,
          resKeycloak,
          apiId,
          userContext.username
        );
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.SERVER_ERROR,
          resKeycloak,
          HttpStatus.INTERNAL_SERVER_ERROR
        );
      }

      if (resKeycloak.statusCode !== 201) {
        if (resKeycloak.statusCode === 409) {
          LoggerUtil.error(
            `Email already exists in Keycloak for ${userContext.username}`,
            `${resKeycloak.message} ${resKeycloak.email}`,
            apiId,
            userContext.username
          );

          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.EMAIL_EXIST,
            `${resKeycloak.message} ${resKeycloak.email}`,
            HttpStatus.CONFLICT
          );
        } else {
          LoggerUtil.error(
            `Keycloak user creation failed for ${userContext.username}`,
            `${resKeycloak.message}`,
            apiId,
            userContext.username
          );
          const keycloakStatusCode =
            typeof resKeycloak.statusCode === "number" &&
            resKeycloak.statusCode >= 400 &&
            resKeycloak.statusCode < 600
              ? resKeycloak.statusCode
              : HttpStatus.INTERNAL_SERVER_ERROR;
          return APIResponse.error(
            response,
            apiId,
            keycloakStatusCode === HttpStatus.BAD_REQUEST
              ? API_RESPONSES.BAD_REQUEST
              : API_RESPONSES.SERVER_ERROR,
            `${resKeycloak.message}`,
            keycloakStatusCode
          );
        }
      }

      LoggerUtil.log(
        `User ${userContext.username} created successfully in Keycloak`,
        apiId,
        userContext.username
      );

      userCreateDto.userId = resKeycloak.userId;

      LoggerUtil.log(
        `Creating user ${userContext.username} in database`,
        apiId,
        userContext.username
      );

      const dbStart = Date.now();
      const result = await this.createUserInDatabase(
        userCreateDto,
        academicYearId,
        response
      );
      LoggerUtil.log(`[TIMING] createUserInDatabase: ${Date.now() - dbStart}ms`, apiId);

      LoggerUtil.log(
        `User ${userContext.username} created successfully in database`,
        apiId,
        userContext.username
      );

      const createFailures = [];
      if (
        result &&
        userCreateDto.customFields &&
        userCreateDto.customFields.length > 0
      ) {
        const userId = result?.userId;
        let roles;

        if (validatedRoles) {
          roles = validatedRoles?.map(({ code }) => code?.toUpperCase());
        }

        const customFields = await this.fieldsService.findCustomFields(
          "USERS",
          roles
        );

        if (customFields) {
          const customFieldAttributes = customFields.reduce(
            (fieldDetail, { fieldId, fieldAttributes, fieldParams, name }) =>
              fieldDetail[`${fieldId}`]
                ? fieldDetail
                : {
                  ...fieldDetail,
                  [`${fieldId}`]: { fieldAttributes, fieldParams, name },
                },
            {}
          );

          const cfInsertStart = Date.now();
          for (const fieldValues of userCreateDto.customFields) {

            const fieldData = {
              fieldId: fieldValues["fieldId"],
              value: fieldValues["value"],
            };

            const additionalData = {
              tenantId: userCreateDto.tenantCohortRoleMapping?.[0]?.tenantId || null,
              contextType: "USER",
              createdBy: userCreateDto.createdBy,
              updatedBy: userCreateDto.updatedBy,
            };

            const res = await this.fieldsService.updateUserCustomFields(
              userId,
              fieldData,
              customFieldAttributes[fieldData.fieldId],
              additionalData
            );
          }
          await this.cacheService.invalidate([`ufields:${userId}`, "userfilter"]);
          LoggerUtil.log(`[TIMING] customFieldsInsert: ${Date.now() - cfInsertStart}ms`, apiId);
        }
      }

      LoggerUtil.log(`[TIMING] TOTAL createUser: ${Date.now() - totalStart}ms`, apiId);

      LoggerUtil.log(
        `User ${userContext.username} created successfully with ID: ${result.userId}`,
        apiId,
        userContext.username
      );

      // Audit Log
      const auditCtx = getAuditContext();
      this.emitAuditSafely({
        entityType: "USER",
        entityId: result.userId,
        eventAction: "USER_CREATED",
        ...auditCtx,
        metadata: {
          username: userContext.username,
          email: userContext.email,
          roles: userCreateDto.tenantCohortRoleMapping?.map(m => m.roleId) || [],
          tenantId: userCreateDto.tenantCohortRoleMapping?.[0]?.tenantId || null
        }
      });

      // Produce user created event to Kafka asynchronously (fire-and-forget, does not block response)
      this.publishUserEvent('created', result.userId, apiId)
        .catch(error => LoggerUtil.error(
          `Failed to publish user created event to Kafka for ${userContext.username}`,
          `Error: ${error.message}`,
          apiId,
          userContext.username
        ));

      return APIResponse.success(
        response,
        apiId,
        { userData: { ...result, createFailures } },
        HttpStatus.CREATED,
        API_RESPONSES.USER_CREATE_SUCCESSFULLY
      );
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}: ${request.url}`,
        `Error: ${e.message}`,
        apiId,
        userContext.username
      );
      const errorMessage = e.message || API_RESPONSES.INTERNAL_SERVER_ERROR;
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.INTERNAL_SERVER_ERROR,
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  createErrorCollector() {
    const errors: string[] = [];

    return {
      addError(message: string) {
        errors.push(message);
      },
      hasErrors(): boolean {
        return errors.length > 0;
      },
      getErrors(): string[] {
        return errors;
      },
      getFormattedErrors(): string {
        return errors.join("; ");
      },
    };
  }

  async validateRequestBody(userCreateDto, academicYearId) {
    const errorCollector = this.createErrorCollector();
    let roleData: any[] = [];
    const duplicateTenet = [];

    const error = [];
    for (const [key, value] of Object.entries(userCreateDto)) {
      if (key === "email") {
        const checkValidEmail = CustomFieldsValidation.validate(
          "email",
          userCreateDto.email
        );
        if (!checkValidEmail) {
          errorCollector.addError(`Invalid email address`);
        }
      }

      if (key === "mobile") {
        const checkValidMobile = CustomFieldsValidation.validate(
          "mobile",
          userCreateDto.mobile
        );
        if (!checkValidMobile) {
          errorCollector.addError(`Mobile number must be 10 digits long`);
        }
      }

      if (key === "dob") {
        const checkValidDob = CustomFieldsValidation.validate(
          "date",
          userCreateDto.dob
        );
        if (!checkValidDob) {
          errorCollector.addError(
            `Date of birth must be in the format yyyy-mm-dd`
          );
        }
      }
    }

    if (userCreateDto.tenantCohortRoleMapping) {
      for (const tenantCohortRoleMapping of userCreateDto?.tenantCohortRoleMapping) {
        const { tenantId, cohortIds, roleId } = tenantCohortRoleMapping;

        if (!academicYearId && cohortIds) {
          errorCollector.addError(
            "Academic Year ID is required when a Cohort ID is provided."
          );
        }

        if (duplicateTenet.includes(tenantId)) {
          errorCollector.addError(API_RESPONSES.DUPLICAT_TENANTID);
        }

        const [checkAcadmicYear, tenantExists, notExistCohort, roleExists] = await Promise.all([
          academicYearId
            ? this.academicYearService.getActiveAcademicYear(academicYearId, tenantId)
            : Promise.resolve(null),
          tenantId
            ? this.tenantsRepository.find({ where: { tenantId } })
            : Promise.resolve([]),
          tenantId && cohortIds
            ? this.checkCohortExistsInAcademicYear(academicYearId, cohortIds)
            : Promise.resolve([]),
          roleId
            ? this.roleRepository.find({ where: { roleId } })
            : Promise.resolve([]),
        ]);

        if (!checkAcadmicYear && cohortIds) {
          errorCollector.addError(API_RESPONSES.ACADEMIC_YEAR_NOT_FOUND);
        }

        if (tenantExists.length === 0) {
          errorCollector.addError(`Tenant Id '${tenantId}' does not exist.`);
        }

        if (notExistCohort.length > 0) {
          errorCollector.addError(
            `Cohort Id '${notExistCohort}' does not exist for this tenant '${tenantId}'.`
          );
        }



        if (roleExists && roleExists?.length === 0) {
          errorCollector.addError(
            `Role Id '${roleId}' does not exist.`
          );
        } else if (roleExists) {
          if ((roleExists[0].tenantId || roleExists[0].tenantId !== null) && roleExists[0].tenantId !== tenantId) {
            errorCollector.addError(
              `Role Id '${roleId}' does not exist for this tenant '${tenantId}'.`
            );
          } else {
            roleData = [...roleData, ...roleExists];
          }
        }
      }
    } else {
      return false;
    }
    return errorCollector.hasErrors() ? errorCollector.getErrors() : roleData;
  }

  async checkCohortExistsInAcademicYear(
    academicYearId: any,
    cohortData: any[]
  ) {
    // The method ensures that all cohorts provided in the cohortData array are associated with the given academicYearId. If any cohort does not exist in the academic year, it collects their IDs and returns them as a list.

    const notExistCohort = [];
    for (const cohortId of cohortData) {
      const findCohortData =
        await this.cohortAcademicYearService.isCohortExistForYear(
          academicYearId,
          cohortId
        );
      if (!findCohortData?.length) {
        notExistCohort.push(cohortId);
      }
    }

    return notExistCohort.length > 0 ? notExistCohort : [];
  }
  // Can be Implemented after we know what are the unique entities
  async checkUserinKeyCloakandDb(userDto) {
    const keycloakResponse = await getKeycloakAdminToken();
    const token = keycloakResponse.data.access_token;

    if (userDto?.username) {
      const usernameExistsInKeycloak = await checkIfUsernameExistsInKeycloak(
        userDto?.username,
        token
      );
      if (usernameExistsInKeycloak?.data?.length > 0) {
        return usernameExistsInKeycloak;
      }
      return false;
    } else {
      const usernameExistsInKeycloak = await checkIfEmailExistsInKeycloak(
        userDto?.email,
        token
      );
      if (usernameExistsInKeycloak.data.length > 0) {
        return usernameExistsInKeycloak;
      }
      return false;
    }
  }

  async createUserInDatabase(
    userCreateDto,
    academicYearId?: string,
    response?: Response
  ): Promise<User> {
    const request = requestContext.getStore() as any;
    const user = new User();
    user.userId = userCreateDto?.userId,
      user.username = userCreateDto?.username,
      user.firstName = userCreateDto?.firstName,
      user.middleName = userCreateDto?.middleName,
      user.lastName = userCreateDto?.lastName,
      user.gender = userCreateDto?.gender,
      user.email = userCreateDto?.email,
      user.mobile = Number(userCreateDto?.mobile) || null,
      user.createdBy = userCreateDto?.createdBy || userCreateDto?.createdBy;

    if (userCreateDto?.dob) {
      user.dob = new Date(userCreateDto.dob);
    }
    const result = await this.usersRepository.save(user);
    const createdBy = request.user?.userId || result.userId;

    if (userCreateDto.tenantCohortRoleMapping) {
      if (userCreateDto.automaticMember && userCreateDto?.automaticMember?.value === true) {
        await this.automaticMemberMapping(userCreateDto.automaticMember, userCreateDto.customFields, userCreateDto.tenantCohortRoleMapping, result.userId, createdBy)
      } else {
        await this.tenantCohortRollMapping(userCreateDto.tenantCohortRoleMapping, academicYearId, result.userId, createdBy);
      }
    }
    return result;
  }

  async tenantCohortRollMapping(tenantCohortRoleMapping: tenantRoleMappingDto[], academicYearId: UUID, userId: UUID, createdBy: UUID): Promise<void> {
    try {
      for (const mapData of tenantCohortRoleMapping) {
        if (mapData.cohortIds) {
          for (const cohortIds of mapData.cohortIds) {
            let query = `SELECT * FROM public."CohortAcademicYear" WHERE "cohortId"= '${cohortIds}' AND "academicYearId" = '${academicYearId}'`;

            let getCohortAcademicYearId = await this.usersRepository.query(
              query
            );

            // will add data only if cohort is found with academic year
            let cohortData = {
              userId: userId,
              cohortId: cohortIds,
              cohortAcademicYearId:
                getCohortAcademicYearId[0]["cohortAcademicYearId"] || null,
            };
            await this.addCohortMember(cohortData);
          }
        }

        const tenantRoleMappingData = {
          userId: userId,
          tenantRoleMapping: mapData,
        };

        await this.assignUserToTenantAndRoll(tenantRoleMappingData, createdBy);
      }
    } catch (error) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${error.message}`
      );
      throw new Error(error);
    }
  }


  async automaticMemberMapping(automaticMember: any, customFields: any, tenantCohortRoleMapping: tenantRoleMappingDto[], userId: UUID, createdBy: UUID): Promise<void> {

    try {
      // Tenant and role mapping
      for (const mapData of tenantCohortRoleMapping) {
        const tenantRoleMappingData = {
          userId: userId,
          tenantRoleMapping: mapData,
        };
        await this.assignUserToTenantAndRoll(tenantRoleMappingData, createdBy);
      }
      let fieldValue;
      let foundField = customFields.find(field => field.fieldId === automaticMember.fieldId);
      if (foundField) {
        fieldValue = foundField.value;
      }

      let createAutomaticMember = {
        userId: userId,
        rules: {
          condition: {
            value: fieldValue,
            fieldId: automaticMember.fieldId,
            // "operator": "="
          },
          cohortField: automaticMember.fieldName,
          // allowedActions: {
          //   user: ["create","view", "edit", "delete"],
          //   cohort: ["create","view", "edit", "delete"]
          // }
        },
        tenantId: tenantCohortRoleMapping[0].tenantId,
        isActive: true
      }

      //Assgn member to sdb
      await this.automaticMemberService.create(createAutomaticMember)
    } catch (error) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${error.message}`
      );
      throw new Error(error);
    }
  }


  private async isRootTenant(tenantId: string): Promise<boolean> {
    const tenant = await this.tenantsRepository.findOne({
      where: { tenantId }
    });
    return tenant && tenant.parentId === null;
  }

  private async getParentTenantId(tenantId: string): Promise<string | null> {
    const tenant = await this.tenantsRepository.findOne({
      where: { tenantId },
      select: ['parentId'],
    });
    return tenant?.parentId ?? null;
  }

  /**
   * Check if user already has a specific role in a tenant
   * @param userId - User ID
   * @param roleId - Role ID
   * @param tenantId - Tenant ID
   * @returns Promise<boolean> - true if user has the role in the tenant
   */
  async checkIfUserHasRoleInTenant(userId: string, roleId: string, tenantId: string): Promise<boolean> {
    try {
      const roleMapping = await this.userRoleMappingRepository.findOne({
        where: { userId, roleId, tenantId }
      });
      return !!roleMapping;
    } catch (error) {
      LoggerUtil.error(
        `Failed to check if user has role in tenant: ${error.message}`,
        'USER_SERVICE'
      );
      return false;
    }
  }

  private async handleRoleMappingForUser(
    userId: string,
    tenantId: string,
    roleId: string,
    createdBy: string,
    shouldUpdateIfRoot: boolean
  ): Promise<void> {
 
    if (!shouldUpdateIfRoot) {
      await this.userRoleMappingRepository.save({
        userId,
        tenantId,
        roleId,
        createdBy
      });
      return;
    }
    const existingMapping = await this.userRoleMappingRepository.findOne({
      where: { userId }
    });
    const isRoot = await this.isRootTenant(existingMapping.tenantId);
    
    if (isRoot) {
      existingMapping.tenantId = tenantId;
      existingMapping.roleId = roleId;
      existingMapping.createdBy = createdBy;
      await this.userRoleMappingRepository.save(existingMapping);
      LoggerUtil.log(`Updated role mapping for user ${userId} from root tenant to ${tenantId}`);
    } else {
      await this.userRoleMappingRepository.save({
        userId,
        tenantId,
        roleId,
        createdBy
      });
    }
  }

  private async handleTenantMappingForUser(
    userId: string,
    tenantId: string,
    createdBy: string,
    shouldUpdateIfRoot: boolean,
    userTenantStatus?: string
  ): Promise<void> {
   

    if (!shouldUpdateIfRoot) {
      await this.userTenantMappingRepository.save({
        userId,
        tenantId,
        createdBy,
        status: (userTenantStatus as UserTenantMappingStatus) || UserTenantMappingStatus.ACTIVE
      });
      return;
    }
    const existingMapping = await this.userTenantMappingRepository.findOne({
      where: { userId }
    });
    const isRoot = await this.isRootTenant(existingMapping.tenantId);
    
    if (isRoot) {
      existingMapping.tenantId = tenantId;
      existingMapping.createdBy = createdBy;
      existingMapping.status = (userTenantStatus as UserTenantMappingStatus) || existingMapping.status;
      await this.userTenantMappingRepository.save(existingMapping);
      LoggerUtil.log(`Updated tenant mapping for user ${userId} from root tenant to ${tenantId}`);
    } else {
      // Check if mapping already exists for this userId and tenantId combination
      const existingUserTenantMapping = await this.userTenantMappingRepository.findOne({
        where: { userId, tenantId }
      });

      if (existingUserTenantMapping) {
        // If status is active, skip the save operation//
        if (existingUserTenantMapping.status === UserTenantMappingStatus.ACTIVE) {
          return;
        }
        // For statuses (active,inactive, archived, pending), update with provided status or keep existing
        existingUserTenantMapping.status = (userTenantStatus as UserTenantMappingStatus) || existingUserTenantMapping.status;
        existingUserTenantMapping.createdBy = createdBy;
        await this.userTenantMappingRepository.save(existingUserTenantMapping);
      } else {
        // No data exists, create new record
        await this.userTenantMappingRepository.save({
          userId,
          tenantId,
          createdBy,
          status: (userTenantStatus as UserTenantMappingStatus) || UserTenantMappingStatus.ACTIVE
        });
      }
    }
  }

  async assignUserToTenantAndRoll(tenantsData, createdBy, userType?: boolean) {
    try {
      const { tenantId, userId, roleId, userTenantStatus } = {
        tenantId: tenantsData?.tenantRoleMapping?.tenantId,
        userId: tenantsData?.userId,
        roleId: tenantsData?.tenantRoleMapping?.roleId,
        userTenantStatus: tenantsData?.userTenantStatus
      };

      if (roleId) {
        await this.handleRoleMappingForUser(userId, tenantId, roleId, createdBy, userType);
      }

      if (tenantId) {
        await this.handleTenantMappingForUser(userId, tenantId, createdBy, userType, userTenantStatus);
      }

      // Single choke point for UserRoleMapping/UserTenantMapping writes from
      // user-create, SSO and assign-tenant — bump everything they affect.
      if (roleId || tenantId) {
        await this.cacheService.invalidate([
          // user:{id} — the cached core row exposes role + tenantStatus
          // through tenantData/userRole, so these writes must bump it.
          `user:${userId}`,
          `usertenant:${userId}`,
          `userroles:${userId}`,
          ...(tenantId ? [`userlist:${tenantId}`] : []),
        ]);
      }

      LoggerUtil.log(API_RESPONSES.USER_TENANT);
    } catch (error) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${error.message}`
      );
      throw new Error(error);
    }
  }

  public async validateUserTenantMapping(userId: string, tenantId: string) {
    // check if tenant exists
    const tenantExist = await this.tenantsRepository.findOne({
      where: { tenantId: tenantId },
    });
    if (!tenantExist) {
      return false;
    } else {
      return true;
    }
  }

  async addCohortMember(cohortData) {
    const result = await this.cohortMemberRepository.save(cohortData);
    LoggerUtil.log(API_RESPONSES.USER_COHORT);
    return result;
  }

  public async resetUserPassword(
    extraField: string,
    oldPassword: string,
    newPassword: string,
    response: Response
  ) {
    const apiId = APIID.USER_RESET_PASSWORD;
    const request = requestContext.getStore() as any;
    try {
      const user = request.user;

      const userData: any = await this.findUserDetails(null, user.username);
      let userId;

      if (userData?.userId) {
        userId = userData?.userId;
      } else {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.NOT_FOUND,
          API_RESPONSES.USERID_NOT_FOUND(userId),
          HttpStatus.NOT_FOUND
        );
      }

      // Verify the old password against the authenticated user (not the body's userName)
      const decryptedOldPassword =
        this.passwordEncryptionService.decryptIfEncrypted(oldPassword);
      try {
        await this.keycloakService.login(user.username, decryptedOldPassword);
      } catch (e) {
        const status = e?.response?.status;
        if (status === 400 || status === 401) {
          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.UNAUTHORIZED,
            API_RESPONSES.OLD_PASSWORD_INCORRECT,
            HttpStatus.UNAUTHORIZED
          );
        }
        throw e;
      }

      const keycloakResponse = await getKeycloakAdminToken();
      const resToken = keycloakResponse.data.access_token;
      let apiResponse;

      try {
        // Step 1: Reset password in Keycloak
        apiResponse = await this.resetKeycloakPassword(
          userData,
          resToken,
          newPassword,
          userId
        );
      } catch (e) {
        LoggerUtil.error(
          `${API_RESPONSES.SERVER_ERROR}: ${request.url}`,
          `Error: ${e.message}`,
          apiId
        );
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.SERVER_ERROR,
          `Error : ${e?.response?.data.error}`,
          HttpStatus.INTERNAL_SERVER_ERROR
        );
      }
      if (apiResponse.statusCode === 204) {
        // Step 2: Enable password authentication ONLY if currently disabled
        try {
          const wasEnabled = await this.enablePasswordAuthenticationIfNeeded(userId, resToken);
          if (wasEnabled) {
            LoggerUtil.log(
              `Password authentication enabled for Newton SSO user: ${userId}`,
              apiId
            );
          }
        } catch (e) {
          // Log warning but don't fail the request
          LoggerUtil.warn(
            `Failed to check/enable password_auth_enabled attribute for user ${userId}: ${e.message}`,
            apiId
          );
        }

        // Step 3: Update temporary password flag if needed
        if (userData.temporaryPassword) {
          await this.usersRepository.update(userData.userId, {
            temporaryPassword: false,
          });
        }

        return await APIResponse.success(
          response,
          apiId,
          {},
          HttpStatus.OK,
          API_RESPONSES.USER_PASSWORD_UPDATE
        );
      } else {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          `Error : ${apiResponse?.errors}`,
          HttpStatus.BAD_REQUEST
        );
      }
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}: ${request.url}`,
        `Error: ${e.message}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.INTERNAL_SERVER_ERROR,
        `Error : ${e?.response?.data.error}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  /**
   * First-time password for SSO (ERP) users who have no password yet.
   * Rejected if Keycloak already holds a password credential.
   */
  public async setUserPassword(newPassword: string, response: Response) {
    const apiId = APIID.USER_SET_PASSWORD;
    const request = requestContext.getStore() as any;
    try {
      const userData: any = await this.findUserDetails(
        null,
        request.user.username
      );
      if (!userData?.userId) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.NOT_FOUND,
          API_RESPONSES.USER_NOT_FOUND,
          HttpStatus.NOT_FOUND
        );
      }

      const keycloakResponse = await getKeycloakAdminToken();
      const resToken = keycloakResponse.data.access_token;
      const { KEYCLOAK, KEYCLOAK_ADMIN } = process.env;

      const creds = await this.axios.get(
        `${KEYCLOAK}${KEYCLOAK_ADMIN}/${userData.userId}/credentials`,
        { headers: { Authorization: `Bearer ${resToken}` } }
      );
      if (creds.data?.some((c: any) => c.type === "password")) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.FORBIDDEN,
          API_RESPONSES.PASSWORD_ALREADY_SET,
          HttpStatus.FORBIDDEN
        );
      }

      const apiResponse: any = await this.resetKeycloakPassword(
        userData,
        resToken,
        newPassword,
        userData.userId
      );
      if (apiResponse?.statusCode !== 204) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          `Error : ${apiResponse?.errors}`,
          HttpStatus.BAD_REQUEST
        );
      }

      // Without this, SSO users still can't log in with the new password
      await this.enablePasswordAuthenticationIfNeeded(
        userData.userId,
        resToken
      );
      if (userData.temporaryPassword) {
        await this.usersRepository.update(userData.userId, {
          temporaryPassword: false,
        });
      }

      return APIResponse.success(
        response,
        apiId,
        {},
        HttpStatus.OK,
        API_RESPONSES.USER_PASSWORD_UPDATE
      );
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}: ${request?.url}`,
        `Error: ${e.message}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.INTERNAL_SERVER_ERROR,
        `Error : ${e?.response?.data?.error ?? e.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  /**
   * Enable password authentication ONLY if it's currently disabled
   * Returns true if attribute was changed, false if already enabled
   */
  private async enablePasswordAuthenticationIfNeeded(
    userId: string,
    adminToken: string
  ): Promise<boolean> {
    const { KEYCLOAK, KEYCLOAK_ADMIN } = process.env;

    try {
      // Get current user data
      const userResponse = await this.axios.get(
        `${KEYCLOAK}${KEYCLOAK_ADMIN}/${userId}`,
        {
          headers: {
            Authorization: `Bearer ${adminToken}`,
            'Content-Type': 'application/json',
          },
        }
      );

      const currentUserData = userResponse.data;
      const currentValue = currentUserData.attributes?.password_auth_enabled;

      // Check if attribute is 'false' - only then we need to update
      if (currentValue && currentValue[0] === 'false') {
        // Update user with password_auth_enabled attribute
        await this.axios.put(
          `${KEYCLOAK}${KEYCLOAK_ADMIN}/${userId}`,
          {
            ...currentUserData,
            attributes: {
              ...currentUserData.attributes,
              password_auth_enabled: ['true'],
            },
          },
          {
            headers: {
              Authorization: `Bearer ${adminToken}`,
              'Content-Type': 'application/json',
            },
          }
        );

        return true; // Attribute was changed
      }

      // Already enabled or not set (meaning enabled by default)
      return false; // No change needed
    } catch (error) {
      LoggerUtil.error(
        `Failed to enable password authentication for user ${userId}`,
        `Error: ${error.message}`,
        APIID.USER_RESET_PASSWORD
      );
      throw error;
    }
  }

  public async resetKeycloakPassword(
    userData: any,
    token: string,
    newPassword: string,
    userId: string
  ) {
    const request = requestContext.getStore() as any;
    // Accepts either an RSA-OAEP encrypted password (once the client fetches
    // /auth/public-key and encrypts client-side) or plaintext during rollout.
    // Shared by both the Forgot Password and Reset Password flows.
    const decryptedPassword =
      this.passwordEncryptionService.decryptIfEncrypted(newPassword);
    const data = JSON.stringify({
      temporary: "false",
      type: "password",
      value: decryptedPassword,
    });

    if (!token) {
      const response = await getKeycloakAdminToken();
      token = response.data.access_token;
    }

    let apiResponse;

    const config = {
      method: "put",
      url:
        process.env.KEYCLOAK +
        process.env.KEYCLOAK_ADMIN +
        "/" +
        userId +
        "/reset-password",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      data: data,
    };

    try {
      apiResponse = await this.axios(config);
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}: ${request.url}`,
        `Error: ${e.message}`
      );
      return new ErrorResponse({
        errorCode: `${e.response.status}`,
        errorMessage: e.response.data.error,
      });
    }

    if (apiResponse.status === 204) {
      if (userData.email) {
        //Send Notification
        const notificationPayload = {
          isQueue: false,
          context: "USER",
          key: "OnPasswordReset",
          replacements: {
            "{username}": userData?.name,
            "{programName}": userData?.tenantData?.[0]?.tenantName
              ? userData.tenantData[0].tenantName.charAt(0).toUpperCase() +
              userData.tenantData[0].tenantName.slice(1)
              : "",
          },
          email: {
            receipients: [userData.email],
          },
        };
        try {
          const mailSend = await this.notificationRequest.sendNotification(
            notificationPayload
          );
          if (mailSend?.result?.email?.errors.length > 0) {
            // error messgae if generated by notification service
          }
        } catch (error) {
          LoggerUtil.error(
            `${API_RESPONSES.SERVER_ERROR}: ${request.url}`,
            `Error: ${error.message}`
          );
        }
      }
      return new SuccessResponse({
        statusCode: apiResponse.status,
        message: apiResponse.statusText,
        data: { msg: API_RESPONSES.PASSWORD_RESET },
      });
    } else {
      return new ErrorResponse({
        errorCode: "400",
        errorMessage: apiResponse.errors,
      });
    }
  }

  public async validateCustomField(userCreateDto, response, apiId) {
    const fieldValues = userCreateDto?.customFields || [];

    const encounteredKeys = new Set();
    const invalidateFields = [];
    const duplicateFieldKeys = [];

    const fieldDetailsResults = await Promise.all(
      fieldValues.map(fieldsData => this.fieldsService.getFieldByIds(fieldsData.fieldId))
    );

    const validationPromises = fieldValues.map(async (fieldsData, index) => {
      const fieldId = fieldsData.fieldId;
      const getFieldDetails: any = fieldDetailsResults[index];

      if (getFieldDetails == null) {
        return { error: API_RESPONSES.FIELD_NOT_FOUND };
      }

      if (encounteredKeys.has(fieldId)) {
        duplicateFieldKeys.push(`${fieldId} - ${getFieldDetails.name}`);
      } else {
        encounteredKeys.add(fieldId);
      }

      getFieldDetails.fieldAttributes = getFieldDetails?.fieldAttributes || {};

      if (
        ["checkbox", "drop_down", "radio"].includes(getFieldDetails.type) &&
        getFieldDetails?.sourceDetails?.source === "table"
      ) {
        const fieldValue = fieldsData.value[0];
        const getOption = await this.fieldsService.findDynamicOptions(
          getFieldDetails.sourceDetails.table,
          `"${getFieldDetails?.sourceDetails?.table}_id"='${fieldValue}'`
        );

        if (!getOption?.length) {
          return { error: API_RESPONSES.UUID_VALIDATION };
        }

        getFieldDetails.fieldParams = {
          options: getOption.flatMap((param) =>
            Object.keys(param)
              .filter((key) => key.endsWith("_id"))
              .map((idKey) => ({
                value: param[idKey],
                label: param[idKey.replace("_id", "_name")] || "Unknown",
              }))
          ),
        };
      } else {
        getFieldDetails.fieldParams = getFieldDetails?.fieldParams || {};
      }

      const checkValidation = this.fieldsService.validateFieldValue(
        getFieldDetails,
        fieldsData.value
      );

      if (typeof checkValidation === "object" && "error" in checkValidation) {
        invalidateFields.push(
          `${fieldId}: ${getFieldDetails.name} - ${checkValidation?.error?.message}`
        );
      }

      return { success: true };
    });

    const validationResults = await Promise.all(validationPromises);

    for (const res of validationResults) {
      if (res?.error) return res.error;
    }

    if (duplicateFieldKeys.length > 0) {
      return API_RESPONSES.DUPLICATE_FIELD(duplicateFieldKeys);
    }

    if (invalidateFields.length > 0) {
      return API_RESPONSES.INVALID_FIELD(invalidateFields);
    }

    const roleIds = userCreateDto?.tenantCohortRoleMapping?.map((userRole) => userRole.roleId) || [];

    let contextType = "";
    if (roleIds.length > 0) {
      const getRoleName = await this.roleRepository.find({
        where: { roleId: In(roleIds) },
        select: ["title"],
      });
      contextType = getRoleName.map((role) => role?.title.toUpperCase()).join(", ");
    }

    const context = "USERS";
    const getFieldIds = await this.fieldsService.getFieldIds(context, contextType);
    const validFieldIds = new Set(getFieldIds.map((field) => field.fieldId));

    const invalidFieldIds = userCreateDto.customFields
      .filter((fieldValue) => !validFieldIds.has(fieldValue.fieldId))
      .map((fieldValue) => fieldValue.fieldId);

    if (invalidFieldIds.length > 0) {
      LoggerUtil.error(
        `Invalid custom fields provided for role`,
        `Role: ${contextType || 'Unknown'}, Invalid Field IDs: ${invalidFieldIds.join(", ")}, User: ${userCreateDto.username || 'Unknown'}`,
        apiId,
        userCreateDto.username
      );
      return `The following fields are not valid for this user: ${invalidFieldIds.join(", ")}.`;
    }
  }

  public async deleteUserById(userId: string, response: Response) {
    const apiId = APIID.USER_DELETE;
    const { KEYCLOAK, KEYCLOAK_ADMIN } = process.env;
    // Validate userId format
    if (!isUUID(userId)) {
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.BAD_REQUEST,
        API_RESPONSES.UUID_VALIDATION,
        HttpStatus.BAD_REQUEST
      );
    }

    try {
      // Check if user exists in usersRepository
      const user = await this.usersRepository.findOne({
        where: { userId: userId },
      });
      if (!user) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.NOT_FOUND,
          API_RESPONSES.USERNAME_NOT_FOUND,
          HttpStatus.NOT_FOUND
        );
      }

      // Tenant ids must be read before the mappings are deleted — they name
      // the userlist:{t} namespaces to bump afterwards.
      const tenantRowsForInvalidation = await this.userTenantMappingRepository.find({
        where: { userId },
        select: ["tenantId"],
      });

      // Delete dependent tables first

      await this.cohortMemberRepository.delete({
        userId,
      });
      await this.userTenantMappingRepository.delete({
        userId,
      });

      await this.userRoleMappingRepository.delete({
        userId,
      });

      await this.fieldsValueRepository.delete({
        itemId: userId,
      });

      // Finally delete user
      const userResult = await this.usersRepository.delete(userId);

      await this.cacheService.invalidate([
        `user:${userId}`,
        `ufields:${userId}`,
        `usertenant:${userId}`,
        `userroles:${userId}`,
        "userfilter",
        ...tenantRowsForInvalidation.map((row) => `userlist:${row.tenantId}`),
      ]);
      // Audit Log trigger removed here as it is handled at the end of the method

      const keycloakResponse = await getKeycloakAdminToken();
      const token = keycloakResponse.data.access_token;

      const keycloakAdminUrl = new URL(KEYCLOAK_ADMIN, KEYCLOAK);
      const keycloakDeleteUrl = new URL(
        `${keycloakAdminUrl.pathname.replace(/\/$/, "")}/${encodeURIComponent(userId)}`,
        keycloakAdminUrl
      );

      await this.axios.delete(keycloakDeleteUrl.toString(), {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      // Prepare and format user data for Kafka event
      const kafkaUserData = {
        userId: userId,
        deletedAt: new Date().toISOString()
      };

      // Send response to the client
      const apiResponse = await APIResponse.success(
        response,
        apiId,
        userResult,
        HttpStatus.OK,
        API_RESPONSES.USER_RELATEDENTITY_DELETE
      );

      // Produce user deleted event to Kafka asynchronously - after response is sent to client
      this.publishUserEvent('deleted', userId, apiId)
        .catch(error => LoggerUtil.error(
          `Failed to publish user deleted event to Kafka`,
          `Error: ${error.message}`,
          apiId
        ));

      const auditCtx = getAuditContext();
      this.emitAuditSafely({
        entityType: "USER",
        entityId: userId,
        eventAction: "DELETED",
        ...auditCtx
      });

      return apiResponse;
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${e.message}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        `Error : ${e?.response?.data.error}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }
  /**
   * Returns null when a learner create may proceed, or the rejection message.
   * Allowed: an access token of a caller who holds an active non-learner role
   * (staff/admin creating a learner), or a valid signup token from verify-otp
   * whose mobile matches the one being registered. A learner's own access token
   * is not enough: otherwise any registered learner could create accounts for
   * any mobile without OTP.
   */
  private async checkLearnerSelfSignup(
    request: any,
    mobile: string
  ): Promise<string | null> {
    const authHeader: string | undefined = request?.headers?.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      let callerId: string | undefined;
      try {
        const payload: any = jwtVerify(
          authHeader.slice(7),
          this.configService.get<string>("KEYCLOAK_REALM_RSA_PUBLIC_KEY")
        );
        callerId = payload?.sub;
      } catch {
        // not a valid access token: fall through to the signup token check
      }
      if (callerId && (await this.hasActiveNonLearnerRole(callerId))) {
        return null;
      }
    }
    if (!this.signupTokenSecret) {
      return API_RESPONSES.SIGNUP_TOKEN_INVALID;
    }
    const result = checkSignupToken(
      request?.headers?.[SIGNUP_TOKEN_HEADER],
      this.formatMobileNumber(mobile),
      this.signupTokenSecret
    );
    if (result.ok === true) return null;
    switch (result.reason) {
      case "missing":
        return API_RESPONSES.SIGNUP_TOKEN_REQUIRED;
      case "expired":
        return API_RESPONSES.SIGNUP_TOKEN_EXPIRED;
      case "mobile_mismatch":
        return API_RESPONSES.SIGNUP_TOKEN_MOBILE_MISMATCH;
      default:
        return API_RESPONSES.SIGNUP_TOKEN_INVALID;
    }
  }

  private async hasActiveNonLearnerRole(userId: string): Promise<boolean> {
    const count = await this.userRoleMappingRepository
      .createQueryBuilder("urm")
      .innerJoin(Role, "r", "r.roleId = urm.roleId")
      .where("urm.userId = :userId", { userId })
      .andWhere("urm.status = :status", { status: "active" })
      .andWhere("LOWER(r.code) <> :learner", { learner: "learner" })
      .getCount();
    return count > 0;
  }

  private formatMobileNumber(mobile: string): string {
    return `+91${mobile}`;
  }

  //Generate Has code as per username or mobile Number
  private generateOtpHash(mobileOrUsername: string, otp: string, reason: string) {
    const ttl = this.otpExpiry * 60 * 1000; // Expiration in milliseconds
    const expires = Date.now() + ttl;
    const expiresInMinutes = ttl / (60 * 1000);
    const data = `${mobileOrUsername}.${otp}.${reason}.${expires}`;
    const hashKey = this.smsKey || 'static-otp-fallback-key';
    const hash = this.authUtils.calculateHash(data, hashKey); // Create hash
    return { hash, expires, expiresInMinutes };
  }

  // send SignUP OTP
  async sendOtp(body: OtpSendDTO, response: Response) {
    const apiId = APIID.SEND_OTP;

    // CAPTCHA must pass before any Keycloak call; kept outside the try so the
        // 400 is not converted into a 500 by the catch below.
        const isCaptchaValid = await this.captchaService.verify(body.captchaToken);
        if (!isCaptchaValid) {
          throw new BadRequestException("CAPTCHA verification failed");
        }

    try {
      const { mobile, reason } = body;
      if (!mobile || !/^\d{10}$/.test(mobile)) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.MOBILE_VALID,
          HttpStatus.BAD_REQUEST
        );
      }
      // Step 1: Prepare data for OTP generation and send on Mobile
      const { notificationPayload, hash, expires } = await this.sendOTPOnMobile(mobile, reason);
      // Step 2: Send success response
      const result = {
        data: {
          message: `OTP sent to ${mobile}`,
          hash: `${hash}.${expires}`,
          sendStatus: notificationPayload.result?.sms?.data[0]
          // sid: message.sid, // Twilio Message SID
        }
      };
      return await APIResponse.success(
        response,
        apiId,
        result,
        HttpStatus.OK,
        API_RESPONSES.OTP_SEND_SUCCESSFULLY
      );
    }
    catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${e.message}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        `Error : ${e.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  async sendOTPOnMobile(mobile: string, reason: string) {
    try {
      // Step 1: Format mobile number and generate OTP
      const mobileWithCode = this.formatMobileNumber(mobile);
      const otp = this.staticOtpEnabled ? this.staticOtp : this.authUtils.generateOtp(this.otpDigits).toString();
      const { hash, expires, expiresInMinutes } = this.generateOtpHash(mobileWithCode, otp, reason);

      // Step 2: Skip actual SMS when static OTP is enabled (e.g. for load testing)
      if (this.staticOtpEnabled) {
        return { notificationPayload: { result: { sms: { data: [{ status: 'skipped (static OTP mode)' }] } } }, hash, expires, expiresInMinutes };
      }

      const replacements = {
        "{OTP}": otp,
        "{otpExpiry}": expiresInMinutes
      };
      // Step 3: send SMS notification
      const notificationPayload = await this.smsNotification("OTP", "SEND_OTP", replacements, [mobile]);
      return { notificationPayload, hash, expires, expiresInMinutes };
    }
    catch (error) {
      throw new Error(`Failed to send OTP: ${error.message}`);
    }
  }
  //verify OTP based on reason [signup , forgot]
  async verifyOtp(body: OtpVerifyDTO, response: Response) {
    const apiId = APIID.VERIFY_OTP;
    try {
      const { mobile, otp, hash, reason, username } = body;

      // Validate required fields for all requests
      if (!otp || !hash || !reason) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.OTP_VALIDED_REQUIRED_KEY,
          HttpStatus.BAD_REQUEST
        );
      }

      // Validate hash format
      const [hashValue, expires] = hash.split('.');
      if (!hashValue || !expires || isNaN(parseInt(expires))) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.INVALID_HASH_FORMAT,
          HttpStatus.BAD_REQUEST
        );
      }

      // Check for OTP expiration
      if (Date.now() > parseInt(expires)) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.OTP_EXPIRED,
          API_RESPONSES.OTP_EXPIRED,
          HttpStatus.BAD_REQUEST
        );
      }

      let identifier: string;
      let resetToken: string | null = null;

      // Process based on reason
      if (reason === 'signup') {
        if (!mobile) {
          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.BAD_REQUEST,
            API_RESPONSES.MOBILE_REQUIRED,
            HttpStatus.BAD_REQUEST
          );
        }
        identifier = this.formatMobileNumber(mobile);
      }
      else if (reason === 'forgot') {
        if (!username) {
          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.BAD_REQUEST,
            API_RESPONSES.USERNAME_REQUIRED,
            HttpStatus.BAD_REQUEST
          );
        }

        identifier = this.formatMobileNumber(mobile);
        const userData = await this.findUserDetails(null, username);

        if (!userData) {
          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.NOT_FOUND,
            API_RESPONSES.USERNAME_NOT_FOUND,
            HttpStatus.NOT_FOUND
          );
        }

        // Generate reset token for forgot password flow
        const tokenPayload = {
          sub: userData.userId,
          email: userData.email,
        };

        resetToken = await this.jwtUtil.generateTokenForForgotPassword(
          tokenPayload,
          this.jwt_password_reset_expires_In,
          this.jwt_secret
        );
      }
      else {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.INVALID_REASON,
          HttpStatus.BAD_REQUEST
        );
      }

      // Verify OTP hash
      const data = `${identifier}.${otp}.${reason}.${expires}`;
      const calculatedHash = this.authUtils.calculateHash(data, this.smsKey);
      if (calculatedHash === hashValue) {
        // For forgot password flow, include the reset token in response
        const responseData = { success: true };
        if (reason === 'forgot' && resetToken) {
          responseData['token'] = resetToken;
        }
        // For signup, return proof of verification for POST /user/create
        if (reason === 'signup' && this.signupTokenSecret) {
          responseData['signupToken'] = issueSignupToken(
            identifier,
            this.signupTokenSecret,
            this.signupTokenExpiresIn
          );
        }

        return APIResponse.success(
          response,
          apiId,
          responseData,
          HttpStatus.OK,
          API_RESPONSES.OTP_VALID
        );
      } else {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.OTP_INVALID,
          API_RESPONSES.OTP_INVALID,
          HttpStatus.BAD_REQUEST
        );
      }
    } catch (error) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error during OTP verification: ${error.message}`,
        apiId
      );

      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        `Error : ${error?.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }


  // send Mobile Notification
  async smsNotification(context: string, key: string, replacements: object, receipients: string[]) {
    try {
      //sms notification Body
      const notificationPayload = {
        isQueue: false,
        context: context,
        key: key,
        replacements: replacements,
        sms: {
          receipients: receipients.map((recipient) => recipient.toString()),
        },
      };
      // send Axios request
      const mailSend = await this.notificationRequest.sendNotification(
        notificationPayload
      );
      // Check for errors in the response
      if (mailSend?.result?.sms?.errors && mailSend.result.sms.errors.length > 0) {
        const errorMessages = mailSend.result.sms.errors.map((error: { error: string; }) => error.error);
        const combinedErrorMessage = errorMessages.join(", "); // Combine all error messages into one string
        throw new Error(`${API_RESPONSES.SMS_ERROR} :${combinedErrorMessage}`);
      }
      return mailSend;
    }
    catch (error) {
      LoggerUtil.error(API_RESPONSES.SMS_ERROR, error.message);
      throw new Error(`${API_RESPONSES.SMS_NOTIFICATION_ERROR}:  ${error.message}`);
    }
  }

  //send OTP on mobile and email for forgot password reset
  async sendPasswordResetOTP(body: SendPasswordResetOTPDto, response: Response): Promise<any> {
    const apiId = APIID.SEND_RESET_OTP;
    try {
      const username = body.username;
      let error = [];
      let success = [];
      const userData: any = await this.findUserDetails(null, username);
      if (!userData) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.USER_NOT_EXISTS,
          HttpStatus.BAD_REQUEST
        );
      }

      if (!userData.mobile && !userData.email) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.MOBILE_EMAIL_NOT_FOUND,
          HttpStatus.BAD_REQUEST
        );
      }

      const programName = userData?.tenantData[0]?.tenantName ?? '';
      const reason = "forgot";
      const otp = this.staticOtpEnabled ? this.staticOtp : this.authUtils.generateOtp(this.otpDigits).toString();
      const { hash, expires, expiresInMinutes } = this.generateOtpHash(username, otp, reason);

      if (this.staticOtpEnabled) {
        // Skip actual notifications in static OTP mode (e.g. for load testing)
        success.push({ type: 'SMS', message: 'skipped (static OTP mode)' });
      } else {
        if (userData.mobile) {
          const replacements = {
            "{OTP}": otp,
            "{otpExpiry}": expiresInMinutes
          };
          try {
            await this.smsNotification("OTP", "Reset_OTP", replacements, [userData.mobile]);
            success.push({ type: 'SMS', message: API_RESPONSES.MOBILE_SENT_OTP });
          } catch (e) {
            error.push({ type: 'SMS', message: `${API_RESPONSES.MOBILE_OTP_SEND_FAILED} ${e.message}` })
          }
        }

        if (userData.email) {
          const replacements = {
            "{OTP}": otp,
            "{otpExpiry}": expiresInMinutes,
            "{programName}": programName,
            "{username}": username
          };
          try {
            await this.sendEmailNotification("OTP", "Reset_OTP", replacements, [userData.email]);
            success.push({ type: 'Email', message: API_RESPONSES.EMAIL_SENT_OTP })
          } catch (e) {
            error.push({ type: 'Email', message: `${API_RESPONSES.EMAIL_OTP_SEND_FAILED}: ${e.message}` })
          }
        }
      }
      // Error 
      if (error.length === 2) { // if both SMS and Email notification fail to sent
        let errorMessage = '';
        if (error.some(e => e.type === 'SMS')) {
          errorMessage += `SMS Error: ${error.filter(e => e.type === 'SMS').map(e => e.message).join(", ")}. `;
        }
        if (error.some(e => e.type === 'Email')) {
          errorMessage += `Email Error: ${error.filter(e => e.type === 'Email').map(e => e.message).join(", ")}.`;
        }

        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.NOTIFICATION_ERROR,
          errorMessage.trim(),
          HttpStatus.INTERNAL_SERVER_ERROR
        );
      }
      const result = {
        hash: `${hash}.${expires}`,
        success: success,
        Error: error
      }
      return await APIResponse.success(
        response,
        apiId,
        result,
        HttpStatus.OK,
        API_RESPONSES.SEND_OTP
      );
    }
    catch (e) {
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        `Error : ${e?.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }

  }

  //send Email Notification
  async sendEmailNotification(context: string, key: string, replacements: object, emailReceipt) {
    try {
      //Send Notification
      const notificationPayload = {
        isQueue: false,
        context: context,
        key: key,
        replacements: replacements,
        email: {
          receipients: emailReceipt,
        },
      };
      // console.log("notificationPayload",notificationPayload);

      const mailSend = await this.notificationRequest.sendNotification(
        notificationPayload
      );
      if (mailSend?.result?.email?.errors && mailSend.result.email.errors.length > 0) {
        const errorMessages = mailSend.result.email.errors.map((error: { error: string; }) => error.error);
        const combinedErrorMessage = errorMessages.join(", "); // Combine all error messages into one string
        throw new Error(`error :${combinedErrorMessage}`);
      }
      return mailSend;
    }
    catch (e) {
      LoggerUtil.error(API_RESPONSES.EMAIL_ERROR, e.message);
      throw new Error(`${API_RESPONSES.EMAIL_NOTIFICATION_ERROR}:  ${e.message}`);
    }
  }

  async sendOtpOnMail(email: string, username: string, reason: string) {
    try {
      // Step 1: Generate OTP and hash
      const otp = this.staticOtpEnabled ? this.staticOtp : this.authUtils.generateOtp(this.otpDigits).toString();
      const { hash, expires, expiresInMinutes } = this.generateOtpHash(email, otp, reason);

      // Skip actual email when static OTP is enabled (e.g. for load testing)
      if (this.staticOtpEnabled) {
        return { notificationPayload: { result: { email: { data: [{ status: 'skipped (static OTP mode)' }] } } }, hash, expires, expiresInMinutes };
      }

      // Step 2: Get program name from user's tenant data
      const userData: any = await this.findUserDetails(null, username);
      const programName = userData?.tenantData?.[0]?.tenantName ?? 'Shiksha Graha';

      // Step 3: Prepare email replacements
      const replacements = {
        "{OTP}": otp,
        "{otpExpiry}": expiresInMinutes,
        "{programName}": programName,
        "{username}": username,
        "{eventName}": "Shiksha Graha OTP",
        "{action}": "register"
      };

      // Step 4: Send email notification
      const notificationPayload = await this.sendEmailNotification("OTP", "SendOtpOnMail", replacements, [email]);

      return { notificationPayload, hash, expires, expiresInMinutes };
    }
    catch (error) {
      throw new Error(`Failed to send OTP via email: ${error.message}`);
    }
  }

  async checkUser(
    response: any,
    filters: ExistUserDto
  ) {
    const apiId = APIID.USER_LIST;
    const request = requestContext.getStore() as any;
    try {
      const whereClause: any = {};

      if (filters && Object.keys(filters).length > 0) {
        Object.entries(filters).forEach(([key, value]) => {
          if (value !== undefined && value !== null) {
            if (key === 'firstName' || key === 'name' || key === 'middleName' || key === 'lastName') {
              const sanitizedValue = this.sanitizeInput(value);
              whereClause[key] = ILike(`%${sanitizedValue}%`);
            } else if (key === 'username') {
              const sanitizedValue = this.sanitizeInput(value);
              whereClause[key] = ILike(sanitizedValue);
            } else {
              whereClause[key] = this.sanitizeInput(value);
            }
          }
        });
      }
      // Use the dynamic where clause to fetch matching data
      const findData = await this.usersRepository.find({
        where: whereClause,
        select: ['username', 'firstName', 'name', 'middleName', 'lastName', 'mobile'], // Select only these fields
      });

      if (findData.length === 0) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.USER_NOT_FOUND,
          API_RESPONSES.NOT_FOUND,
          HttpStatus.NOT_FOUND
        );
      }

      return await APIResponse.success(
        response,
        apiId,
        findData,
        HttpStatus.OK,
        API_RESPONSES.USER_GET_SUCCESSFULLY
      );
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}: ${request.url}`,
        `Error: ${e.message}`,
        apiId
      );

      const errorMessage = e.message || API_RESPONSES.SERVER_ERROR;
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }
  async getDistrictWiseUserCount(filters: DistrictUserCountDto, response: Response) {
    const apiId = APIID.USER_DISTRICT_COUNT;
    try {
      const query = `
        WITH matched_users AS (
          SELECT DISTINCT
            fv."itemId",
            CASE WHEN raw_val ~ '^[0-9]+$' THEN raw_val::int END AS district_id
          FROM public."FieldValues" fv
          CROSS JOIN LATERAL unnest(fv.value) AS raw_val
          JOIN "UserRolesMapping" urm ON urm."userId" = fv."itemId"
          JOIN "Roles" r ON r."roleId" = urm."roleId"
          JOIN "UserTenantMapping" utm ON utm."userId" = fv."itemId"
          JOIN public."FieldValues" sfv
            ON sfv."itemId" = fv."itemId" AND sfv."fieldId" = $6::uuid
          JOIN public."FieldValues" ifv
            ON ifv."itemId" = fv."itemId" AND ifv."fieldId" = $7::uuid
          WHERE fv."fieldId" = $5::uuid
            AND sfv.value && $1::text[]
            AND r."name" = $2
            AND urm."tenantId" = $3::uuid
            AND utm.status = 'pending'
        ),
        district_counts AS (
          SELECT
            'district' AS level,
            di.district_name AS name,
            COUNT(mu."itemId")::int AS user_count
          FROM public."district" di
          LEFT JOIN matched_users mu ON mu.district_id = di.district_id
          WHERE di.state_id = ANY($4::int[])
          GROUP BY di.district_id, di.district_name
        )
        SELECT * FROM district_counts
        ORDER BY level, user_count DESC, name`;
      const data = await this.usersRepository.query(query, [
        filters.stateId,
        filters.role,
        filters.tenantId,
        filters.stateId.map(Number),
        USER_FIELD_IDS.DISTRICT,
        USER_FIELD_IDS.STATE,
        USER_FIELD_IDS.INTEREST,
      ]);
      return APIResponse.success(
        response,
        apiId,
        data,
        HttpStatus.OK,
        "District-wise user count fetched successfully"
      );
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error: ${e.message}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        e.message || API_RESPONSES.SERVER_ERROR,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  sanitizeInput(value) {
    if (typeof value === 'string') {
      // Escape special characters for SQL
      return value.replace(/[%_\\]/g, '\\$&');
    }
    // For other types, return the value as is or implement specific sanitization logic
    return value;
  }


  async suggestUsername(response: Response, suggestUserDto: SuggestUserDto) {
    const apiId = APIID.SUGGEST_USERNAME;
    try {
      // lowercase a-z0-9 only, so candidates are safe in ILIKE and match any casing already stored
      const clean = (s: string) =>
        (s ?? "").normalize("NFD").toLowerCase().replace(/[^a-z0-9]/g, "");
      const base = `${clean(suggestUserDto.firstName)}${clean(suggestUserDto.lastName)}`;
      if (!base) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          "First and last name must contain at least one letter or digit (a-z, 0-9)",
          HttpStatus.BAD_REQUEST
        );
      }

      // One indexed query returns every taken base+digits username (2-7 digits). The suggestion
      // then takes the shortest digit length that still has a free number, so a 3-digit suffix
      // is never returned while any 2-digit one is free.
      // Only a suggestion, not a reservation: the unique constraint on Users.username
      // still decides the race at create time; picking randomly among free numbers keeps clashes rare.
      const rows = await this.usersRepository
        .createQueryBuilder("u")
        .select("LOWER(u.username)", "username")
        .where("LOWER(u.username) LIKE :prefix", { prefix: `${base}%` })
        .andWhere("LOWER(u.username) ~ :re", { re: `^${base}[0-9]{2,7}$` })
        .getRawMany();
      const taken = new Set<string>(rows.map((r) => r.username));

      for (let digits = 2; digits <= 7; digits++) {
        const min = 10 ** (digits - 1);
        const max = 10 ** digits;
        let takenCount = 0;
        for (const t of taken) if (t.length === base.length + digits) takenCount++;
        if (takenCount >= max - min) continue;

        // in-memory loop; cheap because at least one free number exists in this range
        let candidate: string;
        do {
          candidate = `${base}${randomInt(min, max)}`;
        } while (taken.has(candidate));

        return APIResponse.success(
          response,
          apiId,
          { suggestedUsername: candidate },
          HttpStatus.OK,
          API_RESPONSES.USERNAME_SUGGESTED
        );
      }

      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        "Could not find a free username",
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    } catch (error) {
      const errorMessage = error.message || API_RESPONSES.SERVER_ERROR;
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        errorMessage,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  /**
   * Publish user events to Kafka
   * @param eventType Type of event (created, updated, deleted, login)
   * @param userId User ID for whom the event is published
   * @param apiId API ID for logging
   */
  public async publishUserEvent(
    eventType: 'created' | 'updated' | 'deleted' | 'login',
    userId: string,
    apiId: string
  ): Promise<void> {
    try {
      // For delete events, we may want to include just basic information since the user might already be removed
      let userData: any;

      if (eventType === 'deleted') {
        userData = {
          userId: userId,
          deletedAt: new Date().toISOString()
        };
      } else if (eventType === 'login') {
        // For login events, only send lastLogin timestamp (lightweight)
        const user = await this.usersRepository.findOne({
          where: { userId: userId },
          select: ['userId', 'lastLogin']
        });

        userData = {
          userId: userId,
          lastLogin: user?.lastLogin ? user.lastLogin.toISOString() : new Date().toISOString()
        };
      } else {
        // For create and update, fetch complete data from DB
        try {
          // Get basic user information
          const user = await this.usersRepository.findOne({
            where: { userId: userId },
            select: [
              "userId",
              "username",
              "firstName",
              "name",
              "middleName",
              "lastName",
              "gender",
              "dob",
              "mobile",
              "email",
              "createdAt",
              "updatedAt",
              "status",
              "enrollmentId"
            ]
          });

          if (!user) {
            LoggerUtil.error(`Failed to fetch user data for Kafka event`, `User with ID ${userId} not found`);
            userData = { userId };
          } else {
            // Get tenant and role information
            const tenantRoleData = await this.userTenantRoleData(userId);

            // Get custom fields if any
            const customFields = await this.fieldsService.getCustomFieldDetails(userId, 'Users');


            // Get cohort information for the user
            let cohorts = [];
            try {
              // Enhanced query to fetch batch, parent cohort, and academic year details
              const cohortQuery = `
                WITH BatchData AS (
                  SELECT
                    cm."cohortId" as "batchId",
                    cm."createdAt" as "joinedAt",
                    cm."status" as "cohortMemberStatus",
                    cm."cohortMembershipId" as "cohortMemberId",
                    cm."statusReason" as "statusReason",
                    batch."name" as "batchName",
                    batch."type" as "batchType",
                    batch."status" as "batchStatus",
                    batch."tenantId",
                    batch."parentId" as "cohortId"
                  FROM public."CohortMembers" cm
                  JOIN public."Cohort" batch ON cm."cohortId" = batch."cohortId"
                  WHERE cm."userId" = $1 AND batch."type" IN ('BATCH', 'COHORT')
                )
                SELECT
                  bd.*,
                  COALESCE(
                    parent_cohort."name",
                    CASE WHEN bd."batchType" = 'COHORT' THEN bd."batchName" END
                  ) as "cohortName",
                  COALESCE(parent_cohort."type", CASE WHEN bd."batchType" = 'COHORT' THEN 'COHORT' END) as "cohortType",
                  cay."academicYearId",
                  ay."session" as "academicYearSession"
                FROM BatchData bd
                LEFT JOIN public."Cohort" parent_cohort ON bd."cohortId"::uuid = parent_cohort."cohortId" AND parent_cohort."type" = 'COHORT'
                LEFT JOIN (
                  SELECT cay."cohortAcademicYearId", cay."cohortId", cay."academicYearId"
                  FROM public."CohortAcademicYear" cay
                  INNER JOIN public."AcademicYears" ay_filter ON cay."academicYearId" = ay_filter."id" AND ay_filter."isActive" = true
                ) cay ON (
                  CASE WHEN bd."batchType" = 'BATCH' THEN bd."cohortId"::uuid ELSE bd."batchId"::uuid END
                ) = cay."cohortId"
                LEFT JOIN public."AcademicYears" ay ON cay."academicYearId" = ay."id"
              `;

              const cohortResults = await this.usersRepository.query(cohortQuery, [userId]);
              if (cohortResults && cohortResults.length > 0) {
                cohorts = cohortResults.map(result => ({
                  // Batch details
                  batchId: result.batchId,
                  batchName: result.batchName,
                  batchStatus: result.batchStatus,
                  joinedAt: result.joinedAt,
                  cohortMemberStatus: result.cohortMemberStatus,
                  statusReason: result.statusReason,
                  cohortMemberId: result.cohortMemberId,
                  tenantId: result.tenantId,

                  // Parent Cohort details
                  cohortId: result.cohortId,
                  cohortName: result.cohortName,
                  cohortType: result.cohortType,

                  // Academic Year details
                  academicYearId: result.academicYearId,
                  academicYearSession: result.academicYearSession
                }));
              }
            } catch (cohortError) {
              LoggerUtil.error(
                `Failed to fetch cohort data for Kafka event`,
                `Error: ${cohortError.message}`,
                apiId
              );
              // Don't fail the entire operation if cohort fetching fails
              cohorts = [];
            }

            // Build the complete data object
            userData = {
              ...user,
              tenantData: tenantRoleData,
              customFields: customFields || [],
              cohorts: cohorts,
              eventTimestamp: new Date().toISOString()
            };
          }
        } catch (error) {
          LoggerUtil.error(
            `Failed to fetch user data for Kafka event`,
            `Error: ${error.message}`
          );
          // Return at least the userId if we can't fetch complete data
          userData = { userId };
        }
      }
      await this.kafkaService.publishUserEvent(eventType, userData, userId);
      LoggerUtil.log(`User ${eventType} event published to Kafka for user ${userId}`, apiId);
    } catch (error) {
      LoggerUtil.error(
        `Failed to publish user ${eventType} event to Kafka`,
        `Error: ${error.message}`,
        apiId
      );
      // Don't throw the error to avoid affecting the main operation
    }
  }

  /**
   * Get users by hierarchical location filters with comprehensive validation and error handling
   */
  async getUsersByHierarchicalLocation(
    tenantId: string,
    request: Request,
    response: Response,
    hierarchicalFiltersDto: HierarchicalLocationFiltersDto,
    academicYearId?: string
  ): Promise<any> {
    const apiId = APIID.USER_LIST;

    try {
      const { limit, offset, sort: [sortField, sortDirection], role, filters, customfields } = hierarchicalFiltersDto;

      // Extract filter parameters
      const filterResult = this.findDeepestFilter(filters);
      const nameFilter = filters?.name;
      const statusFilter = filters?.status;
      const enrollmentIdFilter = filters?.enrollmentId;

      // Filter out center and batch from customfields request (they belong in cohortData)
      const filteredCustomFields = customfields ? customfields.filter(field =>
        !this.isExcludedFromCustomFields(field)
      ) : undefined;
      if (customfields && customfields.length !== (filteredCustomFields?.length || 0)) {
        const excludedFields = this.getCohortFilterLevels().join('/');
      }

      const normalizedSortDirection = sortDirection.toLowerCase() === 'desc' ? 'DESC' : 'ASC';
      const userData = await this.getOptimizedFilteredUsers(
        tenantId,
        limit,
        offset,
        sortField,
        normalizedSortDirection,
        filterResult.level ? filterResult : undefined,
        role && role.length > 0 ? role : undefined,
        nameFilter,
        statusFilter,
        filteredCustomFields,
        academicYearId,
        enrollmentIdFilter
      );

      // Return early if no users found
      if (userData.totalCount === 0) {
        const noUsersMessage = this.getNoUsersFoundMessage(filters, role || []);
        return APIResponse.success(response, apiId, {
          users: [],
          totalCount: 0,
          currentPageCount: 0,
          limit,
          offset,
          sort: { field: sortField, direction: sortDirection.toLowerCase() }
        }, HttpStatus.OK, noUsersMessage);
      }


      // Return successful response
      return APIResponse.success(response, apiId, {
        users: userData.users,
        totalCount: userData.totalCount,
        currentPageCount: userData.users.length,
        limit,
        offset,
        sort: { field: sortField, direction: sortDirection.toLowerCase() }
      }, HttpStatus.OK, "Users retrieved successfully");

    } catch (error) {
      LoggerUtil.error(`Error in getUsersByHierarchicalLocation: ${error.message}`, error.stack, apiId);
      return APIResponse.error(response, apiId, "Failed to retrieve users",
        `Error processing hierarchical filters: ${error.message}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  /**
   * Get user IDs filtered by location with simplified logic
   * @deprecated This function is deprecated and should not be used for new implementations.
   * Use getOptimizedFilteredUsers() instead for better performance with database-level filtering.
   */
  private async getLocationFilteredUsers(filterResult: { level: string; ids: string[] }, tenantId: string): Promise<string[]> {
    const apiId = APIID.USER_LIST;
    const { level, ids } = filterResult;

    try {
      // Handle batch filtering through direct cohort membership
      if (this.isBatchFilter(level)) {
        const result = await this.usersRepository.query(this.SQL_QUERIES.BATCH_USERS, [ids]);
        const userIds: string[] = result.map((row: any) => String(row.userId));
        LoggerUtil.log(`Batch filter returned ${userIds.length} users`, apiId);
        return userIds;
      }
      // Handle center filtering through cohort relationships
      if (this.isCenterFilter(level)) {
        return await this.getUserIdsByCenter(ids, tenantId);
      }

      // Handle other location fields (state, district, block, village) through custom fields
      const fieldResult = await this.usersRepository.query(this.SQL_QUERIES.FIELD_BY_NAME, [level]);
      if (fieldResult.length === 0) {
        throw new Error(`Configuration error: Field '${level}' not found`);
      }

      const fieldId = fieldResult[0].fieldId;
      const result = await this.usersRepository.query(this.SQL_QUERIES.USERS_BY_FIELD_VALUES, [fieldId, ids, tenantId]);

      const userIds: string[] = result.map((row: any) => String(row.itemId));

      // Debug: Check which centers these state users belong to
      if (level === 'state') {
        const centerCheckQuery = `
          SELECT DISTINCT 
            u."userId",
            center."cohortId" as "centerId", 
            center."name" as "centerName"
          FROM "Users" u
          LEFT JOIN "CohortMembers" cm ON u."userId" = cm."userId" 
          LEFT JOIN "Cohort" batch ON cm."cohortId" = batch."cohortId"
          LEFT JOIN "Cohort" center ON batch."parentId"::text = center."cohortId"::text
          WHERE u."userId" = ANY($1)
          ORDER BY center."name"
        `;

        const centerCheck = await this.usersRepository.query(centerCheckQuery, [userIds]);

        const centerCounts = {};
        centerCheck.forEach(row => {
          const centerKey = `${row.centerId || 'null'} (${row.centerName || 'No Center'})`;
          centerCounts[centerKey] = (centerCounts[centerKey] || 0) + 1;
        });
      }

      return userIds;
    } catch (error) {
      LoggerUtil.error(`Error in location filter '${level}': ${error.message}`, error.stack, apiId);
      throw new Error(`Failed to filter users by ${level}: ${error.message}`);
    }
  }

  /**
   * Get user IDs by center through cohort relationships
   * Includes: (1) users directly in center (CohortMembers.cohortId = center ID),
   *           (2) users in batches under center (Cohort.parentId = center ID)
   */
  private async getUserIdsByCenter(centerIds: string[], tenantId: string): Promise<string[]> {
    const apiId = APIID.USER_LIST;

    try {
      LoggerUtil.log(`Filtering by center (direct + batches): ${centerIds.length} centers: [${centerIds.join(', ')}]`, apiId);

      // Get user IDs: in CohortMembers with cohortId = center OR with cohortId in a cohort whose parentId = center
      const userQuery = `
        SELECT DISTINCT cm."userId"
        FROM public."CohortMembers" cm
        JOIN public."Users" u ON cm."userId" = u."userId"
        LEFT JOIN public."Cohort" cohort ON cm."cohortId" = cohort."cohortId"
        WHERE cm."cohortId"::text = ANY($1::text[])
           OR cohort."parentId" = ANY($1::text[])
      `;

      const userResult = await this.usersRepository.query(userQuery, [centerIds]);
      const userIds: string[] = userResult.map((row: any) => String(row.userId));

      LoggerUtil.log(`Center filter: ${userIds.length} unique users (direct center + batches)`, apiId);
      return userIds;

    } catch (error) {
      LoggerUtil.error(`Error in center filter: ${error.message}`, error.stack, apiId);
      throw new Error(`Failed to filter users by center: ${error.message}`);
    }
  }

  /**
   * Get user IDs filtered by roles with simplified logic
   * @deprecated This function is deprecated and should not be used for new implementations.
   * Use getOptimizedFilteredUsers() instead for better performance with database-level filtering.
   */
  private async getRoleFilteredUsers(roles: string[], tenantId: string): Promise<string[]> {
    const apiId = APIID.USER_LIST;

    try {
      const result = await this.usersRepository.query(this.SQL_QUERIES.USERS_BY_ROLES, [roles, tenantId]);
      const userIds: string[] = result.map((row: any) => String(row.userId));
      return userIds;
    } catch (error) {
      LoggerUtil.error(`Error in role filter: ${error.message}`, error.stack, apiId);
      throw new Error(`Failed to filter users by roles: ${error.message}`);
    }
  }

  /**
   * Combine location and role filter results efficiently
   * @deprecated This function is deprecated and should not be used for new implementations.
   * Use getOptimizedFilteredUsers() instead for better performance with database-level filtering.
   */
  private combineFilterResults(locationUserIds: string[], roleUserIds: string[]): string[] {
    if (locationUserIds.length === 0 && roleUserIds.length === 0) {
      throw new Error('No valid filters provided. Please provide at least one location or role filter');
    }

    if (locationUserIds.length > 0 && roleUserIds.length > 0) {
      // Use Set intersection for O(n) performance
      const roleUserIdsSet = new Set(roleUserIds);
      return locationUserIds.filter(id => roleUserIdsSet.has(id));
    }

    return locationUserIds.length > 0 ? locationUserIds : roleUserIds;
  }

  /**
   * Create empty response when no users found
   */
  private createEmptyResponse(response: Response, apiId: string, filters: any, roles: string[], limit: number, offset: number, sortField: string, sortDirection: string) {
    const noUsersMessage = this.getNoUsersFoundMessage(filters, roles);
    return APIResponse.success(response, apiId, {
      users: [],
      totalCount: 0,
      currentPageCount: 0,
      limit,
      offset,
      sort: { field: sortField, direction: sortDirection.toLowerCase() }
    }, HttpStatus.OK, noUsersMessage);
  }


  /**
   * Generate contextual message when no users are found
   */
  private getNoUsersFoundMessage(filters: any, roles: string[]): string {
    const appliedFilters: string[] = [];

    if (filters) {
      Object.keys(filters).forEach(key => {
        const value = filters[key];
        if (key === 'name' && value && typeof value === 'string' && value.trim()) {
          appliedFilters.push(`name: "${value.trim()}"`);
        } else if (key === 'status' && Array.isArray(value) && value.length > 0) {
          appliedFilters.push(`status: [${value.join(', ')}]`);
        } else if (Array.isArray(value) && value.length > 0) {
          appliedFilters.push(`${key}: ${value.length} value(s)`);
        }
      });
    }

    if (roles && roles.length > 0) {
      appliedFilters.push(`roles: ${roles.join(', ')}`);
    }

    return appliedFilters.length > 0
      ? `No users found matching the applied filters: ${appliedFilters.join(', ')}`
      : 'No users found matching the given criteria';
  }

  /**
   * Constants for hierarchical filter levels - organized by specificity (most to least)
   */
  private readonly HIERARCHICAL_FILTER_LEVELS = {
    BATCH: 'batch',      // Most specific - educational cohort membership
    CENTER: 'center',    // Learning center level
    VILLAGE: 'village',  // Village administrative level
    BLOCK: 'block',      // Block administrative level  
    DISTRICT: 'district', // District administrative level
    STATE: 'state'       // State administrative level (least specific)
  } as const;

  /**
   * Ordered hierarchy array for level checking (most specific to least specific)
   */
  private readonly FILTER_HIERARCHY_ORDER = [
    this.HIERARCHICAL_FILTER_LEVELS.BATCH,
    this.HIERARCHICAL_FILTER_LEVELS.CENTER,
    this.HIERARCHICAL_FILTER_LEVELS.VILLAGE,
    this.HIERARCHICAL_FILTER_LEVELS.BLOCK,
    this.HIERARCHICAL_FILTER_LEVELS.DISTRICT,
    this.HIERARCHICAL_FILTER_LEVELS.STATE
  ] as const;

  /**
   * Helper method to check if a filter level is batch type
   */
  private isBatchFilter(level: string): boolean {
    return level === this.HIERARCHICAL_FILTER_LEVELS.BATCH;
  }

  /**
   * Helper method to check if a filter level is center type
   */
  private isCenterFilter(level: string): boolean {
    return level === this.HIERARCHICAL_FILTER_LEVELS.CENTER;
  }

  /**
   * Helper method to check if a field should be excluded from customfields (batch/center)
   */
  private isExcludedFromCustomFields(fieldName: string): boolean {
    return [this.HIERARCHICAL_FILTER_LEVELS.BATCH as string, this.HIERARCHICAL_FILTER_LEVELS.CENTER as string].includes(fieldName);
  }

  /**
   * Helper method to get cohort-related filter levels
   */
  private getCohortFilterLevels(): string[] {
    return [this.HIERARCHICAL_FILTER_LEVELS.BATCH as string, this.HIERARCHICAL_FILTER_LEVELS.CENTER as string];
  }

  /**
   * Find the most specific (deepest) filter provided in the hierarchy
   */
  private findDeepestFilter(filters: Record<string, any>): { level: string | null, ids: string[] } {
    if (!filters || typeof filters !== 'object') {
      return { level: null, ids: [] };
    }

    // Check filters in order from most specific to least specific
    for (const level of this.FILTER_HIERARCHY_ORDER) {
      const filterIds = filters[level];
      if (filterIds && Array.isArray(filterIds) && filterIds.length > 0) {
        // Filter out empty strings and null values
        const validIds = filterIds.filter(id => id && typeof id === 'string' && id.trim().length > 0);
        if (validIds.length > 0) {
          return { level, ids: validIds };
        }
      }
    }

    return { level: null, ids: [] };
  }

  /**
   * SQL Query constants for better maintainability
   */
  private readonly SQL_QUERIES = {
    BATCH_USERS: `
      SELECT DISTINCT cm."userId" 
      FROM "CohortMembers" cm
      JOIN "Users" u ON cm."userId" = u."userId"
      WHERE cm."cohortId" = ANY($1)
    `,

    FIELD_BY_NAME: `
      SELECT "fieldId" 
      FROM "Fields" 
      WHERE "name" = $1 
      LIMIT 1
    `,

    USERS_BY_FIELD_VALUES: `
      SELECT DISTINCT fv."itemId" 
      FROM "FieldValues" fv
      JOIN "Users" u ON fv."itemId" = u."userId"
      WHERE fv."fieldId" = $1 
        AND fv."value" && $2 
        AND fv."tenantId" = $3
    `,

    USERS_BY_ROLES: `
      SELECT DISTINCT urm."userId" 
      FROM "UserRolesMapping" urm
      JOIN "Roles" r ON urm."roleId" = r."roleId"
      JOIN "Users" u ON urm."userId" = u."userId"
      WHERE r."name" = ANY($1) 
        AND urm."tenantId" = $2
    `
  } as const;

  /**
   * Optimized function to get filtered and paginated users directly from database
   * Replaces the inefficient memory-based filtering approach
   */
  private async getOptimizedFilteredUsers(
    tenantId: string,
    limit: number,
    offset: number,
    sortField: string,
    sortDirection: string,
    locationFilter?: { level: string; ids: string[] },
    roleFilter?: string[],
    nameFilter?: string,
    statusFilter?: string[],
    customFieldNames?: string[],
    academicYearId?: string,
    enrollmentIdFilter?: string
  ): Promise<{ totalCount: number; users: any[] }> {
    const apiId = APIID.USER_LIST;

    try {
      const parentTenantId = await this.getParentTenantId(tenantId);

      // Get user Data with conditional filters
      const queryBuilder = this.buildOptimizedUserQuery(
        tenantId,
        locationFilter,
        roleFilter,
        nameFilter,
        statusFilter,
        sortField,
        sortDirection,
        limit,
        offset,
        academicYearId,
        parentTenantId,
        enrollmentIdFilter
      );
      const result = await this.usersRepository.query(queryBuilder.query, queryBuilder.params);
      const totalCount = result.length > 0 ? parseInt(result[0].total_count) : 0;

      // Get custom fields data if requested
      let customFieldsData = {};
      if (customFieldNames && customFieldNames.length > 0 && result.length > 0) {
        const userIds = result.map((row: any) => row.userId);
        customFieldsData = await this.getCustomFieldsData(userIds, customFieldNames, tenantId);
      }

      // Get batch and center data
      let batchCenterData = {};
      if (result.length > 0) {
        const userIds = result.map((row: any) => row.userId);
        batchCenterData = await this.getBatchAndCenterNames(userIds, tenantId, academicYearId);
      }

      // Process and combine all data
      const processedUsers = await this.processOptimizedUserResults(
        result,
        customFieldsData,
        batchCenterData
      );

      return {
        totalCount,
        users: processedUsers
      };

    } catch (error) {
      LoggerUtil.error(`Error in optimized filtered users query: ${error.message}`, error.stack, apiId);
      throw new Error(`Failed to get optimized filtered users: ${error.message}`);
    }
  }





  /**
   * Build optimized user query with conditional filters and pagination
   */
  private buildOptimizedUserQuery(
    tenantId: string,
    locationFilter?: { level: string; ids: string[] },
    roleFilter?: string[],
    nameFilter?: string,
    statusFilter?: string[],
    sortField: string = 'name',
    sortDirection: string = 'ASC',
    limit: number = 10,
    offset: number = 0,
    academicYearId?: string,
    parentTenantId?: string | null,
    enrollmentIdFilter?: string
  ): { query: string; params: any[] } {

    const conditions: string[] = [];
    const params: any[] = [];
    let paramIndex = 1;

    const hasAcademicYear = !!(academicYearId && academicYearId.trim());

    // Base query structure
    let baseQuery = `
      WITH filtered_users AS (
        SELECT DISTINCT u."userId", u."username", u."firstName", u."name", u."middleName", u."enrollmentId",
          u."lastName", u."email", u."mobile", u."gender", u."dob",
          u."status", u."createdAt", utm."tenantId", utm."status" as "tenantStatus", utm."createdAt" as "tenantJoinedAt"
        FROM "Users" u
        LEFT JOIN "UserTenantMapping" utm ON u."userId" = utm."userId"
    `;

    // Always filter by tenant
    conditions.push(`utm."tenantId" = $${paramIndex}`);
    params.push(tenantId);
    paramIndex++;

    if (enrollmentIdFilter && enrollmentIdFilter.trim()) {
      conditions.push(`u."enrollmentId" = $${paramIndex}`); // Ensure enrollmentId is not null
      params.push(enrollmentIdFilter.trim());
      paramIndex++;
    }

    // Track whether CohortMembers (alias cm) has already been joined
    let cmJoined = false;

    // Add location filter if provided
    if (locationFilter && locationFilter.level && locationFilter.ids.length > 0) {
      if (this.isBatchFilter(locationFilter.level)) {
        // Batch filtering through cohort membership
        baseQuery += `
          JOIN "CohortMembers" cm ON u."userId" = cm."userId"
        `;
        cmJoined = true;
        conditions.push(`cm."cohortId" = ANY($${paramIndex})`);
        params.push(locationFilter.ids);
        paramIndex++;
      } else if (this.isCenterFilter(locationFilter.level)) {
        // Center filtering: users in center directly OR in batches under center
        baseQuery += `
          JOIN "CohortMembers" cm ON u."userId" = cm."userId"
          LEFT JOIN "Cohort" cohort ON cm."cohortId" = cohort."cohortId"
        `;
        cmJoined = true;
        conditions.push(`(cm."cohortId"::text = ANY($${paramIndex}::text[]) OR cohort."parentId" = ANY($${paramIndex}::text[]))`);
        params.push(locationFilter.ids);
        paramIndex++;
      } else {
        // Field-based location filtering (state, district, block, village)
        baseQuery += `
          JOIN "FieldValues" fv ON u."userId" = fv."itemId"
          JOIN "Fields" f ON fv."fieldId" = f."fieldId"
        `;
        conditions.push(`f."name" = $${paramIndex}`);
        params.push(locationFilter.level);
        paramIndex++;

        conditions.push(`fv."value" && $${paramIndex}`);
        params.push(locationFilter.ids);
        paramIndex++;

        const fieldValueTenantIds = parentTenantId && parentTenantId !== tenantId
          ? [tenantId, parentTenantId]
          : [tenantId];
        conditions.push(`fv."tenantId"::text = ANY($${paramIndex}::text[])`);
        params.push(fieldValueTenantIds);
        paramIndex++;
      }
    }

    // Academic year filter: join CohortMembers (if not already joined) and CohortAcademicYear
    if (hasAcademicYear) {
      if (!cmJoined) {
        baseQuery += `
          JOIN "CohortMembers" cm ON u."userId" = cm."userId" AND cm."cohortAcademicYearId" IS NOT NULL
        `;
        cmJoined = true;
      }
      baseQuery += `
        JOIN "CohortAcademicYear" cay ON cm."cohortAcademicYearId" = cay."cohortAcademicYearId"
      `;
      conditions.push(`cay."academicYearId" = $${paramIndex}`);
      params.push(academicYearId);
      paramIndex++;
    }

    // Add role filter if provided
    if (roleFilter && roleFilter.length > 0) {
      baseQuery += `
        JOIN "UserRolesMapping" urm ON u."userId" = urm."userId"
        JOIN "Roles" r ON urm."roleId" = r."roleId"
      `;
      conditions.push(`r."name" = ANY($${paramIndex})`);
      params.push(roleFilter);
      paramIndex++;

      conditions.push(`urm."tenantId" = $${paramIndex}`);
      params.push(tenantId);
      paramIndex++;
    }

    // Add name filter if provided
    if (nameFilter && nameFilter.trim()) {
      conditions.push(`u."name" ILIKE $${paramIndex}`);
      params.push(`%${nameFilter.trim()}%`);
      paramIndex++;
    }

    // Add status filter if provided
    if (statusFilter && statusFilter.length > 0) {
      conditions.push(`utm."status" = ANY($${paramIndex})`);
      params.push(statusFilter);
      paramIndex++;
    }

    // Complete the base query
    baseQuery += `
        WHERE ${conditions.join(' AND ')}
      ),
      paginated_users AS (
        SELECT *, (SELECT COUNT(*) FROM filtered_users) as total_count
        FROM filtered_users
        ORDER BY "${sortField}" ${sortDirection}
        LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
      )
      SELECT pu.*, r."name" as "roleName"
      FROM paginated_users pu
      LEFT JOIN "UserRolesMapping" urm ON pu."userId" = urm."userId" AND pu."tenantId" = urm."tenantId"
      LEFT JOIN "Roles" r ON urm."roleId" = r."roleId"
      ORDER BY pu."${sortField}" ${sortDirection}
    `;

    // Add limit and offset parameters
    params.push(limit, offset);
    return { query: baseQuery, params };
  }

  /**
   * Process optimized user query results
   */
  private async processOptimizedUserResults(
    queryResults: any[],
    customFieldsData: any,
    batchCenterData: any
  ): Promise<any[]> {
    const userMap = new Map();

    // Group results by user (since roles can create multiple rows per user)
    for (const row of queryResults) {
      const userId = row.userId;

      if (!userMap.has(userId)) {
        userMap.set(userId, {
          userId: row.userId,
          username: row.username,
          firstName: row.firstName,
          name: row.name,
          middleName: row.middleName,
          lastName: row.lastName,
          email: row.email,
          mobile: row.mobile,
          gender: row.gender,
          dob: row.dob,
          status: row.tenantStatus,
          createdAt: row.createdAt,
          tenantJoinedAt: row.tenantJoinedAt,
          enrollmentId: row.enrollmentId,
          tenantId: row.tenantId,
          roles: [],
          customfield: customFieldsData[userId] || [],
          cohortData: batchCenterData[userId] || []
        });
      }

      // Add role if it exists and isn't already added
      if (row.roleName && !userMap.get(userId).roles.includes(row.roleName)) {
        userMap.get(userId).roles.push(row.roleName);
      }
    }

    return Array.from(userMap.values());
  }

  /**
   * Get paginated users with all related data in optimized manner
   */
  private async getPaginatedUsers(
    userIds: string[],
    tenantId: string,
    limit: number,
    offset: number,
    sortField: string,
    sortDirection: string,
    customFieldNames?: string[],
    nameFilter?: string,
    statusFilter?: string[],
    academicYearId?: string
  ): Promise<{ totalCount: number; users: any[] }> {
    const apiId = APIID.USER_LIST;

    try {
      // Validate inputs
      if (!userIds || userIds.length === 0) {
        return { totalCount: 0, users: [] };
      }

      // Optimize queries by combining count and details in a single query
      const [combinedUserData, customFieldsData, batchCenterData] = await Promise.allSettled([
        // Step 1: Get user details with total count in single query (optimized)
        this.getUserDetailsWithCount(userIds, tenantId, limit, offset, sortField, sortDirection, nameFilter, statusFilter),

        // Step 2: Get custom fields data (if requested)
        customFieldNames && customFieldNames.length > 0
          ? this.getCustomFieldsData(userIds, customFieldNames, tenantId)
          : Promise.resolve({}),

        // Step 3: Get all cohort associations (batch and center data)
        this.getBatchAndCenterNames(userIds, tenantId, academicYearId)
      ]);

      // Handle any failed promises
      if (combinedUserData.status === 'rejected') {
        throw new Error(`Failed to get user data: ${combinedUserData.reason?.message || 'Unknown error'}`);
      }

      // Custom fields and batch center data are optional - log warnings if they fail
      let finalCustomFieldsData = {};
      if (customFieldsData.status === 'rejected') {
        LoggerUtil.warn(`Failed to fetch custom fields data: ${customFieldsData.reason?.message}`, apiId);
      } else {
        finalCustomFieldsData = customFieldsData.value;
      }

      let finalCohortData = {};
      if (batchCenterData.status === 'rejected') {
        LoggerUtil.warn(`Failed to fetch cohort data: ${batchCenterData.reason?.message}`, apiId);
      } else {
        finalCohortData = batchCenterData.value;
      }

      // Step 4: Combine all data together
      const { totalCount, users } = combinedUserData.value;
      const finalUsers = this.aggregateUserRoles(
        users,
        finalCustomFieldsData,
        customFieldNames || [],
        finalCohortData
      );

      return { totalCount, users: finalUsers };
    } catch (error) {
      LoggerUtil.error(`Error in getPaginatedUsers: ${error.message}`, error.stack, apiId);
      throw error;
    }
  }

  /**
   * Get all cohort associations for users with complete details for cohortData structure
   */
  private async getBatchAndCenterNames(userIds: string[], tenantId: string, academicYearId: string): Promise<any> {
    const apiId = APIID.USER_LIST;
  
    if (!userIds || userIds.length === 0) {
      return {};
    }
  
    try {
      // Get all user assignments with cohort info
      const assignmentQuery = `
        SELECT 
          cm."userId",
          cm."cohortId",
          cm."cohortMembershipId" as "membershipId",
          cm."status" as "membershipStatus",
          cohort."type",
          cohort."parentId"
        FROM public."CohortMembers" cm
        LEFT JOIN public."Cohort" cohort ON cm."cohortId" = cohort."cohortId"
        Join public."CohortAcademicYear" ay ON ay."cohortAcademicYearId" = cm."cohortAcademicYearId"
        WHERE cm."userId" = ANY($1::uuid[])
        AND cohort."tenantId" = $2::uuid
        AND ay."academicYearId" = $3::uuid
      `;


      const assignments = await this.cohortMemberRepository.query(assignmentQuery, [userIds, tenantId, academicYearId]);

      if (assignments.length === 0) {
        LoggerUtil.warn(`No cohort memberships found for any of the ${userIds.length} users`, apiId);
        return {};
      }
  
      // Build query based on type (batch or center)
      const buildQuery = (isBatch: boolean) => {
        const selectedItem = isBatch
          ? `batch."cohortId" as "batchId",
             batch."name" AS "batchName",
             batch."status" AS "batchStatus",
             batch."parentId" as "centerId",
             center."name" AS "centerName",
             center."status" AS "centerStatus"`
          : `NULL as "batchId",
             NULL AS "batchName",
             NULL AS "batchStatus",
             cohort."cohortId" as "centerId",
             cohort."name" AS "centerName",
             cohort."status" AS "centerStatus"`;
  
        const condition = isBatch
          ? `LEFT JOIN public."Cohort" batch ON cm."cohortId" = batch."cohortId"
             LEFT JOIN public."Cohort" center ON batch."parentId"::uuid = center."cohortId"`
          : `LEFT JOIN public."Cohort" cohort ON cm."cohortId" = cohort."cohortId"`;
  
        return `
          SELECT 
            cm."userId",
            cm."cohortMembershipId" as "membershipId",
            cm."status" as "membershipStatus",
            ${selectedItem},
            cm."createdAt"
          FROM 
            public."CohortMembers" cm
            ${condition}
          JOIN public."CohortAcademicYear" ay ON ay."cohortAcademicYearId" = cm."cohortAcademicYearId"
          WHERE 
            cm."userId" = ANY($1::uuid[])
            AND cm."cohortId" = ANY($2::uuid[])
             AND ay."academicYearId" = $3::uuid
          ORDER BY cm."createdAt" DESC
        `;
      };
  
      // Separate batch and center assignments
      const batchData = { userIds: [], cohortIds: [] };
      const centerData = { userIds: [], cohortIds: [] };
  
      assignments.forEach((row: any) => {
        const isBatch = row.type === 'BATCH' && row.parentId !== null;
        const isCenter = row.type === 'COHORT' && row.parentId === null;
        
        if (isBatch) {
          batchData.userIds.push(row.userId);
          batchData.cohortIds.push(row.cohortId);
        } else if (isCenter) {
          centerData.userIds.push(row.userId);
          centerData.cohortIds.push(row.cohortId);
        }
      });
  
      // Run queries and combine results
      const result = [];
  
      if (batchData.userIds.length > 0) {
        const batchResult = await this.usersRepository.query(
          buildQuery(true),
          [batchData.userIds, batchData.cohortIds, academicYearId]
        );
        result.push(...batchResult);
      }
  
      if (centerData.userIds.length > 0) {
        const centerResult = await this.usersRepository.query(
          buildQuery(false),
          [centerData.userIds, centerData.cohortIds, academicYearId]
        );
        result.push(...centerResult);
      }
  
      if (result.length === 0) {
        LoggerUtil.warn(`No cohort memberships found for any of the ${userIds.length} users`, apiId);
        return {};
      }
  
      // Group all results by userId
      const cohortDataMap: Record<string, Array<{
        centerId: string | null;
        centerName: string | null;
        centerStatus: string | null;
        batchId: string | null;
        batchName: string | null;
        batchStatus: string | null;
        cohortMember: {
          status: string;
          membershipId: string;
        };
      }>> = {};
  
      result.forEach((row: any) => {
        if (!cohortDataMap[row.userId]) {
          cohortDataMap[row.userId] = [];
        }
  
        cohortDataMap[row.userId].push({
          centerId: row.centerId ? String(row.centerId) : null,
          centerName: row.centerName || null,
          centerStatus: row.centerStatus || null,
          batchId: row.batchId ? String(row.batchId) : null,
          batchName: row.batchName || null,
          batchStatus: row.batchStatus || null,
          cohortMember: {
            status: row.membershipStatus || 'unknown',
            membershipId: String(row.membershipId)
          }
        });
      });
  
      return cohortDataMap;
  
    } catch (error) {
      return {};
    }
  }

  /**
   * Get count of users with proper error handling and validation
   */
  private async getUserCount(userIds: string[], tenantId: string): Promise<number> {
    const apiId = APIID.USER_LIST;

    try {
      if (!userIds || userIds.length === 0) {
        return 0;
      }

      // Note: tenantId is already validated at controller level

      const query = `
        SELECT COUNT(DISTINCT u."userId") as total
        FROM "Users" u
        LEFT JOIN "UserTenantMapping" utm ON u."userId" = utm."userId"
        WHERE u."userId" = ANY($1) 
          AND utm."tenantId" = $2
          AND u."status" != 'archived'
      `;

      const result = await this.usersRepository.query(query, [userIds, tenantId]);
      const count = parseInt(result[0]?.total || '0');

      LoggerUtil.log(`User count query returned ${count} active users`, apiId);
      return count;
    } catch (error) {
      LoggerUtil.error(`Error in getUserCount: ${error.message}`, error.stack, apiId);
      throw new Error(`Failed to get user count: ${error.message}`);
    }
  }

  /**
   * Get user details with enhanced security and error handling
   */
  private async getUserDetails(
    userIds: string[],
    tenantId: string,
    limit: number,
    offset: number,
    sortField: string,
    sortDirection: string
  ): Promise<any[]> {
    const apiId = APIID.USER_LIST;

    try {
      if (!userIds || userIds.length === 0) {
        return [];
      }

      // Note: Sort parameters are already validated by DTO validators

      const query = `
        SELECT DISTINCT
          u."userId", u."username", u."firstName", u."name", u."middleName", 
          u."lastName", u."email", u."mobile", u."gender", u."dob", 
          u."status", u."createdAt", utm."tenantId", r."name" as "roleName"
        FROM "Users" u
        LEFT JOIN "UserTenantMapping" utm ON u."userId" = utm."userId"
        LEFT JOIN "UserRolesMapping" urm ON u."userId" = urm."userId" AND utm."tenantId" = urm."tenantId"
        LEFT JOIN "Roles" r ON urm."roleId" = r."roleId"
        WHERE u."userId" = ANY($1) 
          AND utm."tenantId" = $2
          AND u."status" != 'archived'
        ORDER BY u."${sortField}" ${sortDirection}
        LIMIT $3 OFFSET $4
      `;

      LoggerUtil.log(`Executing user details query with sort: ${sortField} ${sortDirection}, limit: ${limit}, offset: ${offset}`, apiId);
      const result = await this.usersRepository.query(query, [userIds, tenantId, limit, offset]);

      LoggerUtil.log(`User details query returned ${result.length} rows`, apiId);
      return result;
    } catch (error) {
      LoggerUtil.error(`Error in getUserDetails: ${error.message}`, error.stack, apiId);
      throw new Error(`Failed to get user details: ${error.message}`);
    }
  }

  /**
   * Optimized function that gets user details with count in a single query
   */
  private async getUserDetailsWithCount(
    userIds: string[],
    tenantId: string,
    limit: number,
    offset: number,
    sortField: string,
    sortDirection: string,
    nameFilter?: string,
    statusFilter?: string[]
  ): Promise<{ totalCount: number; users: any[] }> {
    const apiId = APIID.USER_LIST;

    try {
      if (!userIds || userIds.length === 0) {
        return { totalCount: 0, users: [] };
      }

      // Build dynamic WHERE conditions for name and status filters
      const additionalConditions: string[] = [];
      const queryParams: any[] = [userIds, tenantId];
      let paramIndex = 3; // Start from $3 since $1 and $2 are already used

      if (nameFilter && nameFilter.trim()) {
        additionalConditions.push(`u."name" ILIKE $${paramIndex}`);
        queryParams.push(`%${nameFilter.trim()}%`);
        paramIndex++;
      }

      if (statusFilter && statusFilter.length > 0) {
        additionalConditions.push(`u."status" = ANY($${paramIndex})`);
        queryParams.push(statusFilter);
        paramIndex++;
      }

      // Build the WHERE clause
      const whereClause = additionalConditions.length > 0
        ? `AND ${additionalConditions.join(' AND ')}`
        : '';

      // Single optimized query that gets both count and paginated results
      // Fixed: Apply pagination to unique users first, then get their roles
      const query = `
        WITH base_users AS (
          SELECT DISTINCT u."userId", u."username", u."firstName", u."name", u."middleName", 
            u."lastName", u."email", u."mobile", u."gender", u."dob", 
            u."status", u."createdAt", utm."tenantId"
          FROM "Users" u
          LEFT JOIN "UserTenantMapping" utm ON u."userId" = utm."userId"
          WHERE ${userIds.length > 0 ? 'u."userId" = ANY($1)' : '1=1'} 
            AND utm."tenantId" = $2
            ${whereClause}
        ),
        paginated_users AS (
          SELECT *, (SELECT COUNT(*) FROM base_users) as total_count
          FROM base_users
          ORDER BY "${sortField}" ${sortDirection}
          LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
        )
        SELECT pu.*, r."name" as "roleName"
        FROM paginated_users pu
        LEFT JOIN "UserRolesMapping" urm ON pu."userId" = urm."userId" AND pu."tenantId" = urm."tenantId"
        LEFT JOIN "Roles" r ON urm."roleId" = r."roleId"
        ORDER BY pu."${sortField}" ${sortDirection}
      `;

      // Add limit and offset to query parameters
      queryParams.push(limit, offset);

      const result = await this.usersRepository.query(query, queryParams);

      const totalCount = result.length > 0 ? parseInt(result[0].total_count) : 0;

      return { totalCount, users: result };
    } catch (error) {
      LoggerUtil.error(`Error in getUserDetailsWithCount: ${error.message}`, error.stack, apiId);
      throw new Error(`Failed to get user details with count: ${error.message}`);
    }
  }

  /**
   * Aggregate user roles and custom fields with improved data processing
   */
  private aggregateUserRoles(
    userDetails: any[],
    customFieldsData: Record<string, any> = {},
    requestedCustomFields: string[] = [],
    cohortDataMap: Record<string, Array<{
      centerId: string | null;
      centerName: string | null;
      centerStatus: string | null;
      batchId: string | null;
      batchName: string | null;
      batchStatus: string | null;
      cohortMember: {
        status: string;
        membershipId: string;
      };
    }>> = {}
  ): any[] {
    const apiId = APIID.USER_LIST;

    try {
      if (!userDetails || userDetails.length === 0) {
        return [];
      }

      const usersMap = new Map<string, any>();

      userDetails.forEach(user => {
        const { userId, roleName, ...userData } = user;

        if (!userId) {
          LoggerUtil.warn('Skipping user record without userId', apiId);
          return;
        }

        if (usersMap.has(userId)) {
          // User already exists, just add role if new
          const existingUser = usersMap.get(userId);
          if (roleName && typeof roleName === 'string' && !existingUser.roles.includes(roleName)) {
            existingUser.roles.push(roleName);
          }
        } else {
          // Create new user object
          const userObject: any = {
            ...userData,
            userId,
            roles: roleName && typeof roleName === 'string' ? [roleName] : []
          };

          // Only add customfield property if custom fields were requested (location fields only)
          if (requestedCustomFields.length > 0) {
            const userCustomFields = customFieldsData[userId] || {};
            const processedCustomFields: Record<string, any> = {};

            // Initialize ONLY location-based custom fields, completely exclude center and batch
            requestedCustomFields.forEach(fieldName => {
              // Skip center and batch completely - they belong in cohortData only
              if (this.isExcludedFromCustomFields(fieldName)) {
                return; // Skip processing these fields entirely
              }

              let fieldValue: any = null;
              const rawValue = userCustomFields[fieldName];

              if (rawValue !== undefined && rawValue !== null) {
                // ENHANCEMENT: Handle multiple values by joining them with commas
                // Previous behavior: Only displayed first value from array
                // New behavior: Displays all values as comma-separated string
                // Example: ["english", "home_science", "life_skills"] → "english, home_science, life_skills"
                if (Array.isArray(rawValue)) {
                  if (rawValue.length > 0) {
                    // Filter out null/undefined/empty values and join with comma and space
                    const validValues = rawValue.filter(val => val !== null && val !== undefined && val !== '');
                    fieldValue = validValues.length > 0 ? validValues.join(', ') : null;
                  } else {
                    fieldValue = null;
                  }
                } else {
                  fieldValue = rawValue;
                }
              }

              processedCustomFields[fieldName] = fieldValue;
            });

            userObject.customfield = processedCustomFields;
          }

          // Add cohortData array with all batch/center associations for this user
          const userCohortData = cohortDataMap[userId] || [];
          userObject.cohortData = userCohortData;
          //  LoggerUtil.log(`User ${userId} assigned ${userCohortData.length} cohort data entries`, apiId);

          usersMap.set(userId, userObject);
        }
      });

      const result = Array.from(usersMap.values());
      return result;
    } catch (error) {
      LoggerUtil.error(`Error in aggregateUserRoles: ${error.message}`, error.stack, apiId);
      throw new Error(`Failed to aggregate user data: ${error.message}`);
    }
  }

  /**
   * Get custom fields data with comprehensive error handling and caching potential
   */
  private async getCustomFieldsData(
    userIds: string[],
    customFieldNames: string[],
    tenantId: string
  ): Promise<Record<string, Record<string, any>>> {
    const apiId = APIID.USER_LIST;

    try {
      if (!customFieldNames || customFieldNames.length === 0) {
        return {};
      }

      if (!userIds || userIds.length === 0) {
        return {};
      }

      // Filter out batch and center as they're now handled in cohortData
      const regularCustomFields = customFieldNames.filter(name =>
        !this.isExcludedFromCustomFields(name)
      );

      if (regularCustomFields.length === 0) {
        const excludedFields = this.getCohortFilterLevels().join(' and ');
        LoggerUtil.log(`Only ${excludedFields} fields requested - skipping custom fields query`, apiId);
        return {};
      }

      // Get field IDs for requested custom fields (search only by name)
      const fieldsQuery = `
        SELECT "fieldId", "name" 
        FROM "Fields" 
        WHERE "name" = ANY($1)
      `;
      const fieldsResult = await this.usersRepository.query(fieldsQuery, [regularCustomFields]);

      if (fieldsResult.length === 0) {
        LoggerUtil.warn(`No fields found for requested names: ${regularCustomFields.join(', ')}`, apiId);
        return {};
      }

      const foundFields = fieldsResult.map(f => f.name);
      const missingFields = regularCustomFields.filter(name => !foundFields.includes(name));

      if (missingFields.length > 0) {
        LoggerUtil.warn(`Some requested fields not found: ${missingFields.join(', ')}`, apiId);
      }

      const fieldIds = fieldsResult.map(field => field.fieldId);
      const fieldNameMap = fieldsResult.reduce((acc, field) => {
        acc[field.fieldId] = field.name;
        return acc;
      }, {} as Record<string, string>);

      // Get custom field values for the users (search with tenantId)
      const customFieldsQuery = `
        SELECT "itemId", "fieldId", "value"
        FROM "FieldValues" 
        WHERE "fieldId" = ANY($1) 
          AND "itemId" = ANY($2) 
          AND "value" IS NOT NULL
      `;

      const customFieldsResult = await this.usersRepository.query(customFieldsQuery, [fieldIds, userIds]);

      // Structure the data by userId and fieldName
      const customFieldsData: Record<string, Record<string, any>> = {};

      customFieldsResult.forEach(row => {
        const { itemId: userId, fieldId, value } = row;
        const fieldName = fieldNameMap[fieldId];

        if (!fieldName) {
          LoggerUtil.warn(`Unknown fieldId: ${fieldId}`, apiId);
          return;
        }

        if (!customFieldsData[userId]) {
          customFieldsData[userId] = {};
        }

        // Store the value as-is (text[] from database)
        customFieldsData[userId][fieldName] = value || [];
      });


      // Resolve location field IDs to names for state, district, block, village
      const resolvedCustomFieldsData = await this.resolveLocationFieldNames(customFieldsData);

      return resolvedCustomFieldsData;
    } catch (error) {
      LoggerUtil.error(`Error in getCustomFieldsData: ${error.message}`, error.stack, apiId);
      // Return empty object rather than throwing to avoid breaking the main operation
      return {};
    }
  }

  private async resolveLocationFieldNames(customFieldsData: any) {
    // Define location fields that need ID-to-name resolution
    // Note: batch and center are now handled separately via getBatchAndCenterNames function
    const locationFields = ['state', 'district', 'block', 'village'];
    const locationTableMap = {
      'state': { table: 'state', idColumn: 'state_id', nameColumn: 'state_name' },
      'district': { table: 'district', idColumn: 'district_id', nameColumn: 'district_name' },
      'block': { table: 'block', idColumn: 'block_id', nameColumn: 'block_name' },
      'village': { table: 'village', idColumn: 'village_id', nameColumn: 'village_name' }
    };
    
    // Collect all unique IDs for each location field type
    const locationIds = {};
    Object.keys(customFieldsData).forEach(userId => {
      Object.keys(customFieldsData[userId]).forEach(fieldName => {
        if (locationFields.includes(fieldName)) {
          if (!locationIds[fieldName]) {
            locationIds[fieldName] = new Set();
          }

          const fieldValue = customFieldsData[userId][fieldName];
          if (Array.isArray(fieldValue)) {
            fieldValue.forEach(id => {
              if (id) locationIds[fieldName].add(id);
            });
          }
        }
      });
    });

    // Fetch names for each location field type
    const locationNameMaps = {};

    for (const fieldName of Object.keys(locationIds)) {
      if (locationIds[fieldName].size > 0) {
        const tableInfo = locationTableMap[fieldName];
        const idsArray = Array.from(locationIds[fieldName]);

        // Build query for regular location tables
        const nameQuery = `
           SELECT "${tableInfo.idColumn}", "${tableInfo.nameColumn}" 
           FROM "${tableInfo.table}" 
           WHERE "${tableInfo.idColumn}" = ANY($1)
         `;
        const queryParams = [idsArray];

        try {
          const nameResult = await this.usersRepository.query(nameQuery, queryParams);

          // Standard ID to name mapping for all location fields
          locationNameMaps[fieldName] = nameResult.reduce((acc, row) => {
            const id = row[tableInfo.idColumn];
            const name = row[tableInfo.nameColumn];
            // Explicitly check for null/undefined to allow 0 as valid ID
            if (id !== null && id !== undefined && name !== null && name !== undefined) {
              acc[id] = name;
            }
            return acc;
          }, {});
        } catch (error) {
          locationNameMaps[fieldName] = {};
        }
      }
    }

    // Replace IDs with names in the custom fields data
    // Note: batch and center are now handled separately, so they're excluded from this logic
    const resolvedData = {};
    Object.keys(customFieldsData).forEach(userId => {
      resolvedData[userId] = {};
      Object.keys(customFieldsData[userId]).forEach(fieldName => {
        const fieldValue = customFieldsData[userId][fieldName];

        if (locationFields.includes(fieldName) && locationNameMaps[fieldName]) {
          // Replace ID(s) with name(s) for location fields (state, district, block, village)
          if (Array.isArray(fieldValue) && fieldValue.length > 0) {
            // Handle multiple IDs by resolving each one and joining with commas
            const resolvedNames = fieldValue
              .filter(id => id !== null && id !== undefined && id !== '') // Filter out invalid IDs, but allow 0
              .map(id => {
                const resolvedName = locationNameMaps[fieldName][id];
                // Explicitly check if resolvedName exists (not undefined/null) to handle 0 as valid value
                // If resolvedName is 0 or "0", it should be used, not fallback to id
                if (resolvedName !== undefined && resolvedName !== null) {
                  return resolvedName;
                }
                return id; // Fallback to original ID if not found in map
              })
              .filter(name => name !== null && name !== undefined && name !== ''); // Filter out empty results, but allow 0 and "0"

            resolvedData[userId][fieldName] = resolvedNames.length > 0 ? resolvedNames.join(', ') : null;
          } else {
            resolvedData[userId][fieldName] = fieldValue;
          }
        } else {
          // Keep original value for non-location fields (including batch and center which are handled elsewhere)
          // For non-location fields that are arrays, join them with commas
          if (Array.isArray(fieldValue) && fieldValue.length > 0) {
            const validValues = fieldValue.filter(val => val !== null && val !== undefined && val !== '');
            resolvedData[userId][fieldName] = validValues.length > 0 ? validValues.join(', ') : null;
          } else {
            resolvedData[userId][fieldName] = fieldValue;
          }
        }
      }); 
    });

    return resolvedData;
  }
}