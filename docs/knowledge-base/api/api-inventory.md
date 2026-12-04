# API inventory — user-microservice

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** One-line index of every HTTP endpoint exposed by the service, extracted from controller decorators. Use the per-module reference files for parameters and validation rules.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

**Totals [Confirmed]:** 96 endpoints across 22 controllers. 52 require a Keycloak JWT in this service; 44 have no authentication guard in this service.

**Base path [Confirmed]:** every route is prefixed with `/user/v1` except `GET /health` ([`src/main.ts:51`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/main.ts#L51)). Swagger UI is served at `/swagger-docs` ([`src/main.ts:74`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/main.ts#L74)).

Columns: **T** = reads `tenantid` header, **AY** = reads `academicyearid` header.


### academicyears

Reference: [reference/user-microservice/academicyears.md](reference/user-microservice/academicyears.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| POST | `/user/v1/academicyears/create` | Keycloak JWT (Bearer) | ✓ |  | [`src/academicyears/academicyears.controller.ts:42`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/academicyears/academicyears.controller.ts#L42) |
| POST | `/user/v1/academicyears/list` | Keycloak JWT (Bearer) | ✓ |  | [`src/academicyears/academicyears.controller.ts:63`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/academicyears/academicyears.controller.ts#L63) |
| GET | `/user/v1/academicyears/:id` | Keycloak JWT (Bearer) |  |  | [`src/academicyears/academicyears.controller.ts:84`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/academicyears/academicyears.controller.ts#L84) |

### app-and-health

Reference: [reference/user-microservice/app-and-health.md](reference/user-microservice/app-and-health.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| GET | `/user/v1` | Keycloak JWT + RBAC token |  |  | [`src/app.controller.ts:18`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/app.controller.ts#L18) |
| GET | `/user/v1/files/:fileName` | None in this service |  |  | [`src/app.controller.ts:28`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/app.controller.ts#L28) |
| GET | `/health` | None in this service |  |  | [`src/health.controller.ts:13`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/health.controller.ts#L13) |

### auth

Reference: [reference/user-microservice/auth.md](reference/user-microservice/auth.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| POST | `/user/v1/auth/login` | None (rate-limited) |  |  | [`src/auth/auth.controller.ts:46`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/auth/auth.controller.ts#L46) |
| GET | `/user/v1/auth` | Keycloak JWT (Bearer) | ✓ |  | [`src/auth/auth.controller.ts:57`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/auth/auth.controller.ts#L57) |
| POST | `/user/v1/auth/refresh` | None in this service |  |  | [`src/auth/auth.controller.ts:71`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/auth/auth.controller.ts#L71) |
| POST | `/user/v1/auth/logout` | None in this service |  |  | [`src/auth/auth.controller.ts:85`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/auth/auth.controller.ts#L85) |
| GET | `/user/v1/auth/public-key` | None in this service |  |  | [`src/auth/auth.controller.ts:96`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/auth/auth.controller.ts#L96) |

### authRbac

Reference: [reference/user-microservice/authRbac.md](reference/user-microservice/authRbac.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| GET | `/user/v1/auth/rbac/token` | Keycloak JWT (Bearer) | ✓ |  | [`src/authRbac/authRbac.controller.ts:22`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/authRbac/authRbac.controller.ts#L22) |

### automatic-member

Reference: [reference/user-microservice/automatic-member.md](reference/user-microservice/automatic-member.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| POST | `/user/v1/automaticMember` | None in this service |  |  | [`src/automatic-member/automatic-member.controller.ts:10`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/automatic-member.controller.ts#L10) |
| GET | `/user/v1/automaticMember` | None in this service |  |  | [`src/automatic-member/automatic-member.controller.ts:16`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/automatic-member.controller.ts#L16) |
| GET | `/user/v1/automaticMember/:id` | None in this service |  |  | [`src/automatic-member/automatic-member.controller.ts:21`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/automatic-member.controller.ts#L21) |
| PATCH | `/user/v1/automaticMember/:id` | None in this service |  |  | [`src/automatic-member/automatic-member.controller.ts:26`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/automatic-member.controller.ts#L26) |
| DELETE | `/user/v1/automaticMember/:id` | None in this service |  |  | [`src/automatic-member/automatic-member.controller.ts:31`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/automatic-member.controller.ts#L31) |

### cohort

Reference: [reference/user-microservice/cohort.md](reference/user-microservice/cohort.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| GET | `/user/v1/cohort/cohortHierarchy/:cohortId` | Keycloak JWT (Bearer) |  | ✓ | [`src/cohort/cohort.controller.ts:61`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L61) |
| POST | `/user/v1/cohort/create` | Keycloak JWT (Bearer) | ✓ | ✓ | [`src/cohort/cohort.controller.ts:90`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L90) |
| POST | `/user/v1/cohort/search` | Keycloak JWT (Bearer) | ✓ | ✓ | [`src/cohort/cohort.controller.ts:133`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L133) |
| PUT | `/user/v1/cohort/update/:cohortId` | Keycloak JWT (Bearer) |  |  | [`src/cohort/cohort.controller.ts:167`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L167) |
| PATCH | `/user/v1/cohort/updateStatus` | Keycloak JWT (Bearer) |  |  | [`src/cohort/cohort.controller.ts:196`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L196) |
| DELETE | `/user/v1/cohort/delete/:cohortId` | Keycloak JWT (Bearer) |  |  | [`src/cohort/cohort.controller.ts:218`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L218) |
| GET | `/user/v1/cohort/mycohorts/:userId` | Keycloak JWT (Bearer) | ✓ | ✓ | [`src/cohort/cohort.controller.ts:233`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L233) |
| POST | `/user/v1/cohort/geographical-hierarchy` | Keycloak JWT (Bearer) |  | ✓ | [`src/cohort/cohort.controller.ts:273`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L273) |

### cohortAcademicYear

Reference: [reference/user-microservice/cohortAcademicYear.md](reference/user-microservice/cohortAcademicYear.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| POST | `/user/v1/cohort-academic-year/create` | None in this service | ✓ |  | [`src/cohortAcademicYear/cohortAcademicYear.controller.ts:24`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortAcademicYear/cohortAcademicYear.controller.ts#L24) |

### cohortMembers

Reference: [reference/user-microservice/cohortMembers.md](reference/user-microservice/cohortMembers.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| POST | `/user/v1/cohortmember/create` | Keycloak JWT (Bearer) | ✓ | ✓ | [`src/cohortMembers/cohortMembers.controller.ts:54`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/cohortMembers.controller.ts#L54) |
| GET | `/user/v1/cohortmember/read/:cohortId` | Keycloak JWT (Bearer) | ✓ | ✓ | [`src/cohortMembers/cohortMembers.controller.ts:104`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/cohortMembers.controller.ts#L104) |
| POST | `/user/v1/cohortmember/list` | Keycloak JWT (Bearer) | ✓ | ✓ | [`src/cohortMembers/cohortMembers.controller.ts:145`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/cohortMembers.controller.ts#L145) |
| PUT | `/user/v1/cohortmember/update/:cohortmembershipid` | Keycloak JWT (Bearer) |  |  | [`src/cohortMembers/cohortMembers.controller.ts:188`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/cohortMembers.controller.ts#L188) |
| DELETE | `/user/v1/cohortmember/delete/:id` | Keycloak JWT (Bearer) | ✓ |  | [`src/cohortMembers/cohortMembers.controller.ts:223`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/cohortMembers.controller.ts#L223) |
| POST | `/user/v1/cohortmember/bulkCreate` | Keycloak JWT (Bearer) | ✓ | ✓ | [`src/cohortMembers/cohortMembers.controller.ts:246`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/cohortMembers.controller.ts#L246) |

### cron

Reference: [reference/user-microservice/cron.md](reference/user-microservice/cron.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| POST | `/user/v1/cron/navapatham/assign-students` | None in this service |  |  | [`src/cron/cron.controller.ts:24`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cron/cron.controller.ts#L24) |
| POST | `/user/v1/cron/pragyanpath/map-users` | None in this service |  |  | [`src/cron/cron.controller.ts:51`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cron/cron.controller.ts#L51) |

### fields

Reference: [reference/user-microservice/fields.md](reference/user-microservice/fields.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| POST | `/user/v1/fields/create` | Keycloak JWT (Bearer) |  |  | [`src/fields/fields.controller.ts:53`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L53) |
| PATCH | `/user/v1/fields/update/:fieldId` | None in this service |  |  | [`src/fields/fields.controller.ts:71`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L71) |
| POST | `/user/v1/fields/search` | None in this service | ✓ |  | [`src/fields/fields.controller.ts:89`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L89) |
| POST | `/user/v1/fields/values/create` | Keycloak JWT (Bearer) |  |  | [`src/fields/fields.controller.ts:114`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L114) |
| POST | `/user/v1/fields/values/search` | Keycloak JWT (Bearer) |  |  | [`src/fields/fields.controller.ts:134`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L134) |
| POST | `/user/v1/fields/options/read` | None in this service |  |  | [`src/fields/fields.controller.ts:154`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L154) |
| DELETE | `/user/v1/fields/options/delete/:fieldName` | Keycloak JWT (Bearer) |  |  | [`src/fields/fields.controller.ts:174`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L174) |
| GET | `/user/v1/fields/formFields` | None in this service |  |  | [`src/fields/fields.controller.ts:204`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L204) |
| DELETE | `/user/v1/fields/values/delete` | Keycloak JWT (Bearer) |  |  | [`src/fields/fields.controller.ts:227`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L227) |

### forms

Reference: [reference/user-microservice/forms.md](reference/user-microservice/forms.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| GET | `/user/v1/form/read` | None in this service | ✓ |  | [`src/forms/forms.controller.ts:34`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/forms/forms.controller.ts#L34) |
| POST | `/user/v1/form/create` | None in this service | ✓ |  | [`src/forms/forms.controller.ts:60`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/forms/forms.controller.ts#L60) |

### location

Reference: [reference/user-microservice/location.md](reference/user-microservice/location.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| POST | `/user/v1/locations` | None in this service |  |  | [`src/location/location.controller.ts:19`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/location/location.controller.ts#L19) |
| GET | `/user/v1/locations/:id` | None in this service |  |  | [`src/location/location.controller.ts:27`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/location/location.controller.ts#L27) |
| PATCH | `/user/v1/locations/update/:id` | None in this service |  |  | [`src/location/location.controller.ts:35`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/location/location.controller.ts#L35) |
| DELETE | `/user/v1/locations/delete/:id` | None in this service |  |  | [`src/location/location.controller.ts:44`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/location/location.controller.ts#L44) |
| POST | `/user/v1/locations/search` | None in this service |  |  | [`src/location/location.controller.ts:52`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/location/location.controller.ts#L52) |

### permissionRbac-rolePermissionMapping

Reference: [reference/user-microservice/permissionRbac-rolePermissionMapping.md](reference/user-microservice/permissionRbac-rolePermissionMapping.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| POST | `/user/v1/role-permission/create` | None in this service |  |  | [`src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts:12`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts#L12) |
| POST | `/user/v1/role-permission/get` | None in this service |  |  | [`src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts:25`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts#L25) |
| POST | `/user/v1/role-permission/update` | None in this service |  |  | [`src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts:38`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts#L38) |
| DELETE | `/user/v1/role-permission/delete` | None in this service |  |  | [`src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts:50`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts#L50) |

### rbac-assign-privilege

Reference: [reference/user-microservice/rbac-assign-privilege.md](reference/user-microservice/rbac-assign-privilege.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| POST | `/user/v1/assignprivilege` | Keycloak JWT (Bearer) | ✓ |  | [`src/rbac/assign-privilege/assign-privilege.controller.ts:38`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-privilege/assign-privilege.controller.ts#L38) |
| GET | `/user/v1/assignprivilege/:roleid` | Keycloak JWT (Bearer) | ✓ |  | [`src/rbac/assign-privilege/assign-privilege.controller.ts:56`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-privilege/assign-privilege.controller.ts#L56) |

### rbac-assign-role

Reference: [reference/user-microservice/rbac-assign-role.md](reference/user-microservice/rbac-assign-role.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| POST | `/user/v1/rbac/usersRoles` | Keycloak JWT (Bearer) |  |  | [`src/rbac/assign-role/assign-role.controller.ts:49`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-role/assign-role.controller.ts#L49) |
| GET | `/user/v1/rbac/usersRoles/:userId` | Keycloak JWT (Bearer) | ✓ |  | [`src/rbac/assign-role/assign-role.controller.ts:75`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-role/assign-role.controller.ts#L75) |
| DELETE | `/user/v1/rbac/usersRoles/:userId` | Keycloak JWT (Bearer) | ✓ |  | [`src/rbac/assign-role/assign-role.controller.ts:92`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-role/assign-role.controller.ts#L92) |
| PATCH | `/user/v1/rbac/usersRoles/bulkUpdate` | Keycloak JWT (Bearer) | ✓ |  | [`src/rbac/assign-role/assign-role.controller.ts:108`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-role/assign-role.controller.ts#L108) |

### rbac-privilege

Reference: [reference/user-microservice/rbac-privilege.md](reference/user-microservice/rbac-privilege.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| GET | `/user/v1/rbac/privileges` | Keycloak JWT (Bearer) |  |  | [`src/rbac/privilege/privilege.controller.ts:49`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/privilege/privilege.controller.ts#L49) |
| GET | `/user/v1/rbac/privileges/:privilegeId` | Keycloak JWT (Bearer) | ✓ |  | [`src/rbac/privilege/privilege.controller.ts:66`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/privilege/privilege.controller.ts#L66) |
| POST | `/user/v1/rbac/privileges/create` | Keycloak JWT (Bearer) | ✓ |  | [`src/rbac/privilege/privilege.controller.ts:83`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/privilege/privilege.controller.ts#L83) |
| DELETE | `/user/v1/rbac/privileges/:privilegeId` | Keycloak JWT (Bearer) | ✓ |  | [`src/rbac/privilege/privilege.controller.ts:139`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/privilege/privilege.controller.ts#L139) |

### rbac-role

Reference: [reference/user-microservice/rbac-role.md](reference/user-microservice/rbac-role.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| GET | `/user/v1/rbac/roles/read/:id` | Keycloak JWT (Bearer) | ✓ |  | [`src/rbac/role/role.controller.ts:45`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/role.controller.ts#L45) |
| POST | `/user/v1/rbac/roles/create` | Keycloak JWT (Bearer) | ✓ |  | [`src/rbac/role/role.controller.ts:62`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/role.controller.ts#L62) |
| PUT | `/user/v1/rbac/roles/update/:id` | Keycloak JWT (Bearer) | ✓ |  | [`src/rbac/role/role.controller.ts:80`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/role.controller.ts#L80) |
| POST | `/user/v1/rbac/roles/list/roles` | Keycloak JWT (Bearer) | ✓ |  | [`src/rbac/role/role.controller.ts:98`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/role.controller.ts#L98) |
| DELETE | `/user/v1/rbac/roles/delete/:roleId` | Keycloak JWT (Bearer) | ✓ |  | [`src/rbac/role/role.controller.ts:119`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/role.controller.ts#L119) |

### sso

Reference: [reference/user-microservice/sso.md](reference/user-microservice/sso.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| POST | `/user/v1/sso/authenticate` | None in this service |  |  | [`src/sso/sso.controller.ts:14`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/sso/sso.controller.ts#L14) |

### tenant

Reference: [reference/user-microservice/tenant.md](reference/user-microservice/tenant.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| GET | `/user/v1/tenant/read` | None in this service |  |  | [`src/tenant/tenant.controller.ts:22`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/tenant.controller.ts#L22) |
| POST | `/user/v1/tenant/search` | None in this service |  |  | [`src/tenant/tenant.controller.ts:37`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/tenant.controller.ts#L37) |
| POST | `/user/v1/tenant/create` | None in this service |  |  | [`src/tenant/tenant.controller.ts:51`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/tenant.controller.ts#L51) |
| PATCH | `/user/v1/tenant/update/:id` | None in this service |  |  | [`src/tenant/tenant.controller.ts:77`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/tenant.controller.ts#L77) |
| DELETE | `/user/v1/tenant/delete` | None in this service |  |  | [`src/tenant/tenant.controller.ts:138`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/tenant.controller.ts#L138) |

### user

Reference: [reference/user-microservice/user.md](reference/user-microservice/user.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| GET | `/user/v1/read/:userId` | Keycloak JWT (Bearer) | ✓ |  | [`src/user/user.controller.ts:77`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L77) |
| POST | `/user/v1/create` | None in this service |  | ✓ | [`src/user/user.controller.ts:122`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L122) |
| PATCH | `/user/v1/update/:userid` | Keycloak JWT (Bearer) | ✓ |  | [`src/user/user.controller.ts:159`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L159) |
| POST | `/user/v1/list` | Keycloak JWT (Bearer) | ✓ |  | [`src/user/user.controller.ts:187`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L187) |
| POST | `/user/v1/password-reset-link` | None in this service |  |  | [`src/user/user.controller.ts:214`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L214) |
| POST | `/user/v1/users-hierarchy-view` | Keycloak JWT (Bearer) | ✓ |  | [`src/user/user.controller.ts:231`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L231) |
| POST | `/user/v1/forgot-password` | None in this service |  |  | [`src/user/user.controller.ts:256`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L256) |
| POST | `/user/v1/reset-password` | Keycloak JWT (Bearer) |  |  | [`src/user/user.controller.ts:269`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L269) |
| POST | `/user/v1/set-password` | Keycloak JWT (Bearer) |  |  | [`src/user/user.controller.ts:291`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L291) |
| POST | `/user/v1/check` | None in this service |  |  | [`src/user/user.controller.ts:310`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L310) |
| POST | `/user/v1/suggestUsername` | None in this service |  |  | [`src/user/user.controller.ts:324`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L324) |
| DELETE | `/user/v1/delete/:userId` | Keycloak JWT (Bearer) |  |  | [`src/user/user.controller.ts:339`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L339) |
| POST | `/user/v1/send-otp` | None in this service |  |  | [`src/user/user.controller.ts:358`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L358) |
| POST | `/user/v1/verify-otp` | None in this service |  |  | [`src/user/user.controller.ts:367`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L367) |
| POST | `/user/v1/password-reset-otp` | None in this service |  |  | [`src/user/user.controller.ts:376`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L376) |
| GET | `/user/v1/presigned-url` | None in this service |  |  | [`src/user/user.controller.ts:388`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L388) |
| POST | `/user/v1/district-user-count` | Keycloak JWT (Bearer) |  |  | [`src/user/user.controller.ts:404`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L404) |
| POST | `/user/v1/hierarchical-search` | Keycloak JWT (Bearer) | ✓ | ✓ | [`src/user/user.controller.ts:424`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L424) |

### userTenantMapping

Reference: [reference/user-microservice/userTenantMapping.md](reference/user-microservice/userTenantMapping.md)

| Method | Path | Auth in service | T | AY | Source |
|---|---|---|---|---|---|
| POST | `/user/v1/user-tenant` | Keycloak JWT (Bearer) |  |  | [`src/userTenantMapping/user-tenant-mapping.controller.ts:51`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/userTenantMapping/user-tenant-mapping.controller.ts#L51) |
| GET | `/user/v1/user-tenant/:userId` | Keycloak JWT (Bearer) |  |  | [`src/userTenantMapping/user-tenant-mapping.controller.ts:74`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/userTenantMapping/user-tenant-mapping.controller.ts#L74) |
| PATCH | `/user/v1/user-tenant/status` | Keycloak JWT (Bearer) |  |  | [`src/userTenantMapping/user-tenant-mapping.controller.ts:102`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/userTenantMapping/user-tenant-mapping.controller.ts#L102) |
