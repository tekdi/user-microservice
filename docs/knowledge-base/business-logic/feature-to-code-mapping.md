# Feature-to-code mapping

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Maps each functional feature to the endpoints, service methods, tables and workflow documents that implement it — the starting point for impact analysis.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

| Feature | Endpoints | Main code | Tables | Workflow doc |
|---|---|---|---|---|
| User registration | `POST /create` | `UserService.createUser` (`user.service.ts:1781`), `validateRequestBody` (`:2173`), `createUserInDatabase` (`:2324`) | Users, UserTenantMapping, UserRolesMapping, CohortMembers, FieldValues | [user-registration](user-registration.md) |
| Username suggestion / existence check | `POST /suggestUsername`, `POST /check` | `suggestUsername` (`:3837`), `checkUser` (`:3696`) | Users | — |
| User read | `GET /read/:userId` | `getUsersDetailsById` (`:1101`), cached `user:{id}` | Users, UserTenantMapping, UserRolesMapping, Roles, FieldValues | — |
| User search | `POST /list` | `searchUser` (`:390`) → `findAllUserDetails` (`:817`), cached `userlist:{tenantId}` | Users, UserTenantMapping, Roles, FieldValues | — |
| Hierarchical / location search | `POST /hierarchical-search`, `POST /users-hierarchy-view`, `POST /district-user-count` | `getUsersByHierarchicalLocation` (`:4082`), `searchUserMultiTenant` (`:444`), `getDistrictWiseUserCount` (`:3760`) | Users, FieldValues, CohortMembers, Cohort, UserTenantMapping, district | [tenant-and-user-tenant-mapping](tenant-and-user-tenant-mapping.md) (domain rule) |
| User update | `PATCH /update/:userid` | `updateUser` (`:1364`) | Users, FieldValues, AutomaticMember | [user-update-and-deletion](user-update-and-deletion.md) |
| User delete | `DELETE /delete/:userId` | `deleteUserById` (`:3121`) | Users + 4 mapping tables | [user-update-and-deletion](user-update-and-deletion.md) |
| Login / tokens | `/auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth`, `/auth/public-key` | `AuthService` (`src/auth/auth.service.ts`), `KeycloakService` | Users (lastLogin) | [login-and-token-lifecycle](login-and-token-lifecycle.md) |
| RBAC token | `GET /auth/rbac/token` | `AuthRbacService.signInRbac` | Roles, UserRolesMapping, RolePrivilegesMapping, Privileges | [login-and-token-lifecycle](login-and-token-lifecycle.md) |
| SSO (Newton / ERP) | `POST /sso/authenticate` | `SsoService` (`src/sso/sso.service.ts`) | Roles, Users, mappings, FieldValues | [sso-newton-login](sso-newton-login.md) |
| OTP and passwords | `/send-otp`, `/verify-otp`, `/password-reset-otp`, `/password-reset-link`, `/forgot-password`, `/reset-password`, `/set-password` | `user.service.ts:161-389, 2632-2990, 3259-3700` | Users (temporaryPassword) | [otp-and-password-reset](otp-and-password-reset.md) |
| File upload | `GET /presigned-url`; tenant `programImages` | `UploadS3Service.getPresignedUrl`, `FilesUploadService.saveFile` | — (S3) | — |
| Tenants | `/tenant/*` | `TenantService` | Tenants | [tenant-and-user-tenant-mapping](tenant-and-user-tenant-mapping.md) |
| User–tenant mapping | `/user-tenant*` | `UserTenantMappingService`, `UserService.assignUserToTenantAndRoll` (`:2574`) | UserTenantMapping, UserRolesMapping, FieldValues | [tenant-and-user-tenant-mapping](tenant-and-user-tenant-mapping.md) |
| Academic years | `/academicyears/*` | `AcademicYearService` | AcademicYears | [cohort-membership](cohort-membership.md) |
| Cohorts | `/cohort/*` | `CohortService` | Cohort, CohortAcademicYear, FieldValues | [cohort-membership](cohort-membership.md) |
| Cohort–academic-year link | `POST /cohort-academic-year/create` | `CohortAcademicYearService` | CohortAcademicYear | [cohort-membership](cohort-membership.md) |
| Cohort membership | `/cohortmember/*` | `CohortMembersService` | CohortMembers | [cohort-membership](cohort-membership.md) |
| Roles / privileges | `/rbac/roles/*`, `/rbac/privileges/*`, `/rbac/usersRoles*` | `RoleService`, `PrivilegeService`, `AssignRoleService` | Roles, Privileges, RolePrivilegesMapping, UserRolesMapping | [authentication-authorization](../architecture/authentication-authorization.md) |
| Assign privilege to role | `/assignprivilege*` | **Not implemented** (throws) | — | — |
| Path-based role permissions | `/role-permission/*` | `RolePermissionService` (+ unused `PermissionMiddleware`) | RolePermission | [authentication-authorization](../architecture/authentication-authorization.md) |
| Custom fields | `/fields/*` | `FieldsService` (2,472 lines) | Fields, FieldValues, dynamic source tables | — |
| Forms | `/form/read`, `/form/create` | `FormsService` | forms, Fields | — |
| Automatic membership | `/automaticMember*`; used in create/update user | `AutomaticMemberService` | AutomaticMember | [user-registration](user-registration.md) |
| Locations | `/locations*` | `LocationService` | location | — |
| Scheduled jobs | `/cron/*` | `CronService` | see doc | [scheduled-jobs](scheduled-jobs.md) |
| Health | `GET /health` | `HealthController` | `SELECT 1` | [logging-and-monitoring](../devops/logging-and-monitoring.md) |

The workflows for fields, forms, locations and automatic membership were not written as separate documents in this pass. See the coverage note in the [README](../README.md).
