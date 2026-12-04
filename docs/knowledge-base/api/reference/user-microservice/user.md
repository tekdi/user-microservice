# API reference — user

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `user` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `UserController` ([`src/user/user.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L1))

## `GET /user/v1/read/:userId`

- **Handler:** `UserController.getUser()` — [`src/user/user.controller.ts:77`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L77)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger)
- **Path parameters:** `userId` (ParseUUIDPipe)
- **Query parameters:** `fieldvalue`: `string \| null`
- **Delegates to:** `userService.getUsersDetailsById()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `POST /user/v1/create`

- **Handler:** `UserController.createUser()` — [`src/user/user.controller.ts:122`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L122)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Headers:** `academicyearid` (read in handler; declared in Swagger)
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `userService.createUser()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`UserCreateDto`** — [`src/user/dto/user-create.dto.ts:82`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-create.dto.ts#L82)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `userId` | `string` | Not validated | _none_ |
| `username` | `string` | Yes | `IsNotEmpty` |
| `firstName` | `string` | Yes | `IsString`, `Length(1, 50)` |
| `middleName` | `string` | No | `IsString`, `Length(0, 50)` |
| `lastName` | `string` | Yes | `IsString`, `Length(1, 50)` |
| `gender` | `string` | Yes | `IsNotEmpty`, `IsEnum(['male', 'female', 'transgender'])` |
| `dob` | `string` | No | `IsDateString` |
| `mobile` | `string` | Yes | `IsNotEmpty({ message: "Mobile number is required" })`, `Matches(/^[0-9]{10}$/, { message: "Mobile number must be exactly 10 digits" })` |
| `email` | `string` | Not validated | _none_ |
| `password` | `string` | Yes | `IsNotEmpty` |
| `district` | `string` | Not validated | _none_ |
| `state` | `string` | Not validated | _none_ |
| `address` | `string` | Not validated | _none_ |
| `pincode` | `string` | Not validated | _none_ |
| `createdAt` | `string` | Not validated | _none_ |
| `updatedAt` | `string` | Not validated | _none_ |
| `createdBy` | `string` | Not validated | _none_ |
| `updatedBy` | `string` | Not validated | _none_ |
| `automaticMember` | `AutomaticMemberDto` | No | _none_ |
| `tenantCohortRoleMapping` | `tenantRoleMappingDto[]` | Unclear (only `@ValidateNested`) | `ValidateNested({ each: true })` |
| `customFields` | `FieldValuesOptionDto[]` | Unclear (only `@ValidateNested`) | `ValidateNested({ each: true })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`AutomaticMemberDto`** — [`src/user/dto/user-create.dto.ts:66`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-create.dto.ts#L66)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `value` | `boolean` | Not validated | _none_ |
| `fieldId` | `string` | Yes | `IsUUID(undefined, { message: "Field Id must be a valid UUID" })` |
| `fieldName` | `string` | Yes | `IsString` |

**`tenantRoleMappingDto`** — [`src/user/dto/user-create.dto.ts:18`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-create.dto.ts#L18)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `tenantId` | `string` | No | `IsUUID(undefined, { message: "Tenant Id must be a valid UUID" })` |
| `cohortIds` | `string[]` | No | `IsArray`, `IsUUID(undefined, { each: true })` |
| `roleId` | `string` | No | `IsUUID(undefined, { message: "Role Id must be a valid UUID" })` |

**`FieldValuesOptionDto`** — [`src/user/dto/user-create.dto.ts:49`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-create.dto.ts#L49)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `fieldId` | `string` | Yes | `IsUUID(undefined, { message: "Field Id must be a valid UUID" })` |
| `value` | `string` | Not validated | _none_ |

## `PATCH /user/v1/update/:userid`

- **Handler:** `UserController.updateUser()` — [`src/user/user.controller.ts:159`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L159)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Caller identity:** taken from the `Authorization` header via `@GetUserId`, which decodes the JWT **without verifying its signature** ([`src/common/decorators/getUserId.decorator.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/common/decorators/getUserId.decorator.ts#L4)). A Bearer token is therefore required even where no guard is applied. **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger)
- **Path parameters:** `userid`
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `userService.updateUser()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`UserUpdateDTO`** — [`src/user/dto/user-update.dto.ts:160`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-update.dto.ts#L160)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `userId` | `string` | Not validated | _none_ |
| `userData` | `UserDataDTO` | Yes | `ValidateNested`, `IsNotEmpty` |
| `automaticMember` | `AutomaticMemberDto` | No | _none_ |
| `customFields` | `CustomFieldDTO[]` | No | `IsArray`, `ValidateNested({ each: true })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`UserDataDTO`** — [`src/user/dto/user-update.dto.ts:22`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-update.dto.ts#L22)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `username` | `string` | No | `IsString` |
| `firstName` | `string` | No | `IsString`, `Length(1, 50)` |
| `middleName` | `string` | No | `IsString`, `Length(0, 50)` |
| `lastName` | `string` | No | `IsString`, `Length(1, 50)` |
| `gender` | `string` | No | `IsEnum(['male', 'female', 'transgender'])` |
| `role` | `string` | No | `IsString` |
| `dob` | `Date \| null` | No | `IsDate` |
| `email` | `string \| null` | No | `IsString` |
| `district` | `string \| null` | No | `IsString` |
| `state` | `string \| null` | No | `IsString` |
| `address` | `string \| null` | No | `IsString` |
| `pincode` | `string \| null` | No | `IsString` |
| `createdAt` | `Date` | No | `IsDate` |
| `updatedAt` | `Date` | No | `IsDate` |
| `createdBy` | `string` | No | `IsString` |
| `updatedBy` | `string` | No | `IsString` |
| `tenantId` | `string` | No | `IsString` |
| `status` | `UserStatus` | No | `IsString`, `IsEnum(UserStatus, { message: 'Invalid status value. Allowed values are: active, inacti)` |
| `reason` | `string` | No | `IsString` |
| `deviceId` | `string` | No | `IsString`, `ValidateIf((o) => o.action)`, `IsNotEmpty({ message: 'deviceId is required when action is provided' })` |
| `action` | `ActionType` | Yes | `ValidateIf((o) => o.deviceId)`, `IsEnum(ActionType, { message: `Action must be either ${Object.values(ActionType).join(')` |

**`AutomaticMemberDto`** — [`src/user/dto/user-create.dto.ts:66`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-create.dto.ts#L66)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `value` | `boolean` | Not validated | _none_ |
| `fieldId` | `string` | Yes | `IsUUID(undefined, { message: "Field Id must be a valid UUID" })` |
| `fieldName` | `string` | Yes | `IsString` |

**`CustomFieldDTO`** — [`src/user/dto/user-update.dto.ts:145`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-update.dto.ts#L145)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `fieldId` | `string` | Yes | `IsString`, `IsNotEmpty` |
| `value` | `string \| string[]` | Yes | `ValidateIf((o) => o.value !== "")`, `IsNotEmpty` |

## `POST /user/v1/list`

- **Handler:** `UserController.searchUser()` — [`src/user/user.controller.ts:187`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L187)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger)
- **Validation pipes:** `ValidationPipe`
- **Delegates to:** `userService.searchUser()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`UserSearchDto`** — [`src/user/dto/user-search.dto.ts:244`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-search.dto.ts#L244)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `limit` | `number` | No | _none_ |
| `offset` | `number` | No | _none_ |
| `filters` | `setFilters` | No | `IsObject` |
| `customFieldsName` | `string[]` | No | _none_ |
| `tenantCohortRoleMapping` | `tenantCohortRoleMappingDto` | No | `IsObject` |
| `exclude` | `excludeFields` | No | `IsObject` |
| `sort` | `[string, string]` | No | `IsArray`, `ArrayMinSize(2, { message: "Sort array must contain exactly two elements" })`, `ArrayMaxSize(2, { message: "Sort array must contain exactly two elements" })` |
| `includeCustomFields` | `string` | No | `IsString` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`setFilters`** — [`src/user/dto/user-search.dto.ts:21`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-search.dto.ts#L21)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `state` | `string` | Not validated | _none_ |
| `district` | `string` | Yes | `IsArray` |
| `block` | `string` | Yes | `IsArray` |
| `village` | `string` | Yes | `IsArray` |
| `role` | `string \| string[]` | No | _none_ |
| `username` | `string[]` | No | `IsArray` |
| `enrollmentId` | `string` | No | `IsString` |
| `userId` | `string[]` | No | `IsArray`, `IsNotEmpty({ each: true })`, `IsUUID(undefined, { each: true })` |
| `email` | `string[]` | No | `IsArray`, `IsEmail({}, { each: true })` |
| `status` | `string[]` | No | `IsArray`, `IsEnum(['active', 'inactive'], { each: true })` |
| `tenantStatus` | `string[]` | No | `IsArray`, `IsEnum(['active', 'inactive', 'archived'], { each: true })` |
| `fromDate` | `string` | No | `IsDateString({}, { message: 'fromDate must be a valid date string (YYYY-MM-DD)' })` |
| `toDate` | `string` | No | `IsDateString({}, { message: 'toDate must be a valid date string (YYYY-MM-DD)' })` |
| `tenantId` | `string` | Not validated | _none_ |
| `search` | `string` | No | `IsString` |

**`tenantCohortRoleMappingDto`** — [`src/user/dto/user-search.dto.ts:166`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-search.dto.ts#L166)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `tenantId` | `string` | No | `IsUUID` |
| `cohortId` | `string[]` | No | `IsArray`, `IsNotEmpty({ each: true })`, `IsUUID(undefined, { each: true })` |
| `roleId` | `string` | No | `IsUUID` |

**`excludeFields`** — [`src/user/dto/user-search.dto.ts:135`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-search.dto.ts#L135)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `userIds` | `string[]` | No | `IsArray`, `IsNotEmpty({ each: true })`, `IsUUID(undefined, { each: true })` |
| `cohortIds` | `string[]` | No | `IsArray`, `IsNotEmpty({ each: true })`, `IsUUID(undefined, { each: true })` |

## `POST /user/v1/password-reset-link`

- **Handler:** `UserController.sendPasswordResetLink()` — [`src/user/user.controller.ts:214`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L214)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** `new ValidationPipe({ transform: true })`
- **Delegates to:** `userService.sendPasswordResetLink()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`SendPasswordResetLinkDto`** — [`src/user/dto/passwordReset.dto.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/passwordReset.dto.ts#L4)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `username` | `string` | Yes | `IsString`, `IsNotEmpty` |
| `redirectUrl` | `string` | Yes | `IsString`, `IsNotEmpty` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/users-hierarchy-view`

- **Handler:** `UserController.searchUserMultiTenant()` — [`src/user/user.controller.ts:231`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L231)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (required — validated as UUID by `@GetTenantId` (400 if missing/invalid))
- **Validation pipes:** `ValidationPipe`
- **Delegates to:** `userService.searchUserMultiTenant()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`UserHierarchyViewDto`** — [`src/user/dto/user-hierarchy-view.dto.ts:5`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-hierarchy-view.dto.ts#L5)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `email` | `string` | Yes | `IsNotEmpty({ message: "Email is required" })`, `IsString({ message: "Email must be a string" })`, `IsEmail({}, { message: "Please provide a valid email address" })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/forgot-password`

- **Handler:** `UserController.forgotPassword()` — [`src/user/user.controller.ts:256`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L256)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** `new ValidationPipe({ transform: true })`
- **Delegates to:** `userService.forgotPassword()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`ForgotPasswordDto`** — [`src/user/dto/passwordReset.dto.ts:32`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/passwordReset.dto.ts#L32)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `newPassword` | `string` | Yes | `IsString`, `IsNotEmpty` |
| `token` | `string` | Yes | `IsString`, `IsNotEmpty` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/reset-password`

- **Handler:** `UserController.resetUserPassword()` — [`src/user/user.controller.ts:269`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L269)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Validation pipes:** `new ValidationPipe({ transform: true })`
- **Delegates to:** `userService.resetUserPassword()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`ResetUserPasswordDto`** — [`src/user/dto/passwordReset.dto.ts:17`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/passwordReset.dto.ts#L17)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `userName` | `string` | Not validated | _none_ |
| `oldPassword` | `string` | Yes | `IsString`, `IsNotEmpty` |
| `newPassword` | `string` | Yes | `IsString`, `IsNotEmpty` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/set-password`

- **Handler:** `UserController.setUserPassword()` — [`src/user/user.controller.ts:291`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L291)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Validation pipes:** `new ValidationPipe({ transform: true })`
- **Delegates to:** `userService.setUserPassword()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`SetPasswordDto`** — [`src/user/dto/passwordReset.dto.ts:54`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/passwordReset.dto.ts#L54)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `newPassword` | `string` | Yes | `IsString`, `IsNotEmpty` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/check`

- **Handler:** `UserController.checkUser()` — [`src/user/user.controller.ts:310`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L310)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `userService.checkUser()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`ExistUserDto`** — [`src/user/dto/user-search.dto.ts:212`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-search.dto.ts#L212)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `firstName` | `string` | No | `Length(1, 50)` |
| `middleName` | `string` | No | `Length(0, 50)` |
| `lastName` | `string` | No | `Length(0, 50)` |
| `email` | `string` | No | `IsEmail` |
| `mobile` | `string` | No | `IsString({ message: 'Mobile number must be a string' })`, `Matches(/^[0-9]{10}$/, { message: 'Mobile number must be between 10 digits and contain o)` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/suggestUsername`

- **Handler:** `UserController.suggestUsername()` — [`src/user/user.controller.ts:324`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L324)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `userService.suggestUsername()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`SuggestUserDto`** — [`src/user/dto/user-search.dto.ts:198`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-search.dto.ts#L198)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `firstName` | `string` | Yes | `IsNotEmpty`, `Length(1, 50)` |
| `lastName` | `string` | Yes | `IsNotEmpty`, `Length(1, 50)` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `DELETE /user/v1/delete/:userId`

- **Handler:** `UserController.deleteUserById()` — [`src/user/user.controller.ts:339`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L339)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Path parameters:** `userId`
- **Delegates to:** `userService.deleteUserById()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `POST /user/v1/send-otp`

- **Handler:** `UserController.sendOtp()` — [`src/user/user.controller.ts:358`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L358)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** `new ValidationPipe({ transform: true })`
- **Delegates to:** `userService.sendOtp()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`OtpSendDTO`** — [`src/user/dto/otpSend.dto.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/otpSend.dto.ts#L4)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `mobile` | `string` | Yes | `IsString({ message: 'Mobile number must be a string.' })`, `IsMobilePhone(null)`, `Matches(/^\d{10}$/, { message: 'Mobile number must be exactly 10 digits.' })` |
| `reason` | `string` | Yes | `IsString({ message: 'Reason must be a string.' })`, `IsIn(['signup','login','forgot'], { message: 'Reason must be "signup,login or forgot")` |
| `captchaToken` | `string` | No | `IsString({ message: "captchaToken must be a string" })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/verify-otp`

- **Handler:** `UserController.verifyOtp()` — [`src/user/user.controller.ts:367`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L367)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** `new ValidationPipe({ transform: true })`
- **Delegates to:** `userService.verifyOtp()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`OtpVerifyDTO`** — [`src/user/dto/otpVerify.dto.ts:27`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/otpVerify.dto.ts#L27)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `mobile` | `string` | Yes | `ValidateIf(o => o.reason === 'signup')`, `IsString({ message: 'Mobile number must be a string.' })`, `Matches(/^\d{10}$/, { message: 'Mobile number must be exactly 10 digits.' })` |
| `otp` | `string` | Yes | `IsString({ message: 'OTP must be a string.' })`, `IsValidOtp` |
| `hash` | `string` | Yes | `IsString({ message: 'Hash must be a string.' })`, `Length(10, 256, { message: 'Hash must be between 10 and 256 characters long.' })` |
| `reason` | `string` | Yes | `IsString({ message: 'Reason must be a string.' })`, `IsIn(['signup', 'forgot'], { message: 'Reason must be either "signup" or "forgot".' })` |
| `username` | `string` | Yes | `ValidateIf(o => o.reason === 'forgot')`, `IsString({ message: 'Username must be a string.' })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/password-reset-otp`

- **Handler:** `UserController.sendPasswordResetOTP()` — [`src/user/user.controller.ts:376`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L376)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** `new ValidationPipe({ transform: true })`
- **Delegates to:** `userService.sendPasswordResetOTP()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`SendPasswordResetOTPDto`** — [`src/user/dto/passwordReset.dto.ts:46`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/passwordReset.dto.ts#L46)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `username` | `string` | Yes | `IsString`, `IsNotEmpty` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `GET /user/v1/presigned-url`

- **Handler:** `UserController.getPresignedUrl()` — [`src/user/user.controller.ts:388`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L388)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Query parameters:** `filename`: `string`, `foldername`: `string`, `fileType`: `string`
- **Delegates to:** `uploadS3Service.getPresignedUrl()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `POST /user/v1/district-user-count`

- **Handler:** `UserController.getDistrictWiseUserCount()` — [`src/user/user.controller.ts:404`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L404)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Validation pipes:** `new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`
- **Delegates to:** `userService.getDistrictWiseUserCount()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`DistrictUserCountDto`** — [`src/user/dto/district-user-count.dto.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/district-user-count.dto.ts#L4)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `role` | `string` | Yes | `IsString`, `IsNotEmpty` |
| `tenantId` | `string` | Yes | `IsUUID` |
| `stateId` | `string[]` | Yes | `IsArray`, `ArrayNotEmpty`, `IsString({ each: true })`, `IsNotEmpty({ each: true })`, `Matches(/^[0-9]+$/, { each: true, message: "each stateId must be numeric" })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/hierarchical-search`

- **Handler:** `UserController.getUsersByHierarchicalLocation()` — [`src/user/user.controller.ts:424`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.controller.ts#L424)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared required in Swagger); `academicyearid` (read in handler)
- **Validation pipes:** `new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`
- **Delegates to:** `userService.getUsersByHierarchicalLocation()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`HierarchicalLocationFiltersDto`** — [`src/user/dto/user-hierarchical-search.dto.ts:302`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-hierarchical-search.dto.ts#L302)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `limit` | `number` | Yes | `IsNumber`, `Min(1)`, `Max(100)` |
| `offset` | `number` | Yes | `IsNumber`, `Min(0)` |
| `filters` | `LocationFiltersDto` | Yes | `IsObject`, `ValidateNested`, `IsAtLeastOneFilter({ message: 'At least one location filter or role filter must be provided' })` |
| `sort` | `[string, string]` | Yes | `IsArray`, `ArrayMinSize(2, { message: 'Sort array must contain exactly 2 elements: [field, direction]' })`, `ArrayMaxSize(2, { message: 'Sort array must contain exactly 2 elements: [field, direction]' })`, `IsString({ each: true })`, `IsValidSortConfig({ message: 'Invalid sort configuration. Field must be one of: name, firstName, l)` |
| `role` | `string[]` | No | `IsArray`, `ArrayMaxSize(50, { message: 'Role array cannot contain more than 50 roles to prevent performa)`, `IsString({ each: true })`, `IsValidRoleNames({ message: 'All role names must be non-empty strings' })` |
| `customfields` | `string[]` | No | `IsArray`, `IsString({ each: true })`, `IsValidLocationFilter` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`LocationFiltersDto`** — [`src/user/dto/user-hierarchical-search.dto.ts:172`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-hierarchical-search.dto.ts#L172)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `state` | `string[]` | No | `IsArray`, `ArrayMaxSize(100, { message: 'State filter cannot contain more than 100 entries' })`, `IsString({ each: true })`, `IsValidLocationFilter` |
| `district` | `string[]` | No | `IsArray`, `ArrayMaxSize(500, { message: 'District filter cannot contain more than 500 entries' })`, `IsString({ each: true })`, `IsValidLocationFilter` |
| `block` | `string[]` | No | `IsArray`, `ArrayMaxSize(2000, { message: 'Block filter cannot contain more than 2000 entries' })`, `IsString({ each: true })`, `IsValidLocationFilter` |
| `village` | `string[]` | No | `IsArray`, `ArrayMaxSize(5000, { message: 'Village filter cannot contain more than 5000 entries' })`, `IsString({ each: true })`, `IsValidLocationFilter` |
| `center` | `string[]` | No | `IsArray`, `ArrayMaxSize(1000, { message: 'Center filter cannot contain more than 1000 entries' })`, `IsString({ each: true })`, `IsValidLocationFilter` |
| `batch` | `string[]` | No | `IsArray`, `ArrayMaxSize(1000, { message: 'Batch filter cannot contain more than 1000 entries' })`, `IsUUID(undefined, { each: true })` |
| `status` | `string[]` | No | `IsArray`, `ArrayMaxSize(3, { message: 'Status filter cannot contain more than 3 entries' })`, `IsString({ each: true })`, `IsIn(["active", "inactive", "archived"], { each: true, message: "Status must be one o)` |
| `name` | `string` | No | `IsString`, `IsNotEmpty({ message: 'Name search keyword cannot be empty' })` |
| `enrollmentId` | `string` | No | `IsString` |

