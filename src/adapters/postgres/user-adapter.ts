import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import { User, UserStatus } from '../../user/entities/user-entity';
import { FieldValues } from 'src/fields/entities/fields-values.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { UserCreateDto } from '../../user/dto/user-create.dto';
import jwt_decode from 'jwt-decode';
import {
  getKeycloakAdminToken,
  clearCachedAdminToken,
  createUserInKeyCloak,
  updateUserInKeyCloak,
  logoutUserInKeyCloak,
  checkIfUsernameExistsInKeycloak,
  checkIfEmailExistsInKeycloak,
} from '../../common/utils/keycloak.adapter.util';
import { ErrorResponse } from 'src/error-response';
import { SuccessResponse } from 'src/success-response';
import {
  CohortMembers,
  MemberStatus,
} from 'src/cohortMembers/entities/cohort-member.entity';
import {
  OBSERVER_AUTO_TAGS,
  OBSERVER_ROLE_CODE,
  STUDENT_ROLE_CODE,
} from '@utils/roles.constants';
import { LmsEnrollmentService } from 'src/common/services/lms-enrollment.service';
import { isUUID } from 'class-validator';
import { UserSearchDto } from 'src/user/dto/user-search.dto';
import { UserTenantMapping } from 'src/userTenantMapping/entities/user-tenant-mapping.entity';
import { UserRoleMapping } from 'src/rbac/assign-role/entities/assign-role.entity';
import { Tenants } from 'src/userTenantMapping/entities/tenant.entity';
import { Cohort } from 'src/cohort/entities/cohort.entity';
import { COHORT_ROLE_TYPE, Role } from 'src/rbac/role/entities/role.entity';
import { UserData } from 'src/user/user.controller';
import APIResponse from 'src/common/responses/response';
import { Response, query } from 'express';
import { APIID } from 'src/common/utils/api-id.config';
import { IServicelocator } from '../userservicelocator';
import { PostgresFieldsService } from './fields-adapter';
import { PostgresRoleService } from './rbac/role-adapter';
import { FieldValuesDto } from 'src/fields/dto/field-values.dto';
import { CustomFieldsValidation } from '@utils/custom-field-validation';
import { NotificationRequest } from '@utils/notification.axios';
import { JwtUtil } from '@utils/jwt-token';
import { ConfigService } from '@nestjs/config';
import { formatTime } from '@utils/formatTimeConversion';
import { API_RESPONSES } from '@utils/response.messages';
import { TokenExpiredError, JsonWebTokenError } from 'jsonwebtoken';
import { CohortAcademicYearService } from './cohortAcademicYear-adapter';
import { PostgresAcademicYearService } from './academicyears-adapter';
import { LoggerUtil } from 'src/common/logger/LoggerUtil';
import { AuthUtils } from '@utils/auth-util';
import { OtpSendDTO } from 'src/user/dto/otpSend.dto';
import { OtpVerifyDTO } from 'src/user/dto/otpVerify.dto';
import { SendPasswordResetOTPDto } from 'src/user/dto/passwordReset.dto';
import { ActionType, UserUpdateDTO } from 'src/user/dto/user-update.dto';
import config from '../../common/config';
import { CalendarField } from 'src/fields/fieldValidators/fieldTypeClasses';
import { UserCreateSsoDto } from 'src/user/dto/user-create-sso.dto';
import { UserAnonymizeDto } from 'src/user/dto/user-anonymize.dto';
import { UserElasticsearchService } from '../../elasticsearch/user-elasticsearch.service';
import { IUser } from '../../elasticsearch/interfaces/user.interface';
import { isElasticsearchEnabled } from 'src/common/utils/elasticsearch.util';
import { ReferralsService } from 'src/referrals/referrals.service';
import { buildReferLink } from 'src/referrals/utils/referral-slug.util';
import {
  findMissingCreateField,
  firstFieldValue,
  hasText,
  invalidField,
  LOCATION_FIELD_NAMES,
  missingField,
  UserFieldIssue,
} from 'src/user/swadhaar-user-rules';

/** Task 30: notification template key (sql/028_welcome_user_email_template.up.sql) */
export const WELCOME_EMAIL_KEY = 'WELCOME_USER';

interface UpdateField {
  userId: string; // Required
  firstName?: string; // Optional
  lastName?: string; // Optional
  username?: string; // Optional
  email?: string; // Optional
}
/**
 * Privilege that lets a non-admin call POST /user/v1/anonymize. Matches the code already
 * seeded in the Privileges table ('Delete User'), and the one the middleware config and
 * PERMISSIONS.USERS_DELETE both refer to.
 */
const ANONYMIZE_REQUIRED_PRIVILEGE = "users.delete";

@Injectable()
export class PostgresUserService implements IServicelocator {
  axios = require('axios');
  jwt_password_reset_expires_In: any;
  jwt_secret: any;
  reset_frontEnd_url: any;
  reset_backEnd_url: any;
  //SMS notification
  private readonly otpExpiry: number;
  private readonly otpDigits: number;
  private readonly smsKey: string;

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
    private fieldsService: PostgresFieldsService,
    private readonly lmsEnrollmentService: LmsEnrollmentService,
    private readonly postgresRoleService: PostgresRoleService,
    private readonly notificationRequest: NotificationRequest,
    private readonly jwtUtil: JwtUtil,
    private configService: ConfigService,
    private postgresAcademicYearService: PostgresAcademicYearService,
    private readonly cohortAcademicYearService: CohortAcademicYearService,
    private readonly authUtils: AuthUtils,
    private readonly userElasticsearchService: UserElasticsearchService,
    private readonly referralsService: ReferralsService
  ) {
    this.jwt_secret = this.configService.get<string>('RBAC_JWT_SECRET');
    this.jwt_password_reset_expires_In = this.configService.get<string>(
      'PASSWORD_RESET_JWT_EXPIRES_IN'
    );
    this.reset_frontEnd_url =
      this.configService.get<string>('RESET_FRONTEND_URL');
    this.reset_backEnd_url =
      this.configService.get<string>('RESET_BACKEND_URL');
    this.otpExpiry = this.configService.get<number>('OTP_EXPIRY') || 10; // default: 10 minutes
    this.otpDigits = this.configService.get<number>('OTP_DIGITS') || 6;
    this.smsKey = this.configService.get<string>('SMS_KEY');
  }

  public async sendPasswordResetLink(
    request: any,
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
      const backEndUrl = `${this.reset_backEnd_url}/reset-password`;
      const resetToken = await this.jwtUtil.generateTokenForForgotPassword(
        tokenPayload,
        jwtExpireTime,
        jwtSecretKey
      );

      // Format expiration time
      const time = formatTime(jwtExpireTime);
      // Fetch tenant name only when needed (lightweight query, since tenantData is now empty)
      const tenantData = await this.getFirstTenantName(userData.userId);
      const programName = tenantData?.[0]?.tenantName;
      const capilatizeFirstLettterOfProgram = programName
        ? programName.charAt(0).toUpperCase() + programName.slice(1)
        : 'Learner Account';

      // Check if role is sent from request body
      const requestBody = request?.body || {};
      const roleFromBody = requestBody.role;

      // Admin roles that use the admin account verification template
      // This list can be updated in the future based on role code and check from database if needed. For now, we use role names for simplicity.
      const adminRoles = [
        'Regional Admin',
        'ALP Program Admin',
        'Outreach Admin',
        'ELP Admin',
        'Data Reporting Admin',
        'Finance Admin',
        'Tech Admin',
      ];

      let notificationKey;

      if (adminRoles.includes(roleFromBody)) {
        // If an admin role is sent from body, use role-specific notification key
        notificationKey =
          userData?.status === 'inactive'
            ? 'onRegionalAdminCreated'
            : 'OnForgotPasswordReset';
      } else if (roleFromBody === 'Observer') {
        // Observer role uses its own account creation template
        notificationKey =
          userData?.status === 'inactive'
            ? 'OnObserverCreate'
            : 'OnForgotPasswordReset';
      } else {
        // Use existing logic for any other role or when no role is sent from body
        notificationKey =
          userData?.status === 'inactive'
            ? 'onStudentCreated'
            : 'OnForgotPasswordReset';
      }

      // Use key accordingly to send notification (For account verification or password reset)

      // Determine redirect URL for reset password based on user role
      // Fetch role name only when needed for routing (lightweight query)
      const userRole = await this.getFirstRoleName(userData.userId);
      let resetPasswordUrlPath = frontEndUrl;

      if (userRole === 'Admin' || adminRoles.includes(userRole)) {
        resetPasswordUrlPath = backEndUrl;
      }

      // Send Notification
      const notificationPayload = {
        isQueue: false,
        context: 'USER',
        key: notificationKey,
        replacements: {
          '{username}': userData?.firstName
            ? userData.firstName
            : userData?.username,
          '{resetToken}': resetToken,
          '{programName}': capilatizeFirstLettterOfProgram,
          '{expireTime}': time,
          '{resetPasswordUrl}': resetPasswordUrlPath,
          '{redirectUrl}': redirectUrl,
          '{userRole}': roleFromBody || userRole || '',
        },
        email: {
          receipients: [emailOfUser],
        },
      };

      // Determine success and failure messages based on the notification key
      const failureMessage =
        notificationKey === 'OnForgotPasswordReset'
          ? API_RESPONSES.RESET_PASSWORD_LINK_FAILED
          : API_RESPONSES.ACCOUNT_VERIFICATION_LINK_FAILED;

      const successMessage =
        notificationKey === 'OnForgotPasswordReset'
          ? API_RESPONSES.RESET_PASSWORD_LINK_SUCCESS
          : API_RESPONSES.ACCOUNT_VERIFICATION_LINK_SUCCESS;

      const mailSend = await this.notificationRequest.sendNotification(
        notificationPayload
      );

      // Check for errors in the email sending process
      if (mailSend?.result?.email?.errors.length > 0) {
        LoggerUtil.error(
          `${API_RESPONSES.BAD_REQUEST}`,
          `Error: ${failureMessage}`,
          apiId
        );
        return APIResponse.error(
          response,
          apiId,
          mailSend?.result?.email?.errors,
          failureMessage,
          HttpStatus.BAD_REQUEST
        );
      }

      // Log success
      return await APIResponse.success(
        response,
        apiId,
        { email: emailOfUser },
        HttpStatus.OK,
        successMessage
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
    request: any,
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
      // Optimized: Fetch only required fields in a single query
      const userDetail = await this.usersRepository.findOne({
        where: { userId: decoded.sub },
        select: [
          'userId',
          'username',
          'email',
          'firstName',
          'temporaryPassword',
          'status',
        ],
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

      // Get Keycloak admin token (cached to reduce load on Keycloak)
      const keycloakResponse = await getKeycloakAdminToken();
      const keyClocktoken = keycloakResponse.data.access_token;

      // Prepare userData object with only required fields for resetKeycloakPassword
      // Tenant data will be fetched asynchronously in notification (not blocking response)
      // const tenantData = userDetail.email ? await this.getFirstTenantName(userDetail.userId) : null;
      const userData: any = {
        userId: userDetail.userId,
        username: userDetail.username,
        email: userDetail.email,
        firstName: userDetail.firstName,
        // Construct name field for notification (used in resetKeycloakPassword)
        name: userDetail.firstName || userDetail.username,
        temporaryPassword: userDetail.temporaryPassword,
        status: userDetail.status,
        tenantData: null, // Will be fetched async in notification
      };

      let apiResponse: any;
      try {
        apiResponse = await this.resetKeycloakPassword(
          request,
          userData,
          keyClocktoken,
          body.newPassword,
          userDetail.userId
        );

        // Update tempPassword and user status
        if (apiResponse?.statusCode === 204) {
          // Initialize an empty object to collect fields that need to be updated
          const updatePayload: any = {};

          // If the user's temporary password is still enabled, set it to false
          if (userDetail.temporaryPassword) {
            updatePayload.temporaryPassword = false;
          }

          // If the user account is currently inactive, activate it by updating the status
          if (userDetail.status === 'inactive') {
            updatePayload.status = 'active';
          }

          // Only call the update function if there is at least one field to update
          if (Object.keys(updatePayload).length > 0) {
            await this.usersRepository.update(userDetail.userId, updatePayload);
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
      } else if (e.name === 'InvalidTokenError') {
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
    request: any,
    response: any,
    userSearchDto: UserSearchDto
  ) {
    const apiId = APIID.USER_LIST;
    try {
      // Extract includeCustomFields from the main DTO, default to true if not specified
      const includeCustomFields = userSearchDto.includeCustomFields !== false;

      const findData = await this.findAllUserDetails(
        userSearchDto,
        includeCustomFields,
        tenantId
      );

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

      // Check if CSV export is enabled
      if (userSearchDto.includeDisplayValues === true) {
        // Ensure findData contains an array before mapping
        const userArray = Array.isArray(findData.getUserDetails)
          ? findData.getUserDetails
          : [];

        const userIds: string[] = Array.from(
          new Set(
            userArray
              .map((user) => user.createdBy)
              .filter((id) => typeof id === 'string')
          )
        );

        if (userIds.length > 0) {
          try {
            const userDetails = await this.getUserNamesByIds(userIds);

            // Map userDetails into findData
            findData.getUserDetails = userArray.map((user) => ({
              ...user,
              createdByName: user.createdBy
                ? userDetails[user.createdBy] || null
                : null,
              updatedByName: user.updatedBy
                ? userDetails[user.updatedBy] || null
                : null,
            }));
          } catch (error) {
            LoggerUtil.error(
              `${API_RESPONSES.SERVER_ERROR}`,
              `Error fetching user names: ${error.message}`,
              apiId
            );
          }
        }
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

  //get user name by id
  async getUserNamesByIds(userIds: string[]): Promise<Record<string, string>> {
    if (!userIds || userIds.length === 0) {
      return {};
    }
    const query = `SELECT U."userId",U."firstName",U."lastName" FROM public."Users" U WHERE U."userId" = ANY($1)`;
    const users = await this.usersRepository.query(query, [userIds]);

    return users.reduce((acc, user) => {
      acc[user.userId] = `${user.firstName} ${user.lastName}`;
      return acc;
    }, {} as Record<string, string>);
  }

  async findAllUserDetails(
    userSearchDto,
    includeCustomFields: boolean = true,
    tenantId?: string
  ) {
    let { limit, offset, filters, exclude, sort } = userSearchDto;
    let excludeCohortIdes;
    let excludeUserIdes;

    offset = offset ? `OFFSET ${offset}` : '';
    limit = limit ? `LIMIT ${limit}` : '';
    const result = {
      totalCount: 0,
      getUserDetails: [],
    };

    let whereCondition = `WHERE`;
    let index = 0;
    const searchCustomFields: any = {};

    const userAllKeys = this.usersRepository.metadata.columns.map(
      (column) => column.propertyName
    );
    const userKeys = userAllKeys.filter(
      (key) => key !== 'district' && key !== 'state'
    );

    // Swadhaar: no implicit role default. The earlier Aspire "Student" default
    // hid every Swadhaar user (Trainer, District In-charge, ARM, admins) when a
    // screen sent no role. With no role filter the list returns every role in
    // the caller's tenant (tenant scoping below). `role: "all"` still works.
    const roleFilterColumn = 'name';
    filters = { ...(filters ?? {}) };
    if (
      filters.role === undefined ||
      filters.role === null ||
      String(filters.role).trim() === '' ||
      String(filters.role).trim().toLowerCase() === 'all'
    ) {
      delete filters.role;
    }

    if (filters && Object.keys(filters).length > 0) {
      // this is project requirement to handle country filter based on role so this is aspire specific code
      // Check if role is Regional Admin to determine country filtering strategy
      const isRegionalAdmin = filters.role === 'Regional Admin';

      for (const [key, value] of Object.entries(filters)) {
        // Aspire Leaders-specific: the All Participants list's optional
        // "Application Country" filter - country NAMES matched against the
        // application-country snapshot on CohortMembers.user_cohort_country_id.
        //
        // This list is not scoped to a cohort, so "application country" here
        // means ANY of the user's cohort applications: a user is kept when at
        // least one of their CohortMembers rows carries a matching snapshot,
        // whatever cohort it belongs to. Handled explicitly (and `continue`d)
        // because it is not a Users column and would otherwise fall through to
        // searchCustomFields and be looked up as a custom field that does not
        // exist.
        //
        // Strictly additive: when the filter is absent, or carries no usable
        // country name, NO condition is added and this query stays byte-for-
        // byte what it is today.
        if (key === 'applicationCountry') {
          const applicationCountryCondition =
            this.buildAnyApplicationCountryCondition(value);
          if (applicationCountryCondition) {
            if (index > 0) {
              whereCondition += ` AND `;
            }
            whereCondition += ` ${applicationCountryCondition}`;
            index++;
          }
          continue;
        }

        // Task 21: organisation filters. Handled explicitly because the generic
        // column branch below does an exact "=" on String(value), which breaks
        // for arrays. Empty values add no condition.
        if (key === 'organisationCode' || key === 'employeeId') {
          const condition = this.buildOrganisationFilterCondition(key, value);
          if (condition) {
            if (index > 0) {
              whereCondition += ` AND `;
            }
            whereCondition += ` ${condition}`;
            index++;
          }
          continue;
        }

        // Special handling for country field based on role
        if (key === 'country') {
          if (isRegionalAdmin) {
            // For Regional Admin, treat country as custom field

            searchCustomFields[key] = value;
            continue;
          } else {
            // For other roles, treat country as standard user table column
          }
        }

        if (userKeys.includes(key) || (key === 'country' && !isRegionalAdmin)) {
          // Aspire Leaders: a "country" filter from the client now targets the
          // user's CURRENT country of residence. Users.country (country of
          // origin) is retired from the profile and is no longer maintained, so
          // filtering on it would miss every user who joined after the change.
          // The key itself is left alone so the comparisons below keep working;
          // only the column the SQL touches changes.
          const columnKey = key === 'country' ? 'currentCountry' : key;
          if (
            key !== 'firstName' &&
            Array.isArray(value) &&
            value.every((item) => typeof item === 'string') &&
            value.length === 0 &&
            (key === 'status' ||
              key === 'email' ||
              key === 'userId' ||
              key === 'country' ||
              key === 'permanentCountry' ||
              key === 'currentCountry' ||
              key === 'auto_tags')
          ) {
            continue;
          }
          if (index > 0) {
            whereCondition += ` AND `;
          }
          if (key === 'firstName') {
            // Escape SQL special characters to prevent SQL injection
            const escapedValue = this.escapeSqlLiteral(String(value));
            whereCondition += ` U."${columnKey}" ILIKE '%${escapedValue}%'`;
          } else {
            if (
              key === 'status' ||
              key === 'email' ||
              key === 'userId' ||
              key === 'country' ||
              key === 'permanentCountry' ||
              key === 'currentCountry' ||
              key === 'auto_tags'
            ) {
              if (
                Array.isArray(value) &&
                value.every((item) => typeof item === 'string')
              ) {
                if (key === 'auto_tags') {
                  const escaped = value
                    .map((tag) => `'${tag.trim().replace(/'/g, "''")}'`)
                    .join(',');
                  whereCondition += ` (U."auto_tags" && ARRAY[${escaped}]::text[])`;
                } else {
                  // Handle other array fields (status, email, userId, country)
                  const status = value
                    .map((item) => {
                      const trimmed =
                        key === 'country' ||
                        key === 'permanentCountry' ||
                        key === 'currentCountry'
                          ? item.trim()
                          : item.trim().toLowerCase();
                      // Escape SQL special characters to prevent SQL injection (e.g., "Côte d'Ivoire")
                      const escaped = this.escapeSqlLiteral(trimmed);
                      return `'${escaped}'`;
                    })
                    .join(',');
                  whereCondition += ` U."${columnKey}" IN(${status})`;
                }
              }
            } else {
              // Escape SQL special characters to prevent SQL injection
              const escapedValue = this.escapeSqlLiteral(String(value));
              whereCondition += ` U."${columnKey}" = '${escapedValue}'`;
            }
          }
          index++;
        } else {
          if (key == 'role') {
            if (index > 0) {
              whereCondition += ` AND `;
            }
            const escapedRole = this.escapeSqlLiteral(String(value));
            whereCondition += ` R."${roleFilterColumn}" = '${escapedRole}'`;
            index++;
          } else if (key == 'searchtext') {
            // searchtext will be processed separately after the filters loop
          } else {
            searchCustomFields[key] = value;
          }
        }
      }
    }

    // Scope the list to the caller's tenant (the `tenantid` header): only users
    // with a role mapping in that tenant, and only their roles in it. Without
    // this every tenant's users were returned.
    if (tenantId && isUUID(tenantId)) {
      if (index > 0) {
        whereCondition += ` AND `;
      }
      whereCondition += ` UR."tenantId" = '${tenantId}'`;
      index++;
    }

    if (exclude && Object.keys(exclude).length > 0) {
      Object.entries(exclude).forEach(([key, value]) => {
        if (key == 'cohortIds') {
          excludeCohortIdes = value;
        }
        if (key == 'userIds') {
          excludeUserIdes = value;
        }
      });
    }

    let orderingCondition = '';
    if (sort && Object.keys(sort).length > 0) {
      orderingCondition = `ORDER BY U."${sort[0]}" ${sort[1]}`;
    }

    let getUserIdUsingCustomFields;

    //If source config in source details from fields table is not exist then return false
    if (Object.keys(searchCustomFields).length > 0) {
      const context = 'USERS';
      getUserIdUsingCustomFields =
        await this.fieldsService.filterUserUsingCustomFields(
          context,
          searchCustomFields
        );

      if (getUserIdUsingCustomFields == null) {
        return false;
      }
    }

    if (getUserIdUsingCustomFields && getUserIdUsingCustomFields.length > 0) {
      const userIdsDependsOnCustomFields = getUserIdUsingCustomFields
        .map((userId) => `'${userId}'`)
        .join(',');
      whereCondition += `${
        index > 0 ? ' AND ' : ''
      } U."userId" IN (${userIdsDependsOnCustomFields})`;
      index++;
    }

    // Add searchtext filter if provided
    if (filters?.searchtext && filters.searchtext.trim().length >= 2) {
      try {
        const searchWhereClause = this.buildSearchTextWhereClause(
          filters.searchtext
        );

        if (searchWhereClause) {
          const searchCondition = searchWhereClause.replace(/^AND\s+/, '');

          if (whereCondition === 'WHERE') {
            whereCondition += ` ${searchCondition}`;
          } else {
            whereCondition += ` AND ${searchCondition}`;
          }
        }
      } catch (error) {
        console.error('Error building search text where clause:', error);
        // Continue without search filter if there's an error
      }
    }

    const userIds =
      excludeUserIdes?.length > 0
        ? excludeUserIdes.map((userId) => `'${userId}'`).join(',')
        : null;

    const cohortIds =
      excludeCohortIdes?.length > 0
        ? excludeCohortIdes.map((cohortId) => `'${cohortId}'`).join(',')
        : null;

    if (userIds || cohortIds) {
      const userCondition = userIds ? ` U."userId" NOT IN (${userIds})` : '';
      const cohortCondition = cohortIds
        ? `CM."cohortId" NOT IN (${cohortIds})`
        : '';
      const combinedCondition = [userCondition, cohortCondition]
        .filter(String)
        .join(' AND ');
      whereCondition += (index > 0 ? ' AND ' : '') + combinedCondition;
    } else if (index === 0) {
      whereCondition = '';
    }

    //Get user core fields data

    // Fix the SQL query construction - add proper WHERE clause
    const whereClause =
      whereCondition && whereCondition !== 'WHERE' ? whereCondition : '';
    const query = `SELECT U."userId", U."username",U."email", U."firstName", U."middleName", U."lastName", U."gender", U."dob", R."name" AS role, U."mobile", U."createdBy",U."updatedBy", U."createdAt", U."updatedAt", U.status,U.country,U."permanentCountry" , U."currentCountry" ,U.auto_tags, U."employeeId", U."organisationCode", U."organisationName", COUNT(*) OVER() AS total_count
      FROM  public."Users" U
      LEFT JOIN public."UserRolesMapping" UR
      ON UR."userId" = U."userId"
      LEFT JOIN public."Roles" R
      ON R."roleId" = UR."roleId" ${whereClause} GROUP BY U."userId", R."name" ${orderingCondition} ${offset} ${limit}`;

    const userDetails = await this.usersRepository.query(query);

    if (userDetails.length > 0) {
      result.totalCount = parseInt(userDetails[0].total_count, 10);

      // Get user custom field data only if includeCustomFields is true.
      // Pre-fetch the country list once for the whole page rather than once
      // per user inside the loop below (getUserCustomFieldDetails would
      // otherwise run its own `SELECT name FROM countries` for every row).
      const countryNames = includeCustomFields
        ? await this.fieldsService.getCountryNames()
        : [];
      for (const userData of userDetails) {
        if (includeCustomFields) {
          const customFields =
            await this.fieldsService.getUserCustomFieldDetails(
              userData.userId,
              undefined,
              countryNames
            );
          userData['customFields'] = customFields.map((data) => ({
            fieldId: data?.fieldId,
            label: data?.label,
            value: data?.value, // Already an array for country fields
            code: data?.code,
            type: data?.type,
          }));
        } else {
          // Set empty array when customFields should be excluded
          userData['customFields'] = [];
        }
        result.getUserDetails.push(userData);
      }
    } else {
      return false;
    }
    return result;
  }

  async getUsersDetailsById(
    userData: UserData,
    response: any,
    includeCustomFields: boolean = true
  ) {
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

      const [userDetails, userRole] = await Promise.all([
        this.findUserDetails(userData?.userId),
        userData && userData?.tenantId
          ? this.findUserRoles(userData?.userId, userData?.tenantId)
          : Promise.resolve(null),
      ]);

      let roleInUpper;
      if (userRole) {
        roleInUpper = userRole ? userRole.title.toUpperCase() : null;
        userDetails['role'] = userRole.title;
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

      // Only fetch custom fields if includeCustomFields is true
      if (userData && userData?.fieldValue && includeCustomFields) {
        const context = 'USERS';
        const contextType = roleInUpper;
        // customFields = await this.fieldsService.getFieldValuesData(userData.userId, context, contextType, ['All'], true);
        customFields = await this.fieldsService.getUserCustomFieldDetails(
          userData.userId
        );
      } else {
        // Set empty array when customFields should be excluded
        customFields = [];
      }

      result.userData = userDetails;

      // Map customFields - value is already an array for country fields
      result.userData['customFields'] = customFields.map((data: any) => ({
        fieldId: data?.fieldId,
        label: data?.label,
        value: data?.value, // Already an array for country fields
        code: data?.code,
        type: data?.type,
      }));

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
      select: ['title', 'code'],
    });
    return role;
  }

  /**
   * Lightweight method to check user status for login (no tenant/role data)
   * Optimized for login flow where we only need to verify user exists and is active
   */
  async findUserStatusForLogin(username: string) {
    const userDetails = await this.usersRepository.findOne({
      where: { username },
      select: ['userId', 'username', 'status'],
    });
    return userDetails;
  }

  async findUserDetails(userId, username?: any, tenantId?: string) {
    const whereClause: any = { userId: userId };
    if (username && userId === null) {
      delete whereClause.userId;
      whereClause.username = username;
    }
    const userDetails = await this.usersRepository.findOne({
      where: whereClause,
      select: [
        'userId',
        'username',
        'firstName',
        'middleName',
        'lastName',
        'gender',
        'dob',
        'mobile',
        'email',
        'temporaryPassword',
        'status',
        'createdAt',
        'createdBy',
        'deviceId',
        'mobile_country_code',
        'country',
        'permanentCountry',
        'currentCountry',
        'auto_tags',
        'employeeId',
        'organisationCode',
        'organisationName',
      ],
    });
    if (!userDetails) {
      return false;
    }

    // Fetch tenant/role data (optimized: only essential fields, no privileges/tenantName)
    const tenantDetails = await this.userTenantRoleData(
      userDetails.userId,
      tenantId
    );
    userDetails['tenantData'] = tenantDetails || [];

    return userDetails;
  }

  /**
   * Lightweight method to get the first role name for a user
   * Used for role-based routing (e.g., Admin/Regional Admin get backend URL)
   * Optimized to fetch only role name, not full tenant/role data
   */
  async getFirstRoleName(userId: string): Promise<string | null> {
    const query = `
      SELECT 
        R.name AS "roleName"
      FROM 
        public."UserTenantMapping" UTM
      INNER JOIN 
        public."UserRolesMapping" URM ON URM."userId" = UTM."userId" AND URM."tenantId" = UTM."tenantId"
      INNER JOIN 
        public."Roles" R ON R."roleId" = URM."roleId"
      WHERE 
        UTM."userId" = $1
      ORDER BY 
        UTM."Id"
      LIMIT 1;
    `;

    const result = await this.usersRepository.query(query, [userId]);
    if (result && result.length > 0 && result[0].roleName) {
      return result[0].roleName;
    }
    return null;
  }

  /**
   * Every role CODE granted to a user, lower-cased.
   *
   * Two reasons it is not getFirstRoleName():
   *  - That method answers with `ORDER BY UTM."Id" LIMIT 1`, one arbitrary
   *    grant. Fine for the landing-page routing it was written for, wrong for
   *    "is this user allowed to do X": a multi-role user would be judged on
   *    whichever grant happens to sort first.
   *  - It returns `name`, but roles are identified by `code` in
   *    shiksha-middleware's route config and in the admin frontend
   *    (`admin`, `regional_admin`, `alp_program_admin`). Matching on `name`
   *    silently rejected roles the middleware had already admitted. `code` is
   *    the single spelling every layer agrees on, and is NOT NULL on Roles.
   *
   * NOT scoped to a tenant - returns roles across every tenant the user
   * belongs to. Callers needing per-tenant authorisation must narrow further.
   */
  async getRoleCodes(userId: string): Promise<Set<string>> {
    const query = `
      SELECT DISTINCT
        R.code AS "roleCode"
      FROM 
        public."UserTenantMapping" UTM
      INNER JOIN 
        public."UserRolesMapping" URM ON URM."userId" = UTM."userId" AND URM."tenantId" = UTM."tenantId"
      INNER JOIN 
        public."Roles" R ON R."roleId" = URM."roleId"
      WHERE 
        UTM."userId" = $1;
    `;

    const result: { roleCode?: string }[] = await this.usersRepository.query(
      query,
      [userId]
    );

    const codes = new Set<string>();
    for (const row of result ?? []) {
      if (row.roleCode) codes.add(row.roleCode.trim().toLowerCase());
    }
    return codes;
  }

  /**
   * Optimized: Get only the first tenant name for a user (lightweight query)
   * Used for notifications where only tenant name is needed
   */
  async getFirstTenantName(
    userId: string
  ): Promise<Array<{ tenantName: string }> | null> {
    const query = `
      SELECT 
        DISTINCT ON (T."tenantId") 
        T.name AS "tenantName"
      FROM 
        public."UserTenantMapping" UTM
      LEFT JOIN 
        public."Tenants" T 
      ON 
        T."tenantId" = UTM."tenantId" 
      WHERE 
        UTM."userId" = $1
      ORDER BY 
        T."tenantId", UTM."Id"
      LIMIT 1;`;

    const result = await this.usersRepository.query(query, [userId]);
    if (result && result.length > 0 && result[0].tenantName) {
      return [{ tenantName: result[0].tenantName }];
    }
    return null;
  }

  /**
   * Optimized: Get tenant/role data with only essential fields
   * Returns: tenantId, userTenantMappingId, roleId, roleName, roleCode, displayName
   * Does NOT fetch: tenantName, privileges (for performance optimization)
   *
   * TO ENABLE PRIVILEGES/TENANTNAME IN FUTURE:
   * 1. Uncomment privilege fetching code below
   * 2. Add tenantName to SELECT query
   * 3. Add privileges field to combinedResult.push()
   */
  async userTenantRoleData(userId: string, tenantId?: string) {
    // Optimized query: Only fetch tenantId and userTenantMappingId (skip tenantName for performance)
    const query = `
  SELECT 
    DISTINCT ON (UTM."tenantId") 
    UTM."tenantId", 
    UTM."Id" AS userTenantMappingId
  FROM 
    public."UserTenantMapping" UTM
  WHERE 
    UTM."userId" = $1
  ORDER BY 
    UTM."tenantId", UTM."Id";`;

    const result = await this.usersRepository.query(query, [userId]);

    // Early return if no tenants found
    if (!result || result.length === 0) {
      return [];
    }

    // Extract all tenantIds for batch loading (handle both camelCase and lowercase)
    // PostgreSQL raw queries typically return lowercase property names
    const tenantIds = result
      .map((data) => data.tenantid || data.tenantId)
      .filter(Boolean);

    // Batch load all roles for all tenants in a single query
    const allRoleData =
      tenantIds.length > 0
        ? await this.postgresRoleService.findUserRoleDataBatch(
            userId,
            tenantIds
          )
        : [];

    // Create a map of tenantId -> role data for quick lookup
    // TypeORM getRawMany() returns lowercase property names for aliases
    const roleDataMap = new Map<string, any[]>();
    for (const roleData of allRoleData) {
      // Handle both camelCase and lowercase property names from TypeORM
      // TypeORM getRawMany() typically returns lowercase: "tenantId" alias becomes "tenantid"
      const tenantId = roleData.tenantid || roleData.tenantId;
      if (tenantId) {
        // Store with the actual tenantId value (don't normalize UUIDs)
        if (!roleDataMap.has(tenantId)) {
          roleDataMap.set(tenantId, []);
        }
        roleDataMap.get(tenantId).push(roleData);
      }
    }

    // ============================================================================
    // OPTIMIZATION: Privilege fetching commented out for performance
    // Frontend only needs: tenantId, userTenantMappingId, roleId, roleName
    // Privileges are not needed and add 100-300ms latency per request
    //
    // TO ENABLE PRIVILEGES IN FUTURE:
    // 1. Uncomment the code below
    // 2. This will fetch privileges for all roles
    // 3. Add 'privileges' field to the combinedResult.push() below
    // ============================================================================

    // // Collect all unique roleIds for batch privilege loading
    // const allRoleIds = [
    //   ...new Set(allRoleData.map((rd) => rd.roleid || rd.roleId)),
    // ].filter(Boolean);

    // // Batch load all privileges in a single query
    // const allPrivilegeData =
    //   allRoleIds.length > 0
    //     ? await this.postgresRoleService.findPrivilegeByRoleId(allRoleIds)
    //     : [];

    // // Create a map of roleId -> privileges for quick lookup
    // const privilegeMap = new Map<string, string[]>();
    // for (const privData of allPrivilegeData) {
    //   // TypeORM getRawMany() returns lowercase: "roleId" alias becomes "roleid"
    //   const roleId = privData.roleid || privData.roleId;
    //   if (roleId) {
    //     // Store with the actual roleId value (don't normalize UUIDs)
    //     if (!privilegeMap.has(roleId)) {
    //       privilegeMap.set(roleId, []);
    //     }
    //     privilegeMap.get(roleId).push(privData.name);
    //   }
    // }

    // Build the result array with only required fields (optimized for frontend)
    const combinedResult = [];
    for (const data of result) {
      // Handle both camelCase and lowercase property names from PostgreSQL raw query
      // PostgreSQL raw queries typically return lowercase property names
      const tenantId = data.tenantid || data.tenantId;
      // tenantName removed from query for performance (not needed by frontend)
      const userTenantMappingId =
        data.usertenantmappingid ||
        data.userTenantMappingId ||
        data.id ||
        data.Id;

      if (!tenantId) {
        continue; // Skip if no tenantId
      }

      // Lookup role data for this tenant
      // Try both the exact tenantId and also check if it exists in the map with different casing
      let tenantRoleData = roleDataMap.get(tenantId);
      // Fallback: if not found, try to find by iterating (in case of property name mismatch)
      if (!tenantRoleData && roleDataMap.size > 0) {
        // Try to find matching tenantId in the map
        for (const [mapTenantId, roles] of roleDataMap.entries()) {
          if (
            mapTenantId === tenantId ||
            String(mapTenantId).toLowerCase() === String(tenantId).toLowerCase()
          ) {
            tenantRoleData = roles;
            break;
          }
        }
      }

      if (tenantRoleData && tenantRoleData.length > 0) {
        // Use the first role (matching original behavior)
        const roleData = tenantRoleData[0];
        const roleId = roleData.roleid || roleData.roleId;
        // Handle both lowercase and camelCase property names from TypeORM
        const roleName = roleData.title || roleData.Title;
        const roleCode = roleData.code || roleData.Code;
        // Roles.displayName (sql/023): the label the apps show, e.g. "District In-charge"
        // for code cfl. Falls back to the role name when it is not set.
        const displayName =
          roleData.displayName || roleData.displayname || roleName;

        // ============================================================================
        // OPTIMIZATION: Privileges commented out - not needed by frontend
        // Uncomment below if privileges are needed in future
        // ============================================================================
        // const privileges = privilegeMap.get(roleId) || [];

        combinedResult.push({
          // tenantName: tenantName, // Commented out - not needed by frontend
          tenantId: tenantId,
          userTenantMappingId: userTenantMappingId,
          roleId: roleId,
          roleName: roleName,
          roleCode: roleCode,
          displayName: displayName,
          // privileges: privileges, // Commented out - not needed by frontend
        });
      }
    }

    return combinedResult;
  }

  async updateUser(userDto, response: Response, request?: any) {
    const apiId = APIID.USER_UPDATE;
    try {
      const updatedData = {};
      const editIssues = {};

      // Resolve logged-in user for updatedBy: from query param (middleware), request.user (guard), or Bearer token.
      let loggedInUserId: string | null = null;
      if (request?.query?.userId && typeof request.query.userId === 'string') {
        loggedInUserId = request.query.userId.trim() || null;
      } else if (request?.user?.userId) {
        loggedInUserId = request.user.userId;
      } else if (request?.headers?.authorization) {
        try {
          const token = request.headers.authorization.replace(/^Bearer\s+/i, '').trim();
          const decoded: { sub?: string } = token ? jwt_decode(token) : null;
          loggedInUserId = decoded?.sub ?? null;
        } catch {
          loggedInUserId = null;
        }
      }
      const user = await this.usersRepository.findOne({
        where: { userId: userDto.userId },
      });
      if (!user) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.USER_NOT_FOUND,
          HttpStatus.BAD_REQUEST
        );
      }

      // Aspire Leaders-specific: snapshot before the update, so we can tell
      // afterward whether currentCountry actually changed - see
      // syncOpenCohortCountryOnProfileUpdate() and
      // docs/regional-admin-cohort-country-report.md §11.
      const previousCurrentCountry = user.currentCountry;

      // Task 20: employeeId / organisationCode / organisationName. Validated
      // before Keycloak and the DB write so a 409 leaves nothing half-updated.
      if (userDto?.userData) {
        const headerTenantId = request?.headers?.tenantid;
        const tenantIds =
          headerTenantId && isUUID(headerTenantId)
            ? [headerTenantId]
            : await this.getUserTenantIds(userDto.userId);
        const orgIssue = await this.applyOrganisationFields(
          userDto.userData,
          tenantIds,
          user
        );
        if (orgIssue) {
          return APIResponse.error(
            response,
            apiId,
            orgIssue.error,
            orgIssue.message,
            orgIssue.status,
            orgIssue.field
          );
        }
      }

      // B10: a new or changed branch must be active and in the user's district; no new
      // "Other" branch. Unchanged location values are not re-checked. A changed state
      // is also written to Users.state.
      if (userDto?.customFields?.length > 0) {
        const headerTenantId = request?.headers?.tenantid;
        const tenantId =
          headerTenantId && isUUID(headerTenantId)
            ? headerTenantId
            : (await this.getUserTenantIds(userDto.userId))[0] ?? null;
        const location = await this.applyLocationRules(
          { customFields: userDto.customFields },
          tenantId,
          userDto.userId
        );
        if (location.issue) {
          return APIResponse.error(
            response,
            apiId,
            location.issue.error,
            location.issue.message,
            location.issue.status,
            location.issue.field
          );
        }
        if (location.stateName && location.stateName !== user.state) {
          userDto.userData = { ...(userDto.userData ?? {}), state: location.stateName };
        }
      }


      //mutideviceId
      if (userDto?.userData?.deviceId) {
        let deviceIds: any;
        if (userDto.userData.action === ActionType.ADD) {
          // add deviceId
          deviceIds = await this.loginDeviceIdAction(
            userDto.userData.deviceId,
            userDto.userId,
            user.deviceId
          );
          userDto.userData.deviceId = deviceIds;
        } else if (userDto.userData.action === ActionType.REMOVE) {
          //remove deviceId
          deviceIds = await this.onLogoutDeviceId(
            userDto.userData.deviceId,
            userDto.userId,
            user.deviceId
          );
          userDto.userData.deviceId = deviceIds;
        }
      }

      const { username, firstName, lastName, email } = userDto.userData;
      const userId = userDto.userId;
      const keycloakReqBody = { username, firstName, lastName, userId, email };

      const userData = userDto.userData;

      // Decide whether to call Keycloak on this update.
      // - We must not use `if (username || firstName || ...)` alone: empty string is falsy, so e.g. lastName: ""
      //   would skip Keycloak and leave IdP out of sync with the DB.
      // - We must not sync on "key exists" only: JSON may send null/undefined; the Keycloak client omits those
      //   fields, so the request becomes a no-op PUT that can still fail and block the whole update.
      const keycloakFieldWouldSync = (key: string): boolean => {
        if (!userData || !Object.prototype.hasOwnProperty.call(userData, key)) {
          return false;
        }
        const v = (userData as Record<string, unknown>)[key];
        // Include empty string (explicit clear); exclude only missing/nullish values.
        return v !== undefined && v !== null;
      };
      const shouldSyncKeycloak =
        keycloakFieldWouldSync('username') ||
        keycloakFieldWouldSync('firstName') ||
        keycloakFieldWouldSync('lastName') ||
        keycloakFieldWouldSync('email');

      if (shouldSyncKeycloak) {
        try {
          const keycloakUpdateResult = await this.updateUsernameInKeycloak(
            keycloakReqBody
          );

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

      // Prepare userData for DB: createdBy and updatedBy are never taken from body (audit is server-controlled from token).
      const sanitizedUserData = { ...userDto.userData };
      delete sanitizedUserData['createdBy'];
      delete sanitizedUserData['updatedBy'];
      if (loggedInUserId) {
        sanitizedUserData['updatedBy'] = loggedInUserId;
      }

      if (userDto.userData) {
        await this.updateBasicUserDetails(userDto.userId, sanitizedUserData);
        updatedData['basicDetails'] = userDto.userData;

        // Aspire Leaders-specific: only when currentCountry was actually part
        // of this update AND actually changed - most profile edits never
        // touch it, so this adds no overhead to the common case. Fires after
        // the real update above has already succeeded; deliberately not
        // hooked into updateBasicUserDetails() itself, since that's also
        // called by bulk-import's updateExistingUserForBulk() - see
        // docs/regional-admin-cohort-country-report.md §11.5/§11.8 for why
        // that path is intentionally left to the nightly reconciliation job
        // instead.
        if (
          Object.prototype.hasOwnProperty.call(
            sanitizedUserData,
            'currentCountry'
          ) &&
          sanitizedUserData['currentCountry'] !== previousCurrentCountry
        ) {
          await this.syncOpenCohortCountryOnProfileUpdate(userDto.userId);
        }
      }

      LoggerUtil.log(
        API_RESPONSES.USER_BASIC_DETAILS_UPDATE,
        apiId,
        userDto?.userId
      );

      if (userDto?.customFields?.length > 0) {
        const getFieldsAttributes =
          await this.fieldsService.getEditableFieldsAttributes();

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
            try {
              // Step 1: Find existing field value record in database
              // This checks if the user already has a value for this field
              const existingFieldValue =
                await this.fieldsValueRepository.findOne({
                  where: {
                    itemId: userDto.userId, // User ID
                    fieldId: data.fieldId, // Field ID
                  },
                });

              if (existingFieldValue) {
                // Step 2: Update existing field value with audit metadata from token when present
                const result = await this.fieldsService.updateFieldValues(
                  existingFieldValue.fieldValuesId, // ID of the existing field value record
                  {
                    fieldValuesId: existingFieldValue.fieldValuesId,
                    value: data.value, // New value from request
                    status: 'active' as any,
                    ...(loggedInUserId && { updatedBy: loggedInUserId }),
                  }
                );

                // Step 3: Check if update was successful
                if (result && !(result as any).errorMessage) {
                  // Add to success response data
                  if (!updatedData['customFields'])
                    updatedData['customFields'] = [];
                  updatedData['customFields'].push({
                    fieldId: data.fieldId,
                    value: data.value,
                    success: true,
                  });
                } else {
                  // Add to failure list if update failed
                  editFailures.push(
                    `${data.fieldId}: Failed to update field value`
                  );
                }
              } else {
                // Step 4: Create new field value if it doesn't exist
                // This happens when user is setting a field value for the first time
                const result = await this.fieldsService.createFieldValues(
                  null, // No existing ID for new records
                  {
                    fieldId: data.fieldId, // Field ID from request
                    value: data.value, // Value from request
                    itemId: userDto.userId, // User ID
                    createdBy: loggedInUserId ?? undefined, // Who is creating (from token when present)
                    updatedBy: loggedInUserId ?? undefined, // Who is updating (from token when present)
                    createdAt: new Date(), // Current timestamp
                    updatedAt: new Date(), // Current timestamp
                  },
                  response // Response object required by the method
                );

                // Step 5: Check if creation was successful
                if (result && !(result as any).errorMessage) {
                  // Add to success response data
                  if (!updatedData['customFields'])
                    updatedData['customFields'] = [];
                  updatedData['customFields'].push({
                    fieldId: data.fieldId,
                    value: data.value,
                    success: true,
                  });
                } else {
                  // Add to failure list if creation failed
                  editFailures.push(
                    `${data.fieldId}: Failed to create field value`
                  );
                }
              }
            } catch (error) {
              // Step 6: Handle any errors during field value processing
              // Log the error for debugging
              LoggerUtil.error(
                `Failed to update field value for fieldId: ${data.fieldId}`,
                `Error: ${error.message}`,
                apiId
              );
              // Add error to failure list
              editFailures.push(`${data.fieldId}: ${error.message}`);
            }
          } else {
            // Step 7: Handle non-editable fields
            // Add field ID to list of fields that cannot be edited
            unEditableIdes.push(data.fieldId);
          }
        }
        if (unEditableIdes.length > 0) {
          editIssues['uneditableFields'] = unEditableIdes;
        }
        if (editFailures.length > 0) {
          editIssues['editFieldsFailure'] = editFailures;
        }
      }

      LoggerUtil.log(
        API_RESPONSES.USER_UPDATED_SUCCESSFULLY,
        apiId,
        userDto?.userId
      );

      // Get updated user for Elasticsearch sync (no second save; createdBy preserved, updatedBy already set in first save)
      const updatedUser = await this.usersRepository.findOne({
        where: { userId },
      });

      // Sync to Elasticsearch
      if (updatedUser) {
        await this.syncUserToElasticsearch(updatedUser);
      }

      return await APIResponse.success(
        response,
        apiId,
        { ...updatedData, editIssues },
        HttpStatus.OK,
        API_RESPONSES.USER_UPDATED_SUCCESSFULLY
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
        API_RESPONSES.SOMETHING_WRONG,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  async updateUsernameInKeycloak(
    updateField: UpdateField
  ): Promise<'exists' | false | true> {
    try {
      const keycloakResponse = await getKeycloakAdminToken();
      const token = keycloakResponse.data.access_token;

      //Check user is exist in keycloakDB or not
      const checkUserinKeyCloakandDb = await this.checkUserinKeyCloakandDb(
        updateField
      );
      if (checkUserinKeyCloakandDb) {
        return 'exists';
      }

      //Update user in keyCloakService
      const updateResult = await updateUserInKeyCloak(updateField, token);
      if (updateResult.success === false) {
        return false;
      }
      return true;
    } catch (error) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `KeyCloak Error: ${error.message}`
      );
      return false;
    }
  }

  async loginDeviceIdAction(
    userDeviceId: string,
    userId: string,
    existingDeviceId: string[]
  ): Promise<string[]> {
    const deviceIds = existingDeviceId || [];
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

  async onLogoutDeviceId(
    deviceIdforRemove: string,
    userId: string,
    existingDeviceId: string[]
  ) {
    let deviceIds = existingDeviceId || [];
    // Check if the device ID exists
    if (!deviceIds.includes(deviceIdforRemove)) {
      return deviceIds; // No action if device ID does not exist
    }
    // Remove the device ID
    deviceIds = deviceIds.filter((id) => id !== deviceIdforRemove);
    return deviceIds;
  }

  /**
   * Points a user's role for one tenant at `roleId`, creating the mapping only
   * if they have none there yet.
   *
   * Keyed on (userId, tenantId) and written with update-then-insert rather than
   * a plain save, because a user must hold exactly one role per tenant: an
   * unconditional insert would leave them with two mappings and make their
   * effective role whichever row a given query happened to read first. The
   * update is issued against the criteria rather than a fetched row's id, so
   * pre-existing duplicates collapse onto the requested role instead of being
   * added to.
   *
   * Callers that decide behaviour from a requested role - the bulk import
   * deriving observer handling from the roleId it was passed - must call this
   * first, so that the role actually persisted is the one the behaviour was
   * chosen from.
   */
  async updateUserRoleForTenant(
    userId: string,
    tenantId: string,
    roleId: string,
    actorId?: string
  ): Promise<void> {
    if (!userId || !tenantId || !roleId) {
      return;
    }
    await this.assertNotGroupRole(roleId);

    const updatedBy = actorId ?? userId;

    const updateResult = await this.userRoleMappingRepository.update(
      { userId, tenantId },
      { roleId, updatedBy }
    );

    if (!updateResult.affected) {
      await this.userRoleMappingRepository.save({
        userId,
        tenantId,
        roleId,
        createdBy: updatedBy,
        updatedBy,
      });
    }
  }

  /**
   * Task 20 (Swadhaar): trims employeeId / organisationName and upper-cases
   * organisationCode in place. Empty strings become null so "clear" works.
   * Only touches keys the caller actually sent.
   */
  private normaliseOrganisationFields(data: Record<string, any>): void {
    if (!data) return;
    const clean = (v: unknown) =>
      v === undefined || v === null ? v : String(v).trim() || null;
    if ('employeeId' in data) data.employeeId = clean(data.employeeId);
    if ('organisationName' in data) {
      data.organisationName = clean(data.organisationName);
    }
    if ('organisationCode' in data) {
      const code = clean(data.organisationCode);
      data.organisationCode = code ? String(code).toUpperCase() : code;
    }
  }

  /**
   * B10: the organisation for a code in a tenant. Users may only take an existing,
   * active organisation (Org Management); a typed-in code no longer creates one.
   * The name stored on the user always comes from this row.
   */
  private async resolveActiveOrganisation(
    tenantId: string | null,
    organisationCode: string
  ): Promise<{ name?: string; issue?: UserFieldIssue }> {
    const rows = await this.usersRepository.query(
      `SELECT "name", "isActive" FROM public."Organisations"
        WHERE "code" = $1 AND "tenantId" IS NOT DISTINCT FROM $2 LIMIT 1`,
      [organisationCode, tenantId]
    );
    if (rows.length === 0) {
      return {
        issue: invalidField(
          'organisationCode',
          API_RESPONSES.ORGANISATION_NOT_FOUND(organisationCode)
        ),
      };
    }
    if (rows[0].isActive === false) {
      return {
        issue: invalidField(
          'organisationCode',
          API_RESPONSES.ORGANISATION_INACTIVE(organisationCode)
        ),
      };
    }
    return { name: rows[0].name };
  }

  /**
   * Task 20: true when another user in any of the given tenants already has
   * this (organisationCode, employeeId). Case-insensitive on employeeId.
   * Checked in the service, not by a DB unique index, because Users link to
   * tenants many-to-many through UserTenantMapping.
   */
  private async employeeIdExists(
    tenantIds: string[],
    organisationCode: string,
    employeeId: string,
    excludeUserId?: string
  ): Promise<boolean> {
    const params: any[] = [organisationCode, employeeId];
    let tenantClause = '';
    const validTenantIds = (tenantIds ?? []).filter((t) => t && isUUID(t));
    if (validTenantIds.length > 0) {
      params.push(validTenantIds);
      tenantClause = `AND EXISTS (SELECT 1 FROM public."UserTenantMapping" UTM
        WHERE UTM."userId" = U."userId" AND UTM."tenantId" = ANY($${params.length}::uuid[]))`;
    }
    let excludeClause = '';
    if (excludeUserId) {
      params.push(excludeUserId);
      excludeClause = `AND U."userId" <> $${params.length}`;
    }
    const rows = await this.usersRepository.query(
      `SELECT 1 FROM public."Users" U
        WHERE U."organisationCode" = $1
          AND LOWER(U."employeeId") = LOWER($2)
          ${tenantClause} ${excludeClause}
        LIMIT 1`,
      params
    );
    return rows.length > 0;
  }

  /**
   * Task 20 / B10: validates and fills employeeId / organisationCode / organisationName
   * on a create or update payload (mutates `data`). `current` is the stored
   * user on update, so a partial update is checked against the merged values.
   * A new or changed code must be an existing, active organisation; the name always
   * comes from that row (a client-sent name is ignored). An unchanged code is not
   * re-checked, so a user whose organisation was deactivated can still be edited.
   * Returns null when valid, or the issue to send back.
   */
  private async applyOrganisationFields(
    data: Record<string, any>,
    tenantIds: string[],
    current?: Partial<User>
  ): Promise<UserFieldIssue | null> {
    const touched =
      data &&
      ('employeeId' in data ||
        'organisationCode' in data ||
        'organisationName' in data);
    if (!touched) return null;

    this.normaliseOrganisationFields(data);

    const code =
      'organisationCode' in data
        ? data.organisationCode
        : current?.organisationCode ?? null;
    const employeeId =
      'employeeId' in data ? data.employeeId : current?.employeeId ?? null;

    if (employeeId && !code) {
      return invalidField(
        'organisationCode',
        API_RESPONSES.ORGANISATION_CODE_REQUIRED
      );
    }

    if (code) {
      const codeChanged = code !== (current?.organisationCode ?? null);
      if (codeChanged) {
        const org = await this.resolveActiveOrganisation(
          tenantIds?.[0] ?? null,
          code
        );
        if (org.issue) return org.issue;
        data.organisationName = org.name;
      } else if ('organisationName' in data) {
        // Same code: keep the stored name, whatever the client sent.
        delete data.organisationName;
      }
    } else if ('organisationCode' in data) {
      // Code cleared: the name goes with it.
      data.organisationName = null;
    } else if ('organisationName' in data) {
      // A name without a code is not stored.
      delete data.organisationName;
    }

    if (
      code &&
      employeeId &&
      (await this.employeeIdExists(tenantIds, code, employeeId, current?.userId))
    ) {
      return {
        status: HttpStatus.CONFLICT,
        error: API_RESPONSES.EMPLOYEE_ID_EXISTS,
        field: 'employeeId',
        message: API_RESPONSES.EMPLOYEE_ID_EXISTS_MESSAGE(employeeId, code),
      };
    }
    return null;
  }

  /**
   * B10 / Task 26: checks the state, district and branch of a create or update and
   * returns the state's name (for Users.state).
   *
   * - Location custom fields are recognised by public."Fields".name (states, city, block,
   *   branch_other), so the client keeps sending the field ids it already uses.
   * - A top-level `state` / `district` / `branch` (bulk upload columns) may be a value, a
   *   name or (branch) a code; it is resolved and added as the matching custom field.
   * - A new or changed branch must exist, be active and belong to the user's district.
   *   An unchanged branch is not re-checked, so other edits of a user whose branch was
   *   deactivated still go through.
   * - The old free-text "Other" branch (branch_other) is refused when a new value is sent;
   *   clearing it, or re-sending the stored value, is allowed.
   */
  async applyLocationRules(
    dto: { customFields?: any[]; state?: any; district?: any; branch?: any },
    tenantId: string | null,
    currentUserId?: string
  ): Promise<{ issue?: UserFieldIssue; stateName?: string }> {
    const customFields: any[] = Array.isArray(dto?.customFields)
      ? dto.customFields
      : [];
    const sentIds = customFields
      .map((f) => f?.fieldId)
      .filter((id) => id && isUUID(id));
    const fieldRows: Array<{ fieldId: string; name: string }> = sentIds.length
      ? await this.usersRepository.query(
          `SELECT "fieldId", "name" FROM public."Fields" WHERE "fieldId" = ANY($1::uuid[])`,
          [sentIds]
        )
      : [];
    const nameById = new Map(fieldRows.map((r) => [r.fieldId, r.name]));
    const sent = (name: string) =>
      customFields.find((f) => nameById.get(f?.fieldId) === name);

    // Stored values, to tell a change from a re-send on update
    let stored = new Map<string, string>();
    if (currentUserId) {
      const rows: Array<{ name: string; value: string }> =
        await this.usersRepository.query(
          `SELECT F."name", FV."value" FROM public."FieldValues" FV
             JOIN public."Fields" F ON F."fieldId" = FV."fieldId"
            WHERE FV."itemId" = $1 AND F."name" = ANY($2)`,
          [currentUserId, Object.values(LOCATION_FIELD_NAMES)]
        );
      stored = new Map(rows.map((r) => [r.name, r.value]));
    }

    // "Other" branch: no new values
    const otherField = sent(LOCATION_FIELD_NAMES.BRANCH_OTHER);
    if (otherField) {
      const other = firstFieldValue(otherField.value);
      if (other && other !== (stored.get(LOCATION_FIELD_NAMES.BRANCH_OTHER) ?? null)) {
        return {
          issue: invalidField(
            'branchOther',
            API_RESPONSES.BRANCH_OTHER_NOT_ALLOWED
          ),
        };
      }
    }

    const findFieldId = async (name: string): Promise<string | null> => {
      const [row] = await this.usersRepository.query(
        `SELECT "fieldId" FROM public."Fields"
          WHERE "name" = $1 AND "context" IS NULL
          ORDER BY "createdAt" ASC LIMIT 1`,
        [name]
      );
      return row?.fieldId ?? null;
    };
    const addField = async (name: string, value: string) => {
      const fieldId = await findFieldId(name);
      if (!fieldId) {
        LoggerUtil.warn(
          `Custom field "${name}" not found; value ${value} not stored as a custom field`
        );
        return;
      }
      customFields.push({ fieldId, value: [value] });
      nameById.set(fieldId, name);
      dto.customFields = customFields;
    };

    // State
    let stateValue = firstFieldValue(sent(LOCATION_FIELD_NAMES.STATE)?.value);
    let stateName: string | undefined;
    const typedState = firstFieldValue(dto?.state);
    if (stateValue || typedState) {
      const [row] = await this.usersRepository.query(
        `SELECT "value", "name" FROM public."states"
          WHERE "tenantId" IS NOT DISTINCT FROM $1
            AND ("value" = $2 OR LOWER("name") = LOWER($2))
          ORDER BY ("value" = $2) DESC LIMIT 1`,
        [tenantId, stateValue ?? typedState]
      );
      if (!row) {
        return {
          issue: invalidField(
            'state',
            API_RESPONSES.STATE_NOT_FOUND(stateValue ?? typedState)
          ),
        };
      }
      stateName = row.name;
      if (!stateValue) {
        stateValue = row.value;
        await addField(LOCATION_FIELD_NAMES.STATE, row.value);
      }
    }

    // District
    let districtValue = firstFieldValue(
      sent(LOCATION_FIELD_NAMES.DISTRICT)?.value
    );
    const typedDistrict = firstFieldValue(dto?.district);
    if (!districtValue && typedDistrict) {
      const params: any[] = [tenantId, typedDistrict];
      let byState = '';
      if (stateValue) {
        params.push(stateValue);
        byState = ' AND "controllingfieldfk" = $3';
      }
      const [row] = await this.usersRepository.query(
        `SELECT "value" FROM public."city"
          WHERE "tenantId" IS NOT DISTINCT FROM $1${byState}
            AND ("value" = $2 OR LOWER("name") = LOWER($2))
          ORDER BY ("value" = $2) DESC LIMIT 1`,
        params
      );
      if (!row) {
        return {
          issue: invalidField(
            'district',
            API_RESPONSES.DISTRICT_NOT_FOUND(typedDistrict)
          ),
        };
      }
      districtValue = row.value;
      await addField(LOCATION_FIELD_NAMES.DISTRICT, row.value);
    }
    if (!districtValue) {
      districtValue = stored.get(LOCATION_FIELD_NAMES.DISTRICT) ?? null;
    }

    // Branch
    const branchValue = firstFieldValue(sent(LOCATION_FIELD_NAMES.BRANCH)?.value);
    const typedBranch = firstFieldValue(dto?.branch);
    const branchToCheck = branchValue ?? typedBranch;
    const branchChanged =
      branchToCheck &&
      (typedBranch ||
        branchValue !== (stored.get(LOCATION_FIELD_NAMES.BRANCH) ?? null));
    if (branchChanged) {
      if (!districtValue) {
        return {
          issue: invalidField('district', API_RESPONSES.BRANCH_DISTRICT_REQUIRED),
        };
      }
      // A typed branch may be its value, code or name (in the district)
      const rows: Array<{
        value: string;
        name: string;
        isActive: boolean;
        districtValue: string;
      }> = await this.usersRepository.query(
        `SELECT "value", "name", "isActive", "controllingfieldfk" AS "districtValue"
           FROM public."block"
          WHERE "tenantId" IS NOT DISTINCT FROM $1
            AND ("value" = $2
                 OR ($3::boolean AND (UPPER("code") = UPPER($2)
                     OR ("controllingfieldfk" = $4 AND LOWER("name") = LOWER($2)))))
          ORDER BY ("value" = $2) DESC, ("controllingfieldfk" = $4) DESC LIMIT 1`,
        [tenantId, branchToCheck, !branchValue, districtValue]
      );
      const branch = rows[0];
      if (!branch) {
        return {
          issue: invalidField(
            'branch',
            API_RESPONSES.BRANCH_VALUE_NOT_FOUND(branchToCheck)
          ),
        };
      }
      if (branch.districtValue !== districtValue) {
        return {
          issue: invalidField(
            'branch',
            API_RESPONSES.BRANCH_NOT_IN_DISTRICT(branch.name)
          ),
        };
      }
      if (branch.isActive === false) {
        return {
          issue: invalidField('branch', API_RESPONSES.BRANCH_INACTIVE(branch.name)),
        };
      }
      if (!branchValue) {
        await addField(LOCATION_FIELD_NAMES.BRANCH, branch.value);
      }
    }

    // The bulk columns are now custom fields; they are not User columns
    delete dto.district;
    delete dto.branch;
    return { stateName };
  }

  /**
   * Task 26 + B10: everything a new Swadhaar user is checked against before the
   * Keycloak account is created. Used by createUser and by bulk upload, so both
   * accept and refuse the same rows. Mutates `dto`: organisation name from the code,
   * resolved location custom fields, and `state` set to the state's name (Users.state).
   * `existingUserId` is the user a bulk row updates (so its own Employee ID is no clash).
   */
  async prepareUserCreate(
    dto: UserCreateDto,
    tenantIds: string[],
    existingUserId?: string
  ): Promise<UserFieldIssue | null> {
    const roleIds = (dto.tenantCohortRoleMapping ?? [])
      .map((m) => m?.roleId)
      .filter((id) => id && isUUID(id));
    const roles = roleIds.length
      ? await this.roleRepository.find({
          where: { roleId: In(roleIds) },
          select: ['roleId', 'roleType'],
        })
      : [];

    const stateFieldSent = await this.hasLocationField(
      dto.customFields,
      LOCATION_FIELD_NAMES.STATE
    );
    const missing = findMissingCreateField({
      firstName: dto.firstName,
      mobile: dto.mobile,
      hasState: stateFieldSent || hasText(dto.state),
      employeeId: dto.employeeId,
      organisationCode: dto.organisationCode,
      roleTypes: roles.map((r) => r.roleType),
    });
    if (missing) return missingField(missing);

    const tenantId = tenantIds?.[0] ?? null;
    const location = await this.applyLocationRules(dto as any, tenantId);
    if (location.issue) return location.issue;
    dto.state = location.stateName ?? null;

    const current = existingUserId
      ? await this.usersRepository.findOne({ where: { userId: existingUserId } })
      : undefined;
    return this.applyOrganisationFields(dto as any, tenantIds, current ?? undefined);
  }

  private async hasLocationField(
    customFields: any[] | undefined,
    name: string
  ): Promise<boolean> {
    const withValue = (customFields ?? []).filter(
      (f) => f?.fieldId && isUUID(f.fieldId) && firstFieldValue(f.value)
    );
    if (withValue.length === 0) return false;
    const rows = await this.usersRepository.query(
      `SELECT 1 FROM public."Fields" WHERE "fieldId" = ANY($1::uuid[]) AND "name" = $2 LIMIT 1`,
      [withValue.map((f) => f.fieldId), name]
    );
    return rows.length > 0;
  }

  /** Tenants a user belongs to (used when an update has no tenantid header). */
  private async getUserTenantIds(userId: string): Promise<string[]> {
    const rows = await this.userTenantMappingRepository.find({
      where: { userId },
      select: ['tenantId'],
    });
    return rows.map((r) => r.tenantId);
  }

  async updateBasicUserDetails(
    userId: string,
    userData: Partial<User>
  ): Promise<User | null> {
    try {
      // Fetch the user by ID
      const user = await this.usersRepository.findOne({ where: { userId } });

      if (!user) {
        return null;
      }

      // Handle auto_tags merging logic
      if (
        (userData as any).auto_tags &&
        Array.isArray((userData as any).auto_tags)
      ) {
        // Get existing auto_tags or initialize as empty array
        const existingAutoTags = (user as any).auto_tags || [];

        // Merge new tags with existing ones, removing duplicates
        const mergedTags = [
          ...new Set([...existingAutoTags, ...(userData as any).auto_tags]),
        ];

        // Update userData with merged tags
        (userData as any).auto_tags = mergedTags;
      }

      await Object.assign(user, userData);
      return this.usersRepository.save(user);
    } catch (error) {
      // Re-throw or handle the error as needed
      throw new Error('An error occurred while updating user details');
    }
  }

  /**
   * Aspire Leaders-specific: when a user's currentCountry changes, re-resolves
   * user_cohort_country_id for every one of their CohortMembers rows whose
   * cohort's application window is still open. Closed cohorts are frozen -
   * this query never touches them, regardless of profile edits - see
   * docs/regional-admin-cohort-country-report.md §11 for the full design.
   *
   * "Still open" reuses the same Application End Date convention already used
   * elsewhere in this codebase (createCohortMembers()/updateCohortMembers() in
   * cohortMembers-adapter.ts): a FieldValues row keyed by itemId=cohortId,
   * fieldId=APPLICATION_END_FIELD_ID, trusting only the typed calendarValue
   * column (§11.2 - confirmed safe against real data, avoids a fragile
   * text-to-date cast at the SQL level). No matching row (or the env var not
   * configured at all) means "always open", consistent with those other two
   * call sites.
   *
   * One set-based UPDATE, scoped to this one user's own CohortMembers rows -
   * not a bulk operation, so this has no N+1/scale concern regardless of how
   * many users update their profile in aggregate (§11.5). The LEFT JOIN to
   * countries (not an INNER JOIN) matters: if the new currentCountry doesn't
   * resolve to any known country, this correctly NULLs out
   * user_cohort_country_id rather than silently leaving a stale value in
   * place, mirroring resolveUserCohortCountryIds()'s insert-time behavior.
   *
   * Best-effort: logs and swallows failures rather than failing the profile
   * update itself. The nightly reconciliation job
   * (CohortMembersCronService.reconcileOpenCohortCountries()) is the actual
   * correctness guarantee for anything this misses (§11.7) - this is not the
   * only path to eventual correctness, so a failure here is not silent data
   * loss.
   */
  private async syncOpenCohortCountryOnProfileUpdate(
    userId: string
  ): Promise<void> {
    try {
      const applicationEndFieldId = process.env.APPLICATION_END_FIELD_ID ?? null;
      await this.usersRepository.query(
        `UPDATE "CohortMembers" cm
         SET user_cohort_country_id = c.id
         FROM "Users" u
         LEFT JOIN countries c
           ON LOWER(TRIM(c.name)) = LOWER(TRIM(u."currentCountry"))
         WHERE cm."userId" = u."userId"
           AND u."userId" = $1
           AND cm.user_cohort_country_id IS DISTINCT FROM c.id
           AND (
             SELECT fv."calendarValue" >= NOW()
             FROM "FieldValues" fv
             WHERE fv."itemId" = cm."cohortId"
               AND fv."fieldId" = $2
               AND fv."calendarValue" IS NOT NULL
             ORDER BY fv."createdAt" DESC
             LIMIT 1
           ) IS NOT FALSE`,
        [userId, applicationEndFieldId]
      );
    } catch (error) {
      LoggerUtil.error(
        API_RESPONSES.SERVER_ERROR,
        `[CohortCountrySync] Failed to sync user_cohort_country_id for userId=${userId}: ${
          error?.message ?? error
        }`,
        APIID.USER_UPDATE
      );
    }
  }

  // This method handles the SSO callback from Keycloak
  public async ssoCallback(
    code: string,
    academicYearId: string,
    response: Response
  ): Promise<any> {
    try {
      if (!code) {
        return response
          .status(400)
          .json({ message: 'Missing authorization code' });
      }

      const tokenUrl = `${process.env.KEYCLOAK}${process.env.KEYCLOAK_USER_TOKEN}`;
      const bodyParams = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: `${process.env.KEYCLOAK_CLIENT_ID}`, // match the curl value
        // redirect_uri: `${process.env.SSO_CALLBACK_URL}`, // match the curl
        redirect_uri:
          process.env.SSO_CALLBACK_URL ||
          'https://aspire-learner-dev.tekdinext.com/',
      });

      // Optional: include cookies if required (you'll need to capture these from the client)
      const headers: any = {
        'Content-Type': 'application/x-www-form-urlencoded',
        // 'Cookie': 'AWSALB=...; AWSALBCORS=...', // Optional if backend requires it
      };

      const tokenRes = await fetch(tokenUrl, {
        method: 'POST',
        headers,
        body: bodyParams,
      });

      if (!tokenRes.ok) {
        throw new Error(`Failed to fetch token: ${tokenRes.statusText}`);
      }

      const tokenData = await tokenRes.json();

      return {
        tokenData,
      };
    } catch (error) {
      LoggerUtil.error(
        'SSO Callback Error',
        `Error Message: ${error.message}, Stack: ${error.stack}`
      );
      throw error;
    }
  }

  // This method is a placeholder for creating an SSO user.
  async createSsoUser(
    request: any,
    userCreateSsoDto: UserCreateSsoDto,
    academicYearId: string,
    response: Response
  ) {
    const apiId = APIID.USER_CREATE;
    // Optional: set createdBy/updatedBy
    if (request.headers.authorization) {
      const decoded: any = jwt_decode(request.headers.authorization);
      userCreateSsoDto.createdBy = decoded?.sub;
      userCreateSsoDto.updatedBy = decoded?.sub;
    }
    try {
      // Validate email and userId in Keycloak
      const keycloakResponse = await getKeycloakAdminToken();
      const token = keycloakResponse.data.access_token;

      // Check if email exists in Keycloak
      const emailExistsInKeycloak = await checkIfEmailExistsInKeycloak(
        userCreateSsoDto.email,
        token
      );

      if (!emailExistsInKeycloak?.data?.length) {
        return APIResponse.error(
          response,
          apiId,
          `Email ${userCreateSsoDto.email} does not exist in Keycloak.`,
          API_RESPONSES.EMAIL_NOT_FOUND,
          HttpStatus.BAD_REQUEST
        );
      }

      // Check if userId exists in Keycloak
      const userIdExistsInKeycloak = await checkIfUsernameExistsInKeycloak(
        userCreateSsoDto.email,
        token
      );

      if (!userIdExistsInKeycloak?.data?.length) {
        return APIResponse.error(
          response,
          apiId,
          `User ID ${userCreateSsoDto.userId} does not exist in Keycloak.`,
          API_RESPONSES.INVALID_USERID,
          HttpStatus.BAD_REQUEST
        );
      }
    } catch (error) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Failed to get Keycloak admin token: ${error.message}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVICE_UNAVAILABLE,
        'Keycloak service is currently unavailable',
        HttpStatus.SERVICE_UNAVAILABLE
      );
    }
    // Call DB creation only
    const result = await this.createUserInDatabaseBySso(
      request,
      userCreateSsoDto,
      academicYearId,
      response
    );

    return APIResponse.success(
      response,
      apiId, // string message
      { userData: result },
      HttpStatus.CREATED,
      'USER_CREATE_SUCCESSFULLY'
      // This becomes the "id" field in the response
    );
  }

  async createUserInDatabaseBySso(
    request: any,
    userCreateSsoDto: UserCreateSsoDto,
    academicYearId: string,
    response: Response
  ) {
    try {
      //  Check if username already exists
      const existingUser = await this.usersRepository.findOne({
        where: { username: userCreateSsoDto.username },
      });

      if (existingUser) {
        return APIResponse.error(
          response,
          'USER_CREATE_SSO',
          API_RESPONSES.USER_EXISTS,
          API_RESPONSES.BAD_REQUEST,
          HttpStatus.BAD_REQUEST
        );
      }

      return await this.saveUserToDatabase(
        userCreateSsoDto,
        academicYearId,
        request
      );
    } catch (error) {
      LoggerUtil.error(
        'SSO user DB sync failed',
        `Error Message: ${error.message}, Stack: ${error.stack}`
      );
    }
  }

  async createUser(
    request: any,
    userCreateDto: UserCreateDto,
    academicYearId: string,
    response: Response
  ) {
    const apiId = APIID.USER_CREATE;
    // It is considered that if user is not present in keycloak it is not present in database as well

    try {
      if (request.headers.authorization) {
        const decoded: any = jwt_decode(request.headers.authorization);
        userCreateDto.createdBy = decoded?.sub;
        userCreateDto.updatedBy = decoded?.sub;
      }

      //First, check the age before any validation
      if (userCreateDto?.dob && !config.isUserOldEnough(userCreateDto.dob)) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          `User must be at least ${config.MINIMUM_AGE} years old.`,
          HttpStatus.BAD_REQUEST
        );
      }

      // Task 26 + B10: mandatory fields, organisation, state / district / branch. Checked
      // before the Keycloak user is created so a refusal never leaves an orphan IdP account.
      {
        const tenantIds = (userCreateDto.tenantCohortRoleMapping ?? [])
          .map((m) => m?.tenantId)
          .filter(Boolean);
        if (tenantIds.length === 0 && request?.headers?.tenantid) {
          tenantIds.push(request.headers.tenantid);
        }
        const issue = await this.prepareUserCreate(userCreateDto, tenantIds);
        if (issue) {
          return APIResponse.error(
            response,
            apiId,
            issue.error,
            issue.message,
            issue.status,
            issue.field
          );
        }
      }

      let customFieldError;
      if (userCreateDto.customFields && userCreateDto.customFields.length > 0) {
        customFieldError = await this.validateCustomField(
          userCreateDto,
          response,
          apiId
        );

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


      // check and validate all fields
      const validatedRoles: any = await this.validateRequestBody(
        userCreateDto,
        academicYearId
      );

      // check if roles are invalid and academic year is provided
      if (
        Array.isArray(validatedRoles) &&
        validatedRoles.some((item) => item?.code === undefined)
      ) {
        return APIResponse.error(
          response,
          apiId,
          'BAD_REQUEST',
          validatedRoles.join('; '),
          HttpStatus.BAD_REQUEST
        );
      }

      userCreateDto.username = userCreateDto.username.toLocaleLowerCase();
      const userSchema = new UserCreateDto(userCreateDto);

      const errKeycloak = '';
      let resKeycloak;

      const keycloakResponse = await getKeycloakAdminToken();
      const token = keycloakResponse.data.access_token;
      const checkUserinKeyCloakandDb = await this.checkUserinKeyCloakandDb(
        userCreateDto
      );
      // let checkUserinDb = await this.checkUserinKeyCloakandDb(userCreateDto.username);
      if (checkUserinKeyCloakandDb) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.USER_EXISTS,
          HttpStatus.BAD_REQUEST
        );
      }

      resKeycloak = await createUserInKeyCloak(userSchema, token);

      if (resKeycloak.statusCode !== 201) {
        if (resKeycloak.statusCode === 409) {
          LoggerUtil.log(API_RESPONSES.EMAIL_EXIST, apiId);

          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.EMAIL_EXIST,
            `${resKeycloak.message} ${resKeycloak.email}`,
            HttpStatus.CONFLICT
          );
        } else {
          LoggerUtil.log(API_RESPONSES.SERVER_ERROR, apiId);
          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.SERVER_ERROR,
            `${resKeycloak.message}`,
            HttpStatus.INTERNAL_SERVER_ERROR
          );
        }
      }

      LoggerUtil.log(API_RESPONSES.USER_CREATE_KEYCLOAK, apiId);

      userCreateDto.userId = resKeycloak.userId;

      // if cohort given then check for academic year

      const result = await this.createUserInDatabase(
        request,
        userCreateDto,
        academicYearId,
        response
      );

      LoggerUtil.log(API_RESPONSES.USER_CREATE_IN_DB, apiId);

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
          'USERS',
          roles
        );

        if (customFields) {
          const customFieldAttributes = customFields.reduce(
            (
              fieldDetail,
              { fieldId, fieldAttributes, fieldParams, name, label, type }
            ) =>
              fieldDetail[`${fieldId}`]
                ? fieldDetail
                : {
                    ...fieldDetail,
                    [`${fieldId}`]: {
                      fieldAttributes,
                      fieldParams,
                      name,
                      label,
                      type,
                    },
                  },
            {}
          );

          for (const fieldValues of userCreateDto.customFields) {
            const fieldData = {
              fieldId: fieldValues['fieldId'],
              value: fieldValues['value'],
            };

            const res = await this.fieldsService.updateCustomFields(
              userId,
              fieldData,
              customFieldAttributes[fieldData.fieldId]
            );

            if (res.correctValue) {
              if (!result['customFields']) result['customFields'] = [];
              // Add code, label, type, value, fieldId to each custom field object
              const fieldMeta = customFieldAttributes[fieldData.fieldId] ?? {};
              result['customFields'].push({
                fieldId: fieldData.fieldId,
                value: fieldData.value,
              });
            } else {
              createFailures.push(
                `${fieldData.fieldId}: ${res?.valueIssue} - ${res.fieldName}`
              );
            }
          }
        }
      }
      LoggerUtil.log(API_RESPONSES.USER_CREATE_SUCCESSFULLY, apiId);

      // Referral attribution (first-touch provided by client; do not block registration)
      let referLinkForElastic: string | null = null;
      try {
        const incomingSlug = (userCreateDto as any)?.referralSlug ?? null;
        const attr = await this.referralsService.createUserAttribution({
          userId: result.userId,
          incomingSlug,
        });
        referLinkForElastic =
          attr.referLink ??
          (attr.resolvedSlug ? buildReferLink(attr.resolvedSlug) : null);
      } catch (refError: any) {
        LoggerUtil.error('Referral attribution failed', refError);
      }

      // Add Elasticsearch sync with custom fields
      try {
        // Aspire Leaders: the ES index backs the student-facing list and search
        // screens, so only students are indexed. A non-student is skipped
        // silently - creating the user in Keycloak and the database has already
        // succeeded, and their absence from the index is the intended state,
        // not an error. The role lookup is short-circuited away entirely when
        // Elasticsearch is switched off.
        const indexInElasticsearch =
          isElasticsearchEnabled() &&
          (await this.getRoleCodes(result.userId)).has(STUDENT_ROLE_CODE);

        if (indexInElasticsearch) {
          // Get custom fields from the processed result (these may only have fieldId and value)
          const customFields = result['customFields'] ?? [];

          // Map custom fields for Elasticsearch: enrich with name and label
          const elasticCustomFields = [];
          for (const field of customFields) {
            let name = '';
            let label = '';
            // Fetch field definition for name/label
            const fieldDef = await this.fieldsService.getFieldByIdes(
              field.fieldId
            );
            if (fieldDef && !('error' in fieldDef)) {
              name = fieldDef.name ?? '';
              label = fieldDef.label ?? '';
            }
            elasticCustomFields.push({
              fieldId: field.fieldId,
              name,
              label,
              value: field.value,
            });
          }
          // Map user data to match IUser interface
          const userForElastic: IUser = {
            userId: result.userId,
            profile: {
              userId: result.userId,
              username: result.username,
              firstName: result.firstName,
              lastName: result.lastName,
              middleName: result.middleName || '',
              email: result.email || '',
              mobile: result.mobile ? result.mobile.toString() : '',
              mobile_country_code: result.mobile_country_code || '',
              referLink: referLinkForElastic ?? undefined,
              gender: result.gender,
              dob:
                result.dob instanceof Date
                  ? result.dob.toISOString()
                  : result.dob ?? '',
              country: result.country || '',
              permanentCountry: result.permanentCountry || '',
              currentCountry: result.currentCountry || '',
              status: result.status,
              customFields: elasticCustomFields,
            } as any,
            applications: [],
            courses: [],
            createdAt: result.createdAt
              ? result.createdAt.toISOString()
              : new Date().toISOString(),
            updatedAt: result.updatedAt
              ? result.updatedAt.toISOString()
              : new Date().toISOString(),
          };

          // Use createUser to ensure new document creation

          await this.userElasticsearchService.createUser(userForElastic);
          LoggerUtil.log('User synced to Elasticsearch successfully', apiId);
        }
      } catch (elasticError) {
        // Log Elasticsearch error but don't fail the request
        LoggerUtil.error(
          'Elasticsearch sync failed but user was created in Keycloak and database',
          elasticError
        );
      }

      // Task 30: welcome email once the user is saved. Not awaited and never
      // fails the request; a user without email is skipped.
      this.sendWelcomeEmailInBackground(result.userId);

      APIResponse.success(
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
        apiId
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

  //Common method to save the user in database
  private async saveUserToDatabase(
    userDto: UserCreateDto | UserCreateSsoDto,
    academicYearId: string,
    request: any
  ): Promise<User> {
    const user = new User();

    user.userId = userDto?.userId;
    user.username = userDto?.username;
    user.firstName = userDto?.firstName;
    user.middleName = userDto?.middleName;
    user.lastName = userDto?.lastName;
    user.gender = userDto?.gender;
    user.status = userDto?.status as User['status'];
    user.email = userDto?.email?.toLowerCase();
    user.mobile = Number(userDto?.mobile) || null;
    user.mobile_country_code = userDto?.mobile_country_code;
    user.createdBy = userDto?.createdBy ?? null;
    user.updatedBy = userDto?.updatedBy ?? null;
    user.country = userDto?.country ?? null;
    user.permanentCountry = userDto?.permanentCountry ?? null;
    user.currentCountry = userDto?.currentCountry ?? null;
    // Task 26: the state's name, resolved in prepareUserCreate (the state custom field keeps its value)
    user.state = (userDto as UserCreateDto)?.state ?? null;
    // Task 20 (already normalised and checked in createUser)
    user.employeeId = (userDto as UserCreateDto)?.employeeId ?? null;
    user.organisationCode = (userDto as UserCreateDto)?.organisationCode ?? null;
    user.organisationName = (userDto as UserCreateDto)?.organisationName ?? null;

    // Handle SSO-specific fields
    if ('provider' in userDto) {
      user.provider = userDto.provider;
    }

    if (userDto?.dob) {
      user.dob = new Date(userDto.dob);
    }

    // Observers carry their auto tags from the moment they exist - stamped
    // before the insert rather than updated afterwards, so there is no window
    // where an observer row is missing them. Merged into whatever the caller
    // supplied instead of overwriting, and de-duplicated, so re-sending a tag
    // the caller already set is harmless.
    if (await this.isObserverCreate(userDto)) {
      user.auto_tags = Array.from(
        new Set([...(user.auto_tags ?? []), ...OBSERVER_AUTO_TAGS])
      );
    }

    const result = await this.usersRepository.save(user);

    if (result && userDto.tenantCohortRoleMapping) {
      for (const mapData of userDto.tenantCohortRoleMapping) {
        if (mapData.cohortIds) {
          // Membership status depends on who is being created - see
          // getCohortMemberStatusForRole().
          const memberStatus = await this.getCohortMemberStatusForRole(
            mapData.roleId
          );

          for (const cohortId of mapData.cohortIds) {
            const query = `
            SELECT * FROM public."CohortAcademicYear"
            WHERE "cohortId" = '${cohortId}' AND "academicYearId" = '${academicYearId}'`;

            const getCohortAcademicYearId = await this.usersRepository.query(
              query
            );

            const cohortData: Record<string, unknown> = {
              userId: result?.userId,
              cohortId,
              cohortAcademicYearId:
                getCohortAcademicYearId[0]?.cohortAcademicYearId ?? null,
            };

            if (memberStatus) {
              cohortData.status = memberStatus;
              cohortData.statusReason = `Added as ${OBSERVER_ROLE_CODE}`;
            }

            await this.addCohortMember(cohortData);

            // Reaching `shortlisted` is what entitles a member to their
            // cohort's courses, wherever the row is written from - the
            // cohort-member adapter enrolls on its own three paths, and this
            // is the fourth. Deliberately not awaited: LMS being slow or down
            // must not fail or delay user creation, exactly as at the
            // equivalent call in updateCohortMembers().
            if (memberStatus === MemberStatus.SHORTLISTED) {
              this.lmsEnrollmentService
                .enrollShortlistedUserToLMSCourses(result.userId, cohortId)
                .catch((error) => {
                  LoggerUtil.error(
                    `Failed to enroll user ${result.userId} to LMS courses for cohort ${cohortId}`,
                    `Error: ${error.message}`
                  );
                });
            }
          }
        }

        const tenantRoleMappingData = {
          userId: result?.userId,
          tenantRoleMapping: mapData,
        };

        await this.assignUserToTenant(tenantRoleMappingData, request);
      }
    }

    return result;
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
        return errors.join('; ');
      },
    };
  }

  

  



  async validateRequestBody(userCreateDto, academicYearId) {
    const errorCollector = this.createErrorCollector();
    let roleData: any[] = [];
    const duplicateTenet = [];

    const error = [];
    for (const [key, value] of Object.entries(userCreateDto)) {
      if (key === 'email') {
        const checkValidEmail = CustomFieldsValidation.validate(
          'email',
          userCreateDto.email
        );
        if (!checkValidEmail) {
          errorCollector.addError(`Invalid email address`);
        }
      }

      if (key === 'mobile') {
        const checkValidMobile = CustomFieldsValidation.validate(
          'mobile',
          userCreateDto.mobile
        );
        if (!checkValidMobile) {
          errorCollector.addError(`Mobile number must be 7 to 12 digits long`);
        }
      }

      if (key === 'dob') {
        const checkValidDob = CustomFieldsValidation.validate(
          'date',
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
            'Academic Year ID is required when a Cohort ID is provided.'
          );
        }

        // check academic year exists for tenant
        const checkAcadmicYear =
          await this.postgresAcademicYearService.getActiveAcademicYear(
            academicYearId,
            tenantId
          );

        if (!checkAcadmicYear && cohortIds) {
          errorCollector.addError(API_RESPONSES.ACADEMIC_YEAR_NOT_FOUND);
        }

        if (duplicateTenet.includes(tenantId)) {
          errorCollector.addError(API_RESPONSES.DUPLICAT_TENANTID);
        }

        if ((tenantId && !roleId) || (!tenantId && roleId)) {
          errorCollector.addError(API_RESPONSES.INVALID_PARAMETERS);
        }

        const [tenantExists, notExistCohort, roleExists] = await Promise.all([
          tenantId
            ? this.tenantsRepository.find({ where: { tenantId } })
            : Promise.resolve([]),
          tenantId && cohortIds
            ? this.checkCohortExistsInAcademicYear(academicYearId, cohortIds)
            : Promise.resolve([]),
          roleId
            ? this.roleRepository.find({ where: { roleId, tenantId } })
            : Promise.resolve([]),
        ]);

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
            `Role Id '${roleId}' does not exist for this tenant '${tenantId}'.`
          );
        } else if (roleExists?.some((r) => r.roleType === COHORT_ROLE_TYPE)) {
          // Task 8: a group role (Learner / Reviewer) is set on a group membership, not on the user
          errorCollector.addError(
            `Role Id '${roleId}' is a group role and cannot be a user's own role.`
          );
        } else if (roleExists) {
          roleData = [...roleData, ...roleExists];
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

  async checkUser(body) {
    const checkUserinKeyCloakandDb = await this.checkUserinKeyCloakandDb(body);
    if (checkUserinKeyCloakandDb) {
      return new SuccessResponse({
        statusCode: 200,
        message: API_RESPONSES.USER_EXISTS_SEND_MAIL,
        data: { data: true },
      });
    }
    return new SuccessResponse({
      statusCode: HttpStatus.BAD_REQUEST,
      message: API_RESPONSES.INVALID_USERNAME_EMAIL,
      data: { data: false },
    });
  }

  // Can be Implemeneted after we know what are the unique entties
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
    } else if (userDto?.email) {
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
    request: any,
    userCreateDto: UserCreateDto,
    academicYearId: string,
    response: Response
  ) {
    return await this.saveUserToDatabase(
      userCreateDto,
      academicYearId,
      request
    );
  }

  async assignUserToTenant(tenantsData, request) {
    try {
      const tenantId = tenantsData?.tenantRoleMapping?.tenantId;
      const userId = tenantsData?.userId;
      const roleId = tenantsData?.tenantRoleMapping?.roleId;

      if (roleId) {
        await this.assertNotGroupRole(roleId);
        const data = await this.userRoleMappingRepository.save({
          userId: userId,
          tenantId: tenantId,
          roleId: roleId,
          createdBy: request['user']?.userId || userId,
          updatedBy: request['user']?.userId || userId,
        });
      }

      const data = await this.userTenantMappingRepository.save({
        userId: userId,
        tenantId: tenantId,
        createdBy: request['user']?.userId || userId,
        updatedBy: request['user']?.userId || userId,
      });

      LoggerUtil.log(API_RESPONSES.USER_TENANT);
    } catch (error) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}: ${request.url}`,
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

  /**
   * Cohort membership status for a user being created with the given role.
   *
   * Applicants earn their way through the funnel (applied -> submitted ->
   * shortlisted), so their membership is left at the entity default and this
   * returns null. Observers are not applicants: they are placed directly into
   * the cohorts they observe, so they enter at `shortlisted` and never pass
   * through the earlier states. Returning null rather than the default value
   * keeps this a purely additive check - every existing role behaves exactly
   * as it did before.
   *
   * The role is matched on its code, not a hardcoded roleId, so this survives
   * the role being recreated or differing per tenant. Configurable via
   * OBSERVER_ROLE_CODE.
   */
  async getCohortMemberStatusForRole(
    roleId?: string
  ): Promise<MemberStatus | null> {
    return (await this.isObserverRole(roleId))
      ? MemberStatus.SHORTLISTED
      : null;
  }

  /**
   * Whether this create request is creating an observer, i.e. any of its
   * tenant/role mappings names the observer role.
   */
  private async isObserverCreate(userDto: {
    tenantCohortRoleMapping?: { roleId?: string }[];
  }): Promise<boolean> {
    for (const mapping of userDto?.tenantCohortRoleMapping ?? []) {
      if (await this.isObserverRole(mapping?.roleId)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Whether the given role is the observer role. The single place that answers
   * this question - the bulk import asks it too, to decide whether to generate
   * an application form submission.
   */
  /**
   * Task 8: a group role (Learner / Reviewer, roleType cohort) lives on "CohortMembers" and must
   * never be stored as a user's own role in "UserRolesMapping".
   */
  private async assertNotGroupRole(roleId: string): Promise<void> {
    const role = await this.roleRepository.findOne({
      where: { roleId },
      select: ["roleId", "roleType"],
    });
    if (role?.roleType === COHORT_ROLE_TYPE) {
      throw new BadRequestException(
        `Role Id '${roleId}' is a group role and cannot be a user's own role.`
      );
    }
  }

  async isObserverRole(roleId?: string): Promise<boolean> {
    if (!roleId) {
      return false;
    }

    const role = await this.roleRepository.findOne({
      where: { roleId },
      select: ['code'],
    });

    return role?.code?.toLowerCase() === OBSERVER_ROLE_CODE;
  }

  async addCohortMember(cohortData) {
    const result = await this.cohortMemberRepository.save(cohortData);
    LoggerUtil.log(API_RESPONSES.USER_COHORT);
    return result;
  }

  public async resetUserPassword(
    request: any,
    extraField: string,
    newPassword: string,
    response: Response
  ) {
    const apiId = APIID.USER_RESET_PASSWORD;
    try {
      const user = request.user;

      const userData: any = await this.findUserDetails(null, user.username);
      console.log('InResetPassuserData===========>', userData);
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

      // const data = JSON.stringify({
      //   temporary: "false",
      //   type: "password",
      //   value: newPassword,
      // });

      const keycloakResponse = await getKeycloakAdminToken();
      const resToken = keycloakResponse.data.access_token;
      let apiResponse;

      try {
        apiResponse = await this.resetKeycloakPassword(
          request,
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
      console.log('InResetPassApiResponse===========>', apiResponse);
      if (apiResponse.statusCode === 204) {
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

  public async resetKeycloakPassword(
    request: any,
    userData: any,
    token: string,
    newPassword: string,
    userId: string
  ) {
    const data = JSON.stringify({
      temporary: 'false',
      type: 'password',
      value: newPassword,
    });

    if (!token) {
      const response = await getKeycloakAdminToken();
      token = response.data.access_token;
    }

    const config = {
      method: 'put',
      url:
        process.env.KEYCLOAK +
        process.env.KEYCLOAK_ADMIN +
        '/' +
        userId +
        '/reset-password',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token,
      },
      data: data,
      timeout: 30000, // 30 second timeout to prevent hanging
    };

    // Retry logic for transient Keycloak errors - COMMENTED OUT TEMPORARILY
    // const maxRetries = 3;
    // let apiResponse;

    // for (let attempt = 1; attempt <= maxRetries; attempt++) {
    //   try {
    //     apiResponse = await this.axios(config);
    //     // Success, break out of retry loop
    //     break;
    //   } catch (e) {
    //     const statusCode = e?.response?.status;
    //     const isRetryable =
    //       statusCode === 503 || // Service Unavailable
    //       statusCode === 504 || // Gateway Timeout
    //       statusCode === 429 || // Too Many Requests
    //       statusCode === 500 || // Internal Server Error
    //       e.code === 'ECONNRESET' || // Connection reset
    //       e.code === 'ETIMEDOUT' || // Timeout
    //       e.code === 'ECONNREFUSED'; // Connection refused

    //     if (!isRetryable || attempt === maxRetries) {
    //       // Non-retryable error or max retries reached
    //       LoggerUtil.error(
    //         `${API_RESPONSES.SERVER_ERROR}: ${request.url}`,
    //         `Error resetting Keycloak password (attempt ${attempt}/${maxRetries}): ${e.message}`
    //       );
    //       return new ErrorResponse({
    //         errorCode: `${statusCode || 500}`,
    //         errorMessage:
    //           e?.response?.data?.error ||
    //           e.message ||
    //           'Failed to reset password in Keycloak',
    //       });
    //     }

    //     // Retry with exponential backoff
    //     const backoffDelay = 1000 * Math.pow(2, attempt - 1); // 1s, 2s, 4s
    //     LoggerUtil.log(
    //       `Keycloak password reset failed (attempt ${attempt}/${maxRetries}), retrying in ${backoffDelay}ms...`
    //     );
    //     await new Promise((resolve) => setTimeout(resolve, backoffDelay));
    //   }
    // }

    // if (!apiResponse) {
    //   LoggerUtil.error(
    //     `${API_RESPONSES.SERVER_ERROR}: ${request.url}`,
    //     `Failed to reset Keycloak password after ${maxRetries} attempts`
    //   );
    //   return new ErrorResponse({
    //     errorCode: '500',
    //     errorMessage:
    //       'Failed to reset password in Keycloak after multiple attempts',
    //   });
    // }

    // Try-catch with retry logic for 401 errors (token expiration)
    let apiResponse;
    let lastError;
    const maxRetries = 2; // Try original request + one retry with fresh token

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        apiResponse = await this.axios(config);
        // Success, break out of retry loop
        break;
      } catch (e) {
        lastError = e;
        const statusCode = e?.response?.status;

        // If we get a 401 (unauthorized), it might be due to an expired/invalid token
        // Clear the cache and retry with a fresh token (only on first attempt)
        if (statusCode === 401 && attempt === 1) {
          LoggerUtil.log(
            'Received 401 error, clearing cached token and retrying with fresh token'
          );
          clearCachedAdminToken();

          // Fetch a fresh token
          try {
            const keycloakResponse = await getKeycloakAdminToken();
            token = keycloakResponse.data.access_token;
            // Update the Authorization header with the new token
            config.headers.Authorization = 'Bearer ' + token;
            // Continue to retry with the fresh token
            continue;
          } catch (tokenError) {
            LoggerUtil.error(
              `${API_RESPONSES.SERVER_ERROR}: ${request.url}`,
              `Error fetching fresh Keycloak admin token: ${tokenError.message}`
            );
            // If we can't get a fresh token, return the original error
            break;
          }
        } else {
          // For non-401 errors or if retry also failed, break and return error
          break;
        }
      }
    }

    // If we still don't have a successful response, return the error
    if (!apiResponse) {
      const statusCode = lastError?.response?.status;
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}: ${request.url}`,
        `Error resetting Keycloak password: ${lastError.message}`
      );
      return new ErrorResponse({
        errorCode: `${statusCode || 500}`,
        errorMessage:
          lastError?.response?.data?.error ||
          lastError?.response?.data?.errorMessage ||
          lastError.message ||
          'Failed to reset password in Keycloak',
      });
    }

    if (apiResponse.status === 204) {
      // Send notification asynchronously (fire-and-forget) to not block response
      // Fetch tenant data asynchronously inside notification to avoid blocking password reset
      if (userData.email) {
        const userEmail = userData.email;
        const userName = userData?.name;
        const userId = userData.userId;
        const requestUrl = request.url;

        // Fetch tenant data and send notification asynchronously (non-blocking)
        // Using arrow function to preserve 'this' context
        (async () => {
          try {
            // Fetch tenant data only when needed for notification (async, non-blocking)
            const tenantData = await this.getFirstTenantName(userId);
            const programName = tenantData?.[0]?.tenantName
              ? tenantData[0].tenantName.charAt(0).toUpperCase() +
                tenantData[0].tenantName.slice(1)
              : '';

            const notificationPayload = {
              isQueue: false,
              context: 'USER',
              key: 'OnForgotPasswordReset',
              replacements: {
                '{username}': userName,
                '{programName}': programName,
              },
              email: {
                receipients: [userEmail],
              },
            };

            // Send notification asynchronously without blocking the response
            // Commenting unused
            /* const mailSend = await this.notificationRequest.sendNotification(
              notificationPayload
            );
            if (mailSend?.result?.email?.errors?.length > 0) {
              LoggerUtil.error(
                `${API_RESPONSES.SERVER_ERROR}: ${requestUrl}`,
                `Notification service returned errors: ${JSON.stringify(
                  mailSend.result.email.errors
                )}`
              );
            } else {
              LoggerUtil.log(
                `Password reset notification sent successfully to ${userEmail}`
              );
            }*/
          } catch (error) {
            // Log error but don't fail the password reset
            LoggerUtil.error(
              `${API_RESPONSES.SERVER_ERROR}: ${requestUrl}`,
              `Failed to send password reset notification: ${error.message}`
            );
          }
        })().catch((error) => {
          // Final catch handler to prevent unhandled promise rejections
          // This catches any errors that might escape the inner try-catch
          // (e.g., if LoggerUtil.error itself throws)
          LoggerUtil.error(
            `${API_RESPONSES.SERVER_ERROR}: ${requestUrl}`,
            `Unhandled error in password reset notification: ${
              error?.message || String(error)
            }`
          );
        }); // Arrow function preserves 'this' context automatically
      }

      return new SuccessResponse({
        statusCode: apiResponse.status,
        message: apiResponse.statusText,
        data: { msg: API_RESPONSES.PASSWORD_RESET },
      });
    } else {
      return new ErrorResponse({
        errorCode: '400',
        errorMessage: apiResponse.errors || 'Unexpected response from Keycloak',
      });
    }
  }

  public async validateCustomField(userCreateDto, response, apiId) {
    const fieldValues = userCreateDto ? userCreateDto.customFields : [];
    const encounteredKeys = [];
    const invalidateFields = [];
    const duplicateFieldKeys = [];
    let error = '';
    for (const fieldsData of fieldValues) {
      const fieldId = fieldsData['fieldId'];
      const getFieldDetails: any = await this.fieldsService.getFieldByIdes(
        fieldId
      );

      if (getFieldDetails == null) {
        return API_RESPONSES.FIELD_NOT_FOUND;
      }

      if (encounteredKeys.includes(fieldId)) {
        duplicateFieldKeys.push(`${fieldId} - ${getFieldDetails['name']}`);
      } else {
        encounteredKeys.push(fieldId);
      }

      if (
        (getFieldDetails.type == 'checkbox' ||
          getFieldDetails.type == 'drop_down' ||
          getFieldDetails.type == 'textarea' ||
          getFieldDetails.type == 'calendar' ||
          getFieldDetails.type == 'radio') &&
        getFieldDetails.sourceDetails.source == 'table'
      ) {
        const getOption = await this.fieldsService.findDynamicOptions(
          getFieldDetails.sourceDetails.table
        );

        const transformedFieldParams = {
          options: getOption.map((param) => ({
            value: param.value,
            label: param.label,
          })),
        };
        getFieldDetails['fieldParams'] = transformedFieldParams;

        // getFieldDetails['fieldParams'] = getOption
      } else {
        getFieldDetails['fieldParams'] = getFieldDetails?.fieldParams || {};
      }

      const checkValidation = this.fieldsService.validateFieldValue(
        getFieldDetails,
        fieldsData['value']
      );
      //checking validation for field value  of calendar
      if (typeof checkValidation !== 'object') {
        if (getFieldDetails.type === 'calendar') {
          const calendarField = new CalendarField(
            getFieldDetails,
            getFieldDetails.fieldParams
          );

          // Format the value based on showTime
          const originalValue = fieldsData['value'][0];
          const formattedValue = calendarField.formatValue(originalValue);

          // Replace the value to store in formatted form
          fieldsData['value'] = [formattedValue];
        }
      }

      if (typeof checkValidation === 'object' && 'error' in checkValidation) {
        invalidateFields.push(
          `${fieldId}: ${getFieldDetails['name']} - ${checkValidation?.error?.message}`
        );
      }
    }

    //Validation for duplicate fields
    if (duplicateFieldKeys.length > 0) {
      error = API_RESPONSES.DUPLICATE_FIELD(duplicateFieldKeys);
      return error;
    }

    //Validation for fields values
    if (invalidateFields.length > 0) {
      error = API_RESPONSES.INVALID_FIELD(invalidateFields);
      return error;
    }

    //Verifying whether these fields correspond to their respective roles.
    const roleIds =
      userCreateDto && userCreateDto.tenantCohortRoleMapping
        ? userCreateDto.tenantCohortRoleMapping.map(
            (userRole) => userRole.roleId
          )
        : [];

    let contextType;
    if (roleIds) {
      const getRoleName = await this.roleRepository.find({
        where: { roleId: In(roleIds) },
        select: ['title'],
      });
      contextType = getRoleName
        .map((role) => role?.title.toUpperCase())
        .join(', ');
    }

    const context = 'USERS';
    const getFieldIds = await this.fieldsService.getFieldIds(
      context,
      contextType
    );

    const validFieldIds = new Set(getFieldIds.map((field) => field.fieldId));

    const invalidFieldIds = userCreateDto.customFields
      .filter((fieldValue) => !validFieldIds.has(fieldValue.fieldId))
      .map((fieldValue) => fieldValue.fieldId);

    if (invalidFieldIds.length > 0) {
      return `The following fields are not valid for this user: ${invalidFieldIds.join(
        ', '
      )}.`;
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

      // Delete from User table
      const userResult = await this.usersRepository.delete(userId);

      // Delete from CohortMembers table
      const cohortMembersResult = await this.cohortMemberRepository.delete({
        userId: userId,
      });

      // Delete from UserTenantMapping table
      const userTenantMappingResult =
        await this.userTenantMappingRepository.delete({ userId: userId });

      // Delete from UserRoleMapping table
      const userRoleMappingResult = await this.userRoleMappingRepository.delete(
        { userId: userId }
      );

      // Delete from FieldValues table where ItemId matches userId
      const fieldValuesResult = await this.fieldsValueRepository.delete({
        itemId: userId,
      });

      const keycloakResponse = await getKeycloakAdminToken();
      const token = keycloakResponse.data.access_token;

      await this.axios.delete(`${KEYCLOAK}${KEYCLOAK_ADMIN}/${userId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      return await APIResponse.success(
        response,
        apiId,
        userResult,
        HttpStatus.OK,
        API_RESPONSES.USER_RELATEDENTITY_DELETE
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
        `Error : ${e?.response?.data.error}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }
  /**
   * GDPR-style anonymization: overwrites only email/username/firstName/lastName/dob/gender/mobile/
   * country/permanentCountry/currentCountry/status (+ reason/updatedBy/updatedAt) in Postgres —
   * `gender` is set to `null` (the column was relaxed to nullable specifically for this) — mirrors
   * email/username/firstName/lastName into Keycloak, disables the Keycloak account (`enabled: false`),
   * and invalidates its active sessions/refresh tokens, and mirrors the full field set into
   * Elasticsearch. Accepts multiple emails per call, processed with bounded concurrency so one
   * failure never blocks the rest.
   */
  public async anonymizeUsers(
    userAnonymizeDto: UserAnonymizeDto,
    request: any,
    response: Response
  ) {
    const apiId = APIID.USER_ANONYMIZE;
    try {
      const { emails, reason } = userAnonymizeDto;

      // De-duplicate (case-insensitive) before building the concurrency pool — a duplicate email
      // in the request would otherwise be processed twice concurrently against the same row.
      const uniqueEmails = Array.from(
        new Set(emails.map((email) => email.trim().toLowerCase()))
      );
      const duplicatesRemoved = emails.length - uniqueEmails.length;

      // Resolve acting admin id from JWT, same pattern used by updateUser(). This is also the
      // identity the authorization check below is made against, so it has to be resolved first.
      let loggedInUserId: string | null = null;
      if (request?.user?.userId) {
        loggedInUserId = request.user.userId;
      } else if (request?.headers?.authorization) {
        try {
          const token = request.headers.authorization
            .replace(/^Bearer\s+/i, "")
            .trim();
          const decoded: { sub?: string } = token ? jwt_decode(token) : null;
          loggedInUserId = decoded?.sub ?? null;
        } catch {
          loggedInUserId = null;
        }
      }

      if (!loggedInUserId) {
        return APIResponse.error(
          response,
          apiId,
          "Unauthorized",
          "Unable to identify the calling user from the access token.",
          HttpStatus.UNAUTHORIZED
        );
      }

      // Roles and privileges are tenant-scoped, so the tenant has to be known before we can
      // decide whether this caller is allowed to anonymize anyone.
      const tenantId = request?.headers?.tenantid;
      if (!tenantId) {
        return APIResponse.error(
          response,
          apiId,
          "Bad Request",
          "Please provide a tenantid header.",
          HttpStatus.BAD_REQUEST
        );
      }

      // Authorization: resolved server-side from the caller's own userId + tenantid, so the
      // client only ever sends its Keycloak bearer token. This is the same roles -> privileges
      // lookup that GET /user/v1/auth/rbac/token performs to build its payload, just read
      // directly instead of round-tripping through a second token the caller would have to
      // fetch and forward. Read live rather than from the privilege cache: anonymization is
      // irreversible and rare, so a stale-by-up-to-60s answer is not worth the saved query.
      const canAnonymize = await this.callerCanAnonymize(
        loggedInUserId,
        tenantId
      );
      if (!canAnonymize) {
        return APIResponse.error(
          response,
          apiId,
          "Forbidden",
          API_RESPONSES.USER_ANONYMIZE_FORBIDDEN,
          HttpStatus.FORBIDDEN
        );
      }

      // Fetch the Keycloak admin token once and reuse it for the whole batch (already cached/deduped
      // internally by getKeycloakAdminToken) instead of re-fetching per user.
      const keycloakTokenResponse = await getKeycloakAdminToken();
      const keycloakToken = keycloakTokenResponse.data.access_token;

      // Bounded concurrency: each user triggers 2 Keycloak admin calls plus Postgres/Elasticsearch
      // writes, so running the full batch (up to 100 emails) at once could exhaust the Keycloak
      // admin connection pool / trip its rate limiting. A failure on one email still can't block
      // the rest — each is captured individually, same as Promise.allSettled.
      const ANONYMIZE_CONCURRENCY = 5;
      const settled = await this.runWithConcurrency(
        uniqueEmails,
        ANONYMIZE_CONCURRENCY,
        (email) =>
          this.anonymizeSingleUser(email, reason, loggedInUserId, keycloakToken)
      );

      const results = settled.map((result, index) => {
        if (result.status === "fulfilled") {
          return result.value;
        }
        return {
          email: uniqueEmails[index],
          status: "FAILED",
          message: result.reason?.message || "Anonymization failed",
        };
      });

      return await APIResponse.success(
        response,
        apiId,
        duplicatesRemoved > 0 ? { results, duplicatesRemoved } : { results },
        HttpStatus.OK,
        API_RESPONSES.USER_ANONYMIZE_SUCCESSFULLY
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
        `Error : ${e?.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  /**
   * Runs `worker` over `items` with at most `limit` in flight at once. Results are returned in
   * the same shape as Promise.allSettled — a rejection on one item is captured, never thrown —
   * so callers get bounded concurrency without losing the "one failure can't block the rest" property.
   */
  private async runWithConcurrency<T, R>(
    items: T[],
    limit: number,
    worker: (item: T, index: number) => Promise<R>
  ): Promise<PromiseSettledResult<R>[]> {
    const results: PromiseSettledResult<R>[] = new Array(items.length);
    let nextIndex = 0;
    const poolSize = Math.max(1, Math.min(limit, items.length));

    const runners = Array.from({ length: poolSize }, async () => {
      while (nextIndex < items.length) {
        const current = nextIndex++;
        try {
          const value = await worker(items[current], current);
          results[current] = { status: "fulfilled", value };
        } catch (reason) {
          results[current] = { status: "rejected", reason };
        }
      }
    });

    await Promise.all(runners);
    return results;
  }

  /**
   * Whether `userId` may anonymize users within `tenantId`: true when any role they hold in that
   * tenant maps to the `users.delete` privilege.
   *
   * Purely privilege-driven — no role code is special-cased, 'admin' included. Access is whatever
   * RolePrivilegesMapping says it is, so granting or revoking the privilege in the database is the
   * only thing that changes who can call this, with no code change and no role allowlist to keep
   * in sync.
   *
   * Reuses PostgresRoleService rather than hand-rolling SQL so this stays in step with how
   * AuthRbacService.signInRbac() resolves the very same data for the rbac_token payload.
   */
  private async callerCanAnonymize(
    userId: string,
    tenantId: string
  ): Promise<boolean> {
    const userRoles = await this.postgresRoleService.findUserRoleData(
      userId,
      tenantId
    );
    if (!userRoles?.length) {
      return false;
    }

    const privileges = await this.postgresRoleService.findPrivilegeByRoleId(
      userRoles.map(({ roleid }) => roleid)
    );

    return privileges.some(({ code }) => code === ANONYMIZE_REQUIRED_PRIVILEGE);
  }

  private generateAnonymizedIdentity(userId: string): string {
    return `deleted_user_${userId}@anon.local`;
  }

  /**
   * Looks up every `Users` row matching `email` — email carries no DB-level unique constraint in
   * this service (only `username` does), so more than one account can share an email — and
   * anonymizes each matching row, aggregating their outcomes into a single result for this email.
   */
  private async anonymizeSingleUser(
    email: string,
    reason: string,
    loggedInUserId: string | null,
    keycloakToken: string
  ): Promise<{ email: string; status: string; message?: string }> {
    const normalizedEmail = email.trim().toLowerCase();
    const users = await this.usersRepository.find({
      where: { email: normalizedEmail },
    });
    if (users.length === 0) {
      return {
        email,
        status: "NOT_FOUND",
        message: API_RESPONSES.USER_NOT_FOUND_FOR_ANONYMIZE,
      };
    }

    const rowResults = await Promise.all(
      users.map((user) =>
        this.anonymizeUserRow(user, reason, loggedInUserId, keycloakToken)
      )
    );

    if (rowResults.some((r) => r.status === "FAILED")) {
      return {
        email,
        status: "FAILED",
        message: rowResults
          .map((r) => r.message)
          .filter(Boolean)
          .join("; "),
      };
    }
    if (rowResults.some((r) => r.status === "PARTIAL")) {
      return {
        email,
        status: "PARTIAL",
        message:
          rowResults.length > 1
            ? `${rowResults.length} accounts share this email; at least one had a partial failure — check logs by userId.`
            : rowResults[0].message,
      };
    }
    if (rowResults.every((r) => r.status === "SKIPPED")) {
      return {
        email,
        status: "SKIPPED",
        message: API_RESPONSES.USER_ALREADY_ANONYMIZED,
      };
    }

    return {
      email,
      status: "ANONYMIZED",
      ...(rowResults.length > 1
        ? {
            message: `${rowResults.length} accounts shared this email; all were anonymized.`,
          }
        : {}),
    };
  }

  /**
   * Anonymizes a single `Users` row: Keycloak profile update + session invalidation, then an
   * atomic Postgres update (Users row + its PII custom field values), then the Elasticsearch mirror.
   */
  private async anonymizeUserRow(
    user: User,
    reason: string,
    loggedInUserId: string | null,
    keycloakToken: string
  ): Promise<{ status: string; message?: string }> {
    // Idempotency guard: a user whose email already matches the anonymized pattern (e.g. this
    // email was re-submitted after a prior successful anonymization) needs no Keycloak/Postgres
    // work — but if an earlier run ended in PARTIAL (Elasticsearch failed after Keycloak/Postgres
    // had already committed), the row's email is already the anon value, so this is also the only
    // way to retry just the Elasticsearch step: still attempt it here, using the row's current
    // (already-anonymized) values, before returning.
    if (/^deleted_user_.+@anon\.local$/.test(user.email || "")) {
      if (isElasticsearchEnabled()) {
        try {
          const fieldsAndValues =
            await this.fieldsService.getFieldsAndFieldsValues(user.userId);
          await this.userElasticsearchService.updateUserProfile(user.userId, {
            email: user.email,
            username: user.username,
            firstName: user.firstName,
            lastName: user.lastName,
            dob: null,
            gender: user.gender,
            mobile: null,
            country: null,
            permanentCountry: null,
            currentCountry: null,
            status: user.status,
            customFields: this.mapAnonymizedCustomFieldsForEs(fieldsAndValues),
          });
        } catch (esError) {
          LoggerUtil.error(
            `${API_RESPONSES.SERVER_ERROR}`,
            `Elasticsearch resync failed for already-anonymized user ${user.userId}: ${esError.message}`,
            APIID.USER_ANONYMIZE
          );
          return {
            status: "PARTIAL",
            message:
              "Already anonymized; Elasticsearch resync attempted but failed again — retry later.",
          };
        }
      }
      return {
        status: "SKIPPED",
        message: API_RESPONSES.USER_ALREADY_ANONYMIZED,
      };
    }

    const anonymizedIdentity = this.generateAnonymizedIdentity(user.userId);

    // 1. Keycloak: email/username/firstName/lastName, and disable the account so it can no
    // longer authenticate anywhere (including directly against Keycloak, outside this service).
    const keycloakResult = await updateUserInKeyCloak(
      {
        userId: user.userId,
        email: anonymizedIdentity,
        username: anonymizedIdentity,
        firstName: "deleted",
        lastName: "user",
        enabled: false,
      },
      keycloakToken
    );
    if (keycloakResult.success === false) {
      return {
        status: "FAILED",
        message: `Keycloak update failed: ${keycloakResult.message}`,
      };
    }

    // 1b. Keycloak: invalidate any active sessions/refresh tokens for this user. Disabling the
    // account (step 1) blocks new logins, but doesn't retroactively revoke an already-issued
    // session/refresh token, so this is still needed to stop an already-logged-in session from
    // continuing to refresh its access token post-anonymization.
    const logoutResult = await logoutUserInKeyCloak(user.userId, keycloakToken);
    if (logoutResult.success === false) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Keycloak session invalidation failed for user ${user.userId}: ${logoutResult.message}`,
        APIID.USER_ANONYMIZE
      );
    }

    // 2 & 3. Postgres: overwrite the Users row and null its PII custom field values atomically.
    // If this fails after Keycloak already succeeded, best-effort revert the Keycloak profile so
    // the two systems don't silently diverge (identity anonymized in Keycloak, PII still in Postgres).
    let anonymizedCustomFields: any[];
    try {
      anonymizedCustomFields = await this.anonymizeUserPostgresData(
        user.userId,
        {
          email: anonymizedIdentity,
          username: anonymizedIdentity,
          firstName: "deleted",
          lastName: "user",
          dob: null,
          gender: null,
          mobile: null,
          country: null,
          permanentCountry: null,
          currentCountry: null,
          status: UserStatus.ARCHIVED,
          reason,
          updatedBy: loggedInUserId ?? undefined,
        },
        loggedInUserId
      );
    } catch (pgError) {
      // --- Option A revert starts here ---
      // Postgres failed (or threw) after Keycloak already committed the rename+disable above, so
      // the two systems are now out of sync: Keycloak shows the anonymized identity, but Postgres
      // still has the original PII (its own transaction rolled back automatically on throw, so
      // Users/FieldValues were never partially written — nothing to undo on the Postgres side).
      // To put Keycloak back the way it was, we don't need to have "stored" the original values
      // anywhere separately: `user` is the same object this function was called with, fetched
      // *before* any write happened — its fields (user.email/username/firstName/lastName) were
      // never reassigned, so they're still the pre-anonymization values sitting in memory here.
      // We just send them back to Keycloak as-is, plus enabled: true to undo the disable from step 1.
      const revert = await updateUserInKeyCloak(
        {
          userId: user.userId,
          email: user.email,
          username: user.username,
          firstName: user.firstName,
          lastName: user.lastName,
          enabled: true,
        },
        keycloakToken
      );
      // --- Option A revert ends here: if this call succeeds, Keycloak + Postgres are both back to
      // their pre-anonymization state (safe to retry). If it fails too, see the log/message below —
      // that's the one case this can't fully undo (Keycloak already changed, revert didn't take).
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Postgres anonymize failed for user ${user.userId}: ${
          pgError.message
        }. Keycloak revert ${
          revert.success
            ? "succeeded"
            : `FAILED: ${revert.message} — Keycloak identity is now out of sync with Postgres, manual reconciliation required`
        }.`,
        APIID.USER_ANONYMIZE
      );
      return {
        status: "FAILED",
        message: `Postgres update failed: ${pgError.message}${
          revert.success
            ? ""
            : " — Keycloak revert also failed; this account needs manual reconciliation."
        }`,
      };
    }

    // 4. Elasticsearch: mirror the same field set + the nulled custom fields.
    // This is a single API call (one Elasticsearch "update by script" request) — it either fully
    // applies or fully throws; there's no partial/some-fields-updated outcome from this one call.
    // `customFields` is not merged element-by-element into whatever ES already had — the painless
    // script (PROFILE_PATCH_SCRIPT in user-elasticsearch.service.ts) replaces the ENTIRE
    // profile.customFields array with exactly what we send here. Practically:
    //  - `anonymizedCustomFields` (built in anonymizeUserPostgresData/mapAnonymizedCustomFieldsForEs)
    //    only contains fields that actually have a FieldValues row for this user right now — if the
    //    user never filled in a given custom field, it was never in Postgres, so it's simply absent
    //    from this array too (nothing to "not find" or fail on — it's just not included).
    //  - PII-flagged fields (fieldParams.isPiData === true) are included with value: "" (blanked),
    //    not removed as array entries — the field still exists in the document with an empty value.
    //  - Any field ES previously had that isn't in this computed array (e.g. it was later removed
    //    from Postgres, or never existed there) will disappear from the ES document after this call,
    //    since the whole array is replaced to match current Postgres state, not merged with the old one.
    if (isElasticsearchEnabled()) {
      try {
        await this.userElasticsearchService.updateUserProfile(user.userId, {
          email: anonymizedIdentity,
          username: anonymizedIdentity,
          firstName: "deleted",
          lastName: "user",
          dob: null,
          gender: null,
          mobile: null,
          country: null,
          permanentCountry: null,
          currentCountry: null,
          status: UserStatus.ARCHIVED,
          customFields: anonymizedCustomFields,
        });
      } catch (esError) {
        LoggerUtil.error(
          `${API_RESPONSES.SERVER_ERROR}`,
          `Elasticsearch anonymize failed for user ${user.userId}: ${esError.message}`,
          APIID.USER_ANONYMIZE
        );
        return {
          status: "PARTIAL",
          message:
            "Anonymized in Keycloak and Postgres; Elasticsearch update failed and needs retry.",
        };
      }
    }

    if (logoutResult.success === false) {
      return {
        status: "ANONYMIZED",
        message:
          "Anonymized successfully, but invalidating the Keycloak session failed — an already-logged-in session may keep working until its access token naturally expires.",
      };
    }

    return { status: "ANONYMIZED" };
  }

  /**
   * Atomically updates the Users row and nulls its PII custom field values — a field is treated
   * as PII if its `Fields.fieldParams` has `isPiData: true` (admin-configured per field, not a
   * hardcoded name/pattern list) — every other custom field is left untouched. Returns the full
   * custom-field list (PII fields blanked) so the caller can mirror the same state into Elasticsearch.
   */
  private async anonymizeUserPostgresData(
    userId: string,
    fields: Partial<User>,
    loggedInUserId: string | null
  ): Promise<any[]> {
    const fieldsAndValues = await this.fieldsService.getFieldsAndFieldsValues(
      userId
    );

    const piiFieldValuesIds = fieldsAndValues
      .filter((f) => f.fieldParams?.isPiData === true)
      .map((f) => f.fieldValuesId)
      .filter(Boolean);

    await this.usersRepository.manager.transaction(async (manager) => {
      await manager.update(User, { userId }, fields as any);
      if (piiFieldValuesIds.length > 0) {
        await manager.update(
          FieldValues,
          { fieldValuesId: In(piiFieldValuesIds) },
          {
            value: "", // FieldValues.value is NOT NULL; blank string is the closest equivalent to null here.
            textValue: null,
            numberValue: null,
            calendarValue: null,
            dropdownValue: null,
            radioValue: null,
            checkboxValue: null,
            textareaValue: null,
            fileValue: null,
            updatedBy: loggedInUserId ?? undefined,
          }
        );
      }
    });

    return this.mapAnonymizedCustomFieldsForEs(fieldsAndValues);
  }

  /**
   * Maps raw FieldValues+Fields rows into the shape Elasticsearch's customFields expects,
   * blanking the ones flagged `fieldParams.isPiData === true`. Shared by
   * anonymizeUserPostgresData (fresh anonymization) and the idempotent-retry Elasticsearch
   * resync in anonymizeUserRow.
   */
  private mapAnonymizedCustomFieldsForEs(fieldsAndValues: any[]): any[] {
    return fieldsAndValues.map((f) => ({
      fieldId: f.fieldId,
      code: f.fieldname,
      label: f.label,
      type: f.type,
      value: f.fieldParams?.isPiData === true ? "" : f.value,
    }));
  }

  private formatMobileNumber(mobile: string): string {
    return `+91${mobile}`;
  }

  //Generate Has code as per username or mobile Number
  private generateOtpHash(
    mobileOrUsername: string,
    otp: string,
    reason: string
  ) {
    const ttl = this.otpExpiry * 60 * 1000; // Expiration in milliseconds
    const expires = Date.now() + ttl;
    const expiresInMinutes = ttl / (60 * 1000);
    const data = `${mobileOrUsername}.${otp}.${reason}.${expires}`;
    const hash = this.authUtils.calculateHash(data, this.smsKey); // Create hash
    return { hash, expires, expiresInMinutes };
  }

  // send SignUP OTP
  async sendOtp(body: OtpSendDTO, response: Response) {
    const apiId = APIID.SEND_OTP;
    try {
      const { mobile, whatsapp, reason } = body;
      // A WhatsApp number takes precedence; SMS is the fallback for it
      const number = whatsapp || mobile;
      if (!number || !/^\d{10}$/.test(number)) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.MOBILE_VALID,
          HttpStatus.BAD_REQUEST
        );
      }
      // Step 1: Generate the OTP and send it on WhatsApp (SMS fallback) or SMS
      const { notificationPayload, hash, expires, channel } = whatsapp
        ? await this.sendOtpOnWhatsAppWithSmsFallback(whatsapp, reason)
        : { ...(await this.sendOTPOnMobile(mobile, reason)), channel: 'sms' };
      // Step 2: Send success response
      const result = {
        data: {
          message: `OTP sent to ${number}`,
          hash: `${hash}.${expires}`,
          channel,
          sendStatus:
            notificationPayload.result?.whatsapp?.data?.[0] ||
            notificationPayload.result?.sms?.data?.[0],
          // sid: message.sid, // Twilio Message SID
        },
      };
      return await APIResponse.success(
        response,
        apiId,
        result,
        HttpStatus.OK,
        API_RESPONSES.OTP_SEND_SUCCESSFULLY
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
        `Error : ${e.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  async sendOTPOnMobile(mobile: string, reason: string) {
    try {
      // Step 1: Format mobile number and generate OTP
      const mobileWithCode = this.formatMobileNumber(mobile);
      const otp = this.authUtils.generateOtp(this.otpDigits).toString();
      const { hash, expires, expiresInMinutes } = this.generateOtpHash(
        mobileWithCode,
        otp,
        reason
      );
      const replacements = {
        '{OTP}': otp,
        '{otpExpiry}': expiresInMinutes,
      };
      // Step 2:send SMS notification
      const notificationPayload = await this.smsNotification(
        'OTP',
        'SEND_OTP',
        replacements,
        [mobile]
      );
      return { notificationPayload, hash, expires, expiresInMinutes };
    } catch (error) {
      throw new Error(`Failed to send OTP: ${error.message}`);
    }
  }
  //verify OTP based on reason [signup , forgot]
  async verifyOtp(body: OtpVerifyDTO, response: Response) {
    const apiId = APIID.VERIFY_OTP;
    try {
      const { mobile, whatsapp, otp, hash, reason, username } = body;
      if (!otp || !hash || !reason) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.OTP_VALIDED_REQUIRED_KEY,
          HttpStatus.BAD_REQUEST
        );
      }
      // Determine the value to use for verification based on the reason
      let identifier: string;
      if (reason === 'signup') {
        // WhatsApp and SMS OTPs are both hashed on the +91 number, so either field works
        const number = mobile || whatsapp;
        if (!number) {
          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.BAD_REQUEST,
            API_RESPONSES.MOBILE_REQUIRED,
            HttpStatus.BAD_REQUEST
          );
        }
        identifier = this.formatMobileNumber(number);
      } else if (reason === 'forgot') {
        if (!username) {
          return APIResponse.error(
            response,
            apiId,
            API_RESPONSES.BAD_REQUEST,
            API_RESPONSES.USERNAME_REQUIRED,
            HttpStatus.BAD_REQUEST
          );
        }
        identifier = username;
      } else {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.INVALID_REASON,
          HttpStatus.BAD_REQUEST
        );
      }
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

      if (Date.now() > parseInt(expires)) {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.OTP_EXPIRED,
          API_RESPONSES.OTP_EXPIRED,
          HttpStatus.BAD_REQUEST
        );
      }
      const data = `${identifier}.${otp}.${reason}.${expires}`;
      const calculatedHash = this.authUtils.calculateHash(data, this.smsKey); // Create hash

      if (calculatedHash === hashValue) {
        return await APIResponse.success(
          response,
          apiId,
          { success: true },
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
    } catch (e) {
      LoggerUtil.error(
        `${API_RESPONSES.SERVER_ERROR}`,
        `Error during OTP verification: ${e.message}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.SERVER_ERROR,
        `Error : ${e?.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
  }

  // send Mobile Notification
  // Send the signup OTP on WhatsApp; if WhatsApp is not configured or the send
  // fails, send a fresh OTP by SMS to the same number instead.
  async sendOtpOnWhatsAppWithSmsFallback(whatsapp: string, reason: string) {
    try {
      const result = await this.sendOtpOnWhatsApp(whatsapp, reason);
      return { ...result, channel: 'whatsapp' };
    } catch (error) {
      LoggerUtil.error(
        'WhatsApp OTP failed, falling back to SMS',
        error.message,
        APIID.SEND_OTP
      );
      const result = await this.sendOTPOnMobile(whatsapp, reason);
      return { ...result, channel: 'sms' };
    }
  }

  async sendOtpOnWhatsApp(whatsapp: string, reason: string) {
    try {
      // Same identifier as the SMS flow, so verify-otp works unchanged
      const mobileWithCode = this.formatMobileNumber(whatsapp);
      const otp = this.authUtils.generateOtp(this.otpDigits).toString();
      const { hash, expires, expiresInMinutes } = this.generateOtpHash(
        mobileWithCode,
        otp,
        reason
      );
      const notificationPayload = await this.whatsappNotification(
        mobileWithCode,
        otp
      );
      return { notificationPayload, hash, expires, expiresInMinutes };
    } catch (error) {
      throw new Error(`Failed to send OTP via WhatsApp: ${error.message}`);
    }
  }

  // Sends a Gupshup WhatsApp template via the notification service's send-raw endpoint
  async whatsappNotification(recipient: string, otp: string) {
    const templateId = this.configService.get<string>('WHATSAPP_TEMPLATE_ID');
    const apiKey = this.configService.get<string>('WHATSAPP_GUPSHUP_API_KEY');
    const gupshupSource = this.configService.get<string>(
      'WHATSAPP_GUPSHUP_SOURCE'
    );
    // Fail (and so fall back to SMS) rather than report a send that never happened
    if (!templateId || !apiKey || !gupshupSource) {
      throw new Error(API_RESPONSES.WHATSAPP_NOT_CONFIGURED);
    }
    try {
      const mailSend = await this.notificationRequest.sendRawNotification({
        whatsapp: {
          to: [recipient],
          templateId,
          templateParams: [otp],
          gupshupSource,
          gupshupApiKey: apiKey,
        },
      });
      const errors = mailSend?.result?.whatsapp?.errors;
      if (errors && errors.length > 0) {
        const combinedErrorMessage = errors
          .map((error: { error: string }) => error.error)
          .join(', ');
        throw new Error(`${API_RESPONSES.WHATSAPP_ERROR} :${combinedErrorMessage}`);
      }
      // A notification service without WhatsApp support returns no whatsapp block
      if (!mailSend?.result?.whatsapp?.data?.length) {
        throw new Error('Notification service did not send the WhatsApp message');
      }
      return mailSend;
    } catch (error) {
      LoggerUtil.error(API_RESPONSES.WHATSAPP_ERROR, error.message);
      throw new Error(
        `${API_RESPONSES.WHATSAPP_NOTIFICATION_ERROR}  ${error.message}`
      );
    }
  }

  async smsNotification(
    context: string,
    key: string,
    replacements: object,
    receipients: string[]
  ) {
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
      if (
        mailSend?.result?.sms?.errors &&
        mailSend.result.sms.errors.length > 0
      ) {
        const errorMessages = mailSend.result.sms.errors.map(
          (error: { error: string }) => error.error
        );
        const combinedErrorMessage = errorMessages.join(', '); // Combine all error messages into one string
        throw new Error(`${API_RESPONSES.SMS_ERROR} :${combinedErrorMessage}`);
      }
      return mailSend;
    } catch (error) {
      LoggerUtil.error(API_RESPONSES.SMS_ERROR, error.message);
      throw new Error(
        `${API_RESPONSES.SMS_NOTIFICATION_ERROR}:  ${error.message}`
      );
    }
  }

  //send OTP on mobile and email for forgot password reset
  async sendPasswordResetOTP(
    body: SendPasswordResetOTPDto,
    response: Response
  ): Promise<any> {
    const apiId = APIID.SEND_RESET_OTP;
    try {
      const username = body.username;
      const error = [];
      const success = [];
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
      const reason = 'forgot';
      const otp = this.authUtils.generateOtp(this.otpDigits).toString();
      const { hash, expires, expiresInMinutes } = this.generateOtpHash(
        username,
        otp,
        reason
      );
      if (userData.mobile) {
        const replacements = {
          '{OTP}': otp,
          '{otpExpiry}': expiresInMinutes,
        };
        try {
          await this.smsNotification('OTP', 'Reset_OTP', replacements, [
            userData.mobile,
          ]);
          success.push({ type: 'SMS', message: API_RESPONSES.MOBILE_SENT_OTP });
        } catch (e) {
          error.push({
            type: 'SMS',
            message: `${API_RESPONSES.MOBILE_OTP_SEND_FAILED} ${e.message}`,
          });
        }
      }
      if (userData.email) {
        const replacements = {
          '{OTP}': otp,
          '{otpExpiry}': expiresInMinutes,
          '{programName}': programName,
          '{username}': username,
        };
        try {
          await this.sendEmailNotification('OTP', 'Reset_OTP', replacements, [
            userData.email,
          ]);
          success.push({
            type: 'Email',
            message: API_RESPONSES.EMAIL_SENT_OTP,
          });
        } catch (e) {
          error.push({
            type: 'Email',
            message: `${API_RESPONSES.EMAIL_OTP_SEND_FAILED}: ${e.message}`,
          });
        }
      }
      // Error
      if (error.length === 2) {
        // if both SMS and Email notification fail to sent
        let errorMessage = '';
        if (error.some((e) => e.type === 'SMS')) {
          errorMessage += `SMS Error: ${error
            .filter((e) => e.type === 'SMS')
            .map((e) => e.message)
            .join(', ')}. `;
        }
        if (error.some((e) => e.type === 'Email')) {
          errorMessage += `Email Error: ${error
            .filter((e) => e.type === 'Email')
            .map((e) => e.message)
            .join(', ')}.`;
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
        Error: error,
      };
      return await APIResponse.success(
        response,
        apiId,
        result,
        HttpStatus.OK,
        API_RESPONSES.SEND_OTP
      );
    } catch (e) {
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
  async sendEmailNotification(
    context: string,
    key: string,
    replacements: object,
    emailReceipt
  ) {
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
      const mailSend = await this.notificationRequest.sendNotification(
        notificationPayload
      );
      if (
        mailSend?.result?.email?.errors &&
        mailSend.result.email.errors.length > 0
      ) {
        const errorMessages = mailSend.result.email.errors.map(
          (error: { error: string }) => error.error
        );
        const combinedErrorMessage = errorMessages.join(', '); // Combine all error messages into one string
        throw new Error(`error :${combinedErrorMessage}`);
      }
      return mailSend;
    } catch (e) {
      LoggerUtil.error(API_RESPONSES.EMAIL_ERROR, e.message);
      throw new Error(
        `${API_RESPONSES.EMAIL_NOTIFICATION_ERROR}:  ${e.message}`
      );
    }
  }

  /**
   * Task 30: sends the WELCOME_USER email (notification service, context USER) to a
   * user. Replacements: {name}, {organisation}, {employeeId}, {appLink}; the app link
   * is WELCOME_EMAIL_APP_URL. No password is sent: learners sign in with phone OTP.
   * Returns 'NO_EMAIL' when the user has no email (nothing sent); throws on failure.
   */
  async sendWelcomeEmail(user: Partial<User>): Promise<'SENT' | 'NO_EMAIL'> {
    const email = (user?.email ?? '').trim();
    if (!email) return 'NO_EMAIL';
    const appLink = (
      this.configService.get<string>('WELCOME_EMAIL_APP_URL') ?? ''
    ).trim();
    if (!appLink) {
      throw new Error(API_RESPONSES.WELCOME_EMAIL_APP_URL_MISSING);
    }
    // The notification service leaves a placeholder as is when its value is empty
    const orDash = (v: unknown) => (hasText(v) ? String(v).trim() : '-');
    const name = [user.firstName, user.middleName, user.lastName]
      .filter((part) => hasText(part))
      .join(' ');
    await this.sendEmailNotification(
      'USER',
      WELCOME_EMAIL_KEY,
      {
        '{name}': orDash(name || user.username),
        '{organisation}': orDash(user.organisationName ?? user.organisationCode),
        '{employeeId}': orDash(user.employeeId),
        '{appLink}': appLink,
      },
      [email]
    );
    return 'SENT';
  }

  /** Task 30: welcome email after create. Never throws; a failure is only logged. */
  private sendWelcomeEmailInBackground(userId: string): void {
    if (!userId) return;
    void (async () => {
      try {
        const user = await this.usersRepository.findOne({ where: { userId } });
        if (!user) return;
        const outcome = await this.sendWelcomeEmail(user);
        if (outcome === 'NO_EMAIL') {
          LoggerUtil.log(
            `Welcome email skipped for user ${userId}: no email`,
            APIID.USER_CREATE
          );
        }
      } catch (error) {
        LoggerUtil.error(
          `Welcome email failed for user ${userId}`,
          `Error: ${error?.message}`,
          APIID.USER_CREATE
        );
      }
    })();
  }

  /** Task 30: POST /user/v1/resend-welcome/:userId */
  async resendWelcomeEmail(userId: string, response: Response) {
    const apiId = APIID.USER_RESEND_WELCOME;
    const user = await this.usersRepository.findOne({ where: { userId } });
    if (!user) {
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.NOT_FOUND,
        API_RESPONSES.USER_NOT_FOUND,
        HttpStatus.NOT_FOUND
      );
    }
    try {
      const outcome = await this.sendWelcomeEmail(user);
      if (outcome === 'NO_EMAIL') {
        return APIResponse.error(
          response,
          apiId,
          API_RESPONSES.BAD_REQUEST,
          API_RESPONSES.WELCOME_EMAIL_NO_EMAIL,
          HttpStatus.BAD_REQUEST,
          'email'
        );
      }
    } catch (error) {
      LoggerUtil.error(
        `Welcome email failed for user ${userId}`,
        `Error: ${error?.message}`,
        apiId
      );
      return APIResponse.error(
        response,
        apiId,
        API_RESPONSES.WELCOME_EMAIL_FAILED,
        error?.message || API_RESPONSES.WELCOME_EMAIL_FAILED,
        HttpStatus.INTERNAL_SERVER_ERROR
      );
    }
    return APIResponse.success(
      response,
      apiId,
      { userId: user.userId, email: user.email },
      HttpStatus.OK,
      API_RESPONSES.WELCOME_EMAIL_SENT
    );
  }

  /**
   * Get custom fields for a user, filtered to exclude fields that are part of form schemas.
   * This ensures profile customFields only includes fields NOT used in any form submission.
   */
  private async getFilteredCustomFields(userId: string): Promise<any[]> {
    const customFields = await this.fieldsService.getUserCustomFieldDetails(
      userId
    );

    const formSubmissions = await this.fieldsValueRepository.manager
      .getRepository('FormSubmission')
      .find({ where: { itemId: userId }, select: ['formId'] });

    const allFormFieldIds = new Set<string>();
    for (const submission of formSubmissions) {
      try {
        const formRepo =
          this.fieldsValueRepository.manager.getRepository('Form');
        const form = await formRepo.findOne({
          where: { formid: submission.formId },
        });
        const fieldsObj = form?.fields ? (form.fields as any) : null;
        if (
          Array.isArray(fieldsObj?.result) &&
          fieldsObj.result[0]?.schema?.properties
        ) {
          const schema = fieldsObj.result[0].schema.properties;
          for (const pageSchema of Object.values(schema)) {
            const fieldProps = (pageSchema as any).properties || {};
            for (const fieldSchema of Object.values(fieldProps)) {
              const fieldId = (fieldSchema as any).fieldId;
              if (fieldId) allFormFieldIds.add(fieldId);
            }
          }
        }
      } catch (e) {
        // Silent catch is acceptable here for optional filtering
      }
    }

    return customFields.filter((f) => !allFormFieldIds.has(f.fieldId));
  }

  /**
   * Sync user profile to Elasticsearch.
   * This will upsert (update or create) the user document in Elasticsearch.
   * If the document is missing, it will fetch the user from the database and create it.
   */
  private async syncUserToElasticsearch(user: User) {
    try {
      const customFields = await this.getFilteredCustomFields(user.userId);

      let formattedDob: string | null = null;
      if (user.dob instanceof Date) {
        formattedDob = user.dob.toISOString();
      } else if (typeof user.dob === 'string') {
        formattedDob = user.dob;
      }
      // Prepare the profile data
      const profile = {
        userId: user.userId,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        middleName: user.middleName || '',
        email: user.email || '',
        mobile: user.mobile?.toString() || '',
        mobile_country_code: user.mobile_country_code || '',
        dob: formattedDob,
        country: user.country,
        permanentCountry: user.permanentCountry || '',
        currentCountry: user.currentCountry || '',
        gender: user.gender,
        status: user.status,
        auto_tags: user.auto_tags || [],
        customFields, // Now filtered to exclude form schema fields
      };

      // Upsert (update or create) the user profile in Elasticsearch.
      if (isElasticsearchEnabled()) {
        await this.userElasticsearchService.updateUserProfile(
          user.userId,
          profile,
          async (userId: string) => {
            // Fallback: fetch latest user and profile-only data from DB.
            // Applications will be added later by form-submission flows.
            const dbUser = await this.usersRepository.findOne({
              where: { userId },
            });
            if (!dbUser) return null;
            const customFields = await this.getFilteredCustomFields(userId);
            let formattedDob: string | null = null;
            if (dbUser.dob instanceof Date) {
              formattedDob = dbUser.dob.toISOString();
            } else if (typeof dbUser.dob === 'string') {
              formattedDob = dbUser.dob;
            }
            return {
              userId: dbUser.userId,
              profile: {
                userId: dbUser.userId,
                username: dbUser.username,
                firstName: dbUser.firstName,
                lastName: dbUser.lastName,
                middleName: dbUser.middleName || '',
                email: dbUser.email || '',
                mobile: dbUser.mobile?.toString() || '',
                mobile_country_code: dbUser.mobile_country_code || '',
                dob: formattedDob,
                gender: dbUser.gender,
                country: dbUser.country || '',
                permanentCountry: dbUser.permanentCountry || '',
                currentCountry: dbUser.currentCountry || '',
                status: dbUser.status,
                auto_tags: dbUser.auto_tags || [],
                customFields,
              },
              applications: [],
              courses: [],
              createdAt: dbUser.createdAt
                ? dbUser.createdAt.toISOString()
                : new Date().toISOString(),
              updatedAt: dbUser.updatedAt
                ? dbUser.updatedAt.toISOString()
                : new Date().toISOString(),
            };
          }
        );
      }
    } catch (error) {
      LoggerUtil.error('Failed to update user profile in Elasticsearch', error);
    }
  }

  /**
   * Builds WHERE clause for searchtext filtering across multiple columns
   * @param searchtext - The search text to filter by
   * @returns SQL WHERE clause string for searchtext filtering
   */
  private buildSearchTextWhereClause(searchtext: string): string {
    try {
      if (
        !searchtext ||
        typeof searchtext !== 'string' ||
        searchtext.trim().length < 2
      ) {
        return '';
      }

      // Split searchtext by spaces and process all words
      const searchTerms = searchtext
        .trim()
        .split(/\s+/)
        .filter((term) => term && term.length > 0);

      if (searchTerms.length === 0) {
        return '';
      }

      // Build ILIKE conditions for each search term with smart column prioritization
      const searchConditions = searchTerms
        .map((term) => {
          if (!term || typeof term !== 'string') {
            return '';
          }

          // Properly escape the term to prevent SQL injection
          const escapedTerm = term
            .replace(/'/g, "''") // Escape single quotes
            .replace(/%/g, '\\%') // Escape % for ILIKE
            .replace(/_/g, '\\_'); // Escape _ for ILIKE

          // Check if this looks like an email
          const isEmail = term.includes('@');

          if (isEmail) {
            // For email-like terms, prioritize email and username columns only
            return `(
            U."email" ILIKE '%${escapedTerm}%' OR
            U."username" ILIKE '%${escapedTerm}%'
          )`;
          } else {
            // For non-email terms, search across all columns.
            // Mobile and Employee ID are matched in part too, so typing the first digits of a
            // mobile number or part of an Employee ID finds the user (Swadhaar admin search).
            return `(
            U."username" ILIKE '%${escapedTerm}%' OR
            U."email" ILIKE '%${escapedTerm}%' OR
            U."firstName" ILIKE '%${escapedTerm}%' OR
            U."middleName" ILIKE '%${escapedTerm}%' OR
            U."lastName" ILIKE '%${escapedTerm}%' OR
            U."mobile" ILIKE '%${escapedTerm}%' OR
            U."employeeId" ILIKE '%${escapedTerm}%'
          )`;
          }
        })
        .filter((condition) => condition !== ''); // Filter out empty conditions

      if (searchConditions.length === 0) {
        return '';
      }

      // All terms must be found (AND logic between terms)
      return `AND (${searchConditions.join(' AND ')})`;
    } catch (error) {
      console.error('Error in buildSearchTextWhereClause:', error);
      return '';
    }
  }

  /**
   * SECURITY: Escape SQL literals to prevent SQL injection
   * Escapes single quotes by doubling them (PostgreSQL standard)
   * @param value - The string value to escape
   * @returns Escaped string safe for SQL interpolation
   */
  /**
   * Aspire Leaders-specific: SQL for the All Participants list's "Application
   * Country" filter - keep users who have at least ONE cohort application whose
   * country snapshot (CohortMembers.user_cohort_country_id) matches.
   *
   * Not cohort-scoped, unlike the Applicant List's version of this filter
   * (buildApplicationCountryCondition() in cohortMembers-adapter): this list
   * spans every cohort, so an EXISTS over the user's CohortMembers rows is the
   * right shape - it also means a user with several applications is returned
   * once, not once per membership.
   *
   * There is deliberately NO COALESCE fallback to Users.currentCountry, which
   * mirrors that other builder and attachApplicationCountry(): a membership
   * whose snapshot never resolved is not matched, because the UI renders no
   * application country for it either. Only memberships created after the
   * column was introduced carry a snapshot; older rows are not backfilled, so
   * this filter simply does not match them. Comparison is trimmed + lower-cased
   * because the dropdown values and the countries table are maintained
   * separately.
   *
   * Returns null when there is no usable country name, meaning "add no
   * condition" - the caller then leaves the query untouched.
   */
  private buildAnyApplicationCountryCondition(value: any): string | null {
    const names = (Array.isArray(value) ? value : [value])
      .filter((name) => typeof name === 'string')
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean);
    if (names.length === 0) {
      return null;
    }
    const nameList = names
      .map((name) => `'${this.escapeSqlLiteral(name)}'`)
      .join(',');
    // The countries lookup is deliberately UNCORRELATED - it does not
    // reference ACM - so Postgres evaluates it once as an InitPlan and the
    // EXISTS degenerates to a uuid equality check against
    // user_cohort_country_id, which an index can serve. The previous form
    // wrapped a correlated `SELECT c.name ... WHERE c.id = ACM.
    // user_cohort_country_id` in LOWER(TRIM(...)), forcing one subquery
    // execution per membership row examined - and because the outer query
    // selects COUNT(*) OVER(), LIMIT gives no early exit, so that ran for
    // every user in the table. Semantics are unchanged: a NULL snapshot
    // matches nothing either way, preserving the no-COALESCE behaviour
    // described above.
    return `EXISTS (
        SELECT 1
        FROM public."CohortMembers" ACM
        WHERE ACM."userId" = U."userId"
          AND ACM.user_cohort_country_id IN (
            SELECT c.id FROM countries c
            WHERE LOWER(TRIM(c.name)) IN (${nameList})
          )
      )`;
  }

  private escapeSqlLiteral(value: string): string {
    if (!value || typeof value !== 'string') return '';
    // Escape single quotes by doubling them (PostgreSQL standard)
    return value.replace(/'/g, "''");
  }

  /**
   * Task 21: SQL condition for the organisationCode / employeeId list filters.
   * - organisationCode: exact, case-insensitive (codes are stored upper-case);
   *   a string or an array.
   * - employeeId: a string is a partial ILIKE match; an array is an exact,
   *   case-insensitive IN match.
   * Returns '' when the value carries nothing usable, so no condition is added.
   */
  private buildOrganisationFilterCondition(
    key: 'organisationCode' | 'employeeId',
    value: unknown
  ): string {
    const values = (Array.isArray(value) ? value : [value])
      .filter((v) => v !== undefined && v !== null)
      .map((v) => String(v).trim())
      .filter((v) => v.length > 0);
    if (values.length === 0) return '';

    if (key === 'organisationCode') {
      const list = values
        .map((v) => `'${this.escapeSqlLiteral(v.toUpperCase())}'`)
        .join(',');
      return `U."organisationCode" IN (${list})`;
    }

    if (!Array.isArray(value)) {
      // Escape LIKE wildcards too, so "E_1" doesn't match "EX1".
      const pattern = this.escapeSqlLiteral(values[0]).replace(
        /[\\%_]/g,
        (c) => `\\${c}`
      );
      return `U."employeeId" ILIKE '%${pattern}%'`;
    }
    const list = values
      .map((v) => `'${this.escapeSqlLiteral(v.toLowerCase())}'`)
      .join(',');
    return `LOWER(U."employeeId") IN (${list})`;
  }
}
