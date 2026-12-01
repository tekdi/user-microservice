# API reference — cohortMembers

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `cohortMembers` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `CohortMembersController` ([`src/cohortMembers/cohortMembers.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/cohortMembers.controller.ts#L1))

## `POST /user/v1/cohortmember/create`

- **Handler:** `CohortMembersController.createCohortMembers()` — [`src/cohortMembers/cohortMembers.controller.ts:54`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/cohortMembers.controller.ts#L54)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Caller identity:** taken from the `Authorization` header via `@GetUserId`, which decodes the JWT **without verifying its signature** ([`src/common/decorators/getUserId.decorator.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/common/decorators/getUserId.decorator.ts#L4)). A Bearer token is therefore required even where no guard is applied. **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger); `deviceid` (read in handler; declared in Swagger); `academicyearid` (read in handler; declared in Swagger)
- **Validation pipes:** `new ValidationPipe({ transform: true })`
- **Delegates to:** `cohortMembersService.createCohortMembers()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`CohortMembersDto`** — [`src/cohortMembers/dto/cohortMembers.dto.ts:6`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/dto/cohortMembers.dto.ts#L6)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `tenantId` | `string` | Not validated | _none_ |
| `cohortMembershipId` | `string` | Not validated | _none_ |
| `createdAt` | `string` | Not validated | _none_ |
| `updatedAt` | `string` | Not validated | _none_ |
| `createdBy` | `string` | Not validated | _none_ |
| `updatedBy` | `string` | Not validated | _none_ |
| `cohortId` | `string` | Yes | `IsNotEmpty`, `IsUUID(undefined, { message: "Cohort Id must be a valid UUID" })` |
| `cohortAcademicYearId` | `string` | No | `IsUUID(undefined, { message: "cohortAcademicYearId Id must be a valid UUID" })` |
| `userId` | `string` | Yes | `IsNotEmpty`, `IsUUID(undefined, { message: "User Id must be a valid UUID" })` |
| `cohortMemberRole` | `string` | No | `IsString` |
| `status` | `MemberStatus` | No | `IsEnum(MemberStatus)` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `GET /user/v1/cohortmember/read/:cohortId`

- **Handler:** `CohortMembersController.getCohortMembers()` — [`src/cohortMembers/cohortMembers.controller.ts:104`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/cohortMembers.controller.ts#L104)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger); `academicyearid` (read in handler; declared in Swagger)
- **Path parameters:** `cohortId`
- **Query parameters:** `fieldvalue`: `string \| null`
- **Delegates to:** `cohortMembersService.getCohortMembers()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `POST /user/v1/cohortmember/list`

- **Handler:** `CohortMembersController.searchCohortMembers()` — [`src/cohortMembers/cohortMembers.controller.ts:145`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/cohortMembers.controller.ts#L145)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger); `academicyearid` (read in handler; declared in Swagger)
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `cohortMembersService.searchCohortMembers()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`CohortMembersSearchDto`** — [`src/cohortMembers/dto/cohortMembers-search.dto.ts:74`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/dto/cohortMembers-search.dto.ts#L74)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `limit` | `number` | Not validated | _none_ |
| `offset` | `number` | Not validated | _none_ |
| `filters` | `FiltersDto` | No | `ValidateNested` |
| `sort` | `[string, string]` | No | `IsArray`, `ArrayMinSize(2, { message: "Sort array must contain exactly two elements" })`, `ArrayMaxSize(2, { message: "Sort array must contain exactly two elements" })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`FiltersDto`** — [`src/cohortMembers/dto/cohortMembers-search.dto.ts:19`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/dto/cohortMembers-search.dto.ts#L19)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `cohortId` | `string` | No | `IsString`, `IsUUID`, `ValidateIf((o) => !o.userId)` |
| `userId` | `string` | No | `IsString`, `IsUUID`, `ValidateIf((o) => !o.cohortId)` |
| `role` | `string` | No | `IsString` |
| `firstName` | `string` | No | `IsString` |
| `middleName` | `string` | No | `IsString` |
| `lastName` | `string` | No | `IsString` |
| `name` | `string` | No | `IsString` |
| `status` | `string[]` | No | `IsArray` |
| `cohortMemberRole` | `string[]` | No | `IsArray`, `IsString({ each: true })` |

## `PUT /user/v1/cohortmember/update/:cohortmembershipid`

- **Handler:** `CohortMembersController.updateCohortMembers()` — [`src/cohortMembers/cohortMembers.controller.ts:188`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/cohortMembers.controller.ts#L188)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Caller identity:** taken from the `Authorization` header via `@GetUserId`, which decodes the JWT **without verifying its signature** ([`src/common/decorators/getUserId.decorator.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/common/decorators/getUserId.decorator.ts#L4)). A Bearer token is therefore required even where no guard is applied. **[Confirmed]**
- **Path parameters:** `cohortmembershipid`
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `cohortMembersService.updateCohortMembers()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`CohortMembersUpdateDto`** — [`src/cohortMembers/dto/cohortMember-update.dto.ts:12`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/dto/cohortMember-update.dto.ts#L12)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `tenantId` | `string` | Not validated | _none_ |
| `cohortMembershipId` | `string` | Not validated | _none_ |
| `createdAt` | `string` | No | _none_ |
| `updatedAt` | `string` | No | _none_ |
| `cohortId` | `string` | No | _none_ |
| `userId` | `string` | No | _none_ |
| `status` | `string` | No | `IsEnum(MemberStatus)` |
| `createdBy` | `string` | No | _none_ |
| `updatedBy` | `string` | No | _none_ |
| `statusReason` | `string` | No | `ValidateIf((o) => o.status === MemberStatus.DROPOUT)`, `IsString({ message: "Reason is mandatory while dropping out a member" })` |
| `customFields` | `FieldValuesOptionDto[]` | No | `ValidateNested({ each: true })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`FieldValuesOptionDto`** — [`src/user/dto/user-create.dto.ts:49`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-create.dto.ts#L49)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `fieldId` | `string` | Yes | `IsUUID(undefined, { message: "Field Id must be a valid UUID" })` |
| `value` | `string` | Not validated | _none_ |

## `DELETE /user/v1/cohortmember/delete/:id`

- **Handler:** `CohortMembersController.deleteCohortMember()` — [`src/cohortMembers/cohortMembers.controller.ts:223`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/cohortMembers.controller.ts#L223)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger)
- **Path parameters:** `id`
- **Delegates to:** `cohortMembersService.deleteCohortMemberById()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `POST /user/v1/cohortmember/bulkCreate`

- **Handler:** `CohortMembersController.createBulkCohortMembers()` — [`src/cohortMembers/cohortMembers.controller.ts:246`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/cohortMembers.controller.ts#L246)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Caller identity:** taken from the `Authorization` header via `@GetUserId`, which decodes the JWT **without verifying its signature** ([`src/common/decorators/getUserId.decorator.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/common/decorators/getUserId.decorator.ts#L4)). A Bearer token is therefore required even where no guard is applied. **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared required in Swagger); `academicyearid` (read in handler; declared required in Swagger)
- **Validation pipes:** `new ValidationPipe({ transform: true })`
- **Delegates to:** `cohortMembersService.createBulkCohortMembers()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`BulkCohortMember`** — [`src/cohortMembers/dto/bulkMember-create.dto.ts:15`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/dto/bulkMember-create.dto.ts#L15)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `userId` | `string[]` | Yes | `IsArray`, `ArrayNotEmpty`, `IsNotEmpty`, `IsUUID("4", { each: true })`, `ArrayMaxSize(1000)` |
| `cohortId` | `string[]` | No | `IsArray`, `ArrayNotEmpty`, `IsUUID("4", { each: true })`, `ArrayMaxSize(1000)` |
| `removeCohortId` | `string[]` | No | `IsArray`, `ArrayNotEmpty`, `IsUUID("4", { each: true })`, `ArrayMaxSize(1000)` |
| `cohortMemberRole` | `string` | No | `IsString` |
| `status` | `MemberStatus` | No | `IsEnum(MemberStatus)` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

