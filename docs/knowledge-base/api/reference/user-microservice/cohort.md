# API reference — cohort

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `cohort` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `CohortController` ([`src/cohort/cohort.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L1))

## `GET /user/v1/cohort/cohortHierarchy/:cohortId`

- **Handler:** `CohortController.getCohortsDetails()` — [`src/cohort/cohort.controller.ts:61`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L61)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `academicyearid` (read in handler)
- **Path parameters:** `cohortId`
- **Query parameters:** `children`: `string`, `customField`: `string`
- **Delegates to:** `cohortService.getCohortsDetails()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `POST /user/v1/cohort/create`

- **Handler:** `CohortController.createCohort()` — [`src/cohort/cohort.controller.ts:90`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L90)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Caller identity:** taken from the `Authorization` header via `@GetUserId`, which decodes the JWT **without verifying its signature** ([`src/common/decorators/getUserId.decorator.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/common/decorators/getUserId.decorator.ts#L4)). A Bearer token is therefore required even where no guard is applied. **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger); `academicyearid` (read in handler; declared in Swagger)
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `cohortService.createCohort()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`CohortCreateDto`** — [`src/cohort/dto/cohort-create.dto.ts:13`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/dto/cohort-create.dto.ts#L13)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `cohortId` | `string` | Not validated | _none_ |
| `tenantId` | `string` | Not validated | _none_ |
| `academicYearId` | `string` | Not validated | _none_ |
| `createdAt` | `string` | Not validated | _none_ |
| `updatedAt` | `string` | Not validated | _none_ |
| `programId` | `string` | Not validated | _none_ |
| `parentId` | `string` | Not validated | _none_ |
| `referenceId` | `string` | Not validated | _none_ |
| `name` | `string` | Yes | `IsNotEmpty` |
| `type` | `string` | Yes | `IsNotEmpty` |
| `status` | `string` | No | `IsEnum(["active", "archived", "inactive", "pending"], { message: "Status must be one of)` |
| `attendanceCaptureImage` | `boolean` | Not validated | _none_ |
| `image` | `string[]` | No | `IsArray`, `IsString({ each: true })` |
| `metadata` | `string` | No | `IsString` |
| `createdBy` | `string` | Not validated | _none_ |
| `updatedBy` | `string` | Not validated | _none_ |
| `customFields` | `FieldValuesOptionDto[]` | Unclear (only `@ValidateNested`) | `ValidateNested({ each: true })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`FieldValuesOptionDto`** — [`src/user/dto/user-create.dto.ts:49`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-create.dto.ts#L49)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `fieldId` | `string` | Yes | `IsUUID(undefined, { message: "Field Id must be a valid UUID" })` |
| `value` | `string` | Not validated | _none_ |

## `POST /user/v1/cohort/search`

- **Handler:** `CohortController.searchCohort()` — [`src/cohort/cohort.controller.ts:133`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L133)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger); `academicyearid` (read in handler; declared in Swagger)
- **Validation pipes:** `new ValidationPipe({ transform: true, whitelist: true })`
- **Delegates to:** `cohortService.searchCohort()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`CohortSearchDto`** — [`src/cohort/dto/cohort-search.dto.ts:151`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/dto/cohort-search.dto.ts#L151)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `limit` | `number` | Yes | `IsNumber` |
| `offset` | `number` | Yes | `IsNumber` |
| `filters` | `filtersProperty` | Yes | `IsObject`, `ValidateNested` |
| `sort` | `[string, string]` | No | `IsArray`, `ArrayMinSize(2)`, `ArrayMaxSize(2)` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`filtersProperty`** — [`src/cohort/dto/cohort-search.dto.ts:18`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/dto/cohort-search.dto.ts#L18)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `userId` | `string` | No | `IsUUID` |
| `cohortId` | `string[]` | No | _none_ |
| `academicYearId` | `string` | No | _none_ |
| `name` | `string` | No | `IsString` |
| `parentId` | `string[]` | No | `IsArray` |
| `type` | `string` | No | `IsString` |
| `status` | `string[]` | No | `IsArray` |
| `state` | `string[]` | No | `IsArray` |
| `district` | `string[]` | No | `IsArray` |
| `block` | `string[]` | No | `IsArray` |
| `village` | `string[]` | No | `IsArray` |
| `customFieldsName` | `{}` | No | `IsObject` |

## `PUT /user/v1/cohort/update/:cohortId`

- **Handler:** `CohortController.updateCohort()` — [`src/cohort/cohort.controller.ts:167`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L167)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Caller identity:** taken from the `Authorization` header via `@GetUserId`, which decodes the JWT **without verifying its signature** ([`src/common/decorators/getUserId.decorator.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/common/decorators/getUserId.decorator.ts#L4)). A Bearer token is therefore required even where no guard is applied. **[Confirmed]**
- **Path parameters:** `cohortId`
- **File upload:** `FileInterceptor("image", { storage: diskStorage({ destination: process.env.IMAGEPATH, filename: editFileName, }), fileFilter: imageFileFilter, })` (multipart/form-data)
- **Validation pipes:** `new ValidationPipe({ transform: true })`
- **Delegates to:** `cohortService.updateCohort()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`CohortUpdateDto`** — [`src/cohort/dto/cohort-update.dto.ts:12`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/dto/cohort-update.dto.ts#L12)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `cohortId` | `string` | Not validated | _none_ |
| `tenantId` | `string` | Not validated | _none_ |
| `createdAt` | `string` | Not validated | _none_ |
| `updatedAt` | `string` | Not validated | _none_ |
| `programId` | `string` | Not validated | _none_ |
| `parentId` | `string` | Not validated | _none_ |
| `referenceId` | `string` | Not validated | _none_ |
| `name` | `string` | Not validated | _none_ |
| `type` | `string` | Not validated | _none_ |
| `status` | `string` | No | `IsEnum(["active", "archived", "inactive"], { message: "Status must be one of: active, a)` |
| `attendanceCaptureImage` | `boolean` | Not validated | _none_ |
| `metadata` | `string` | Not validated | _none_ |
| `createdBy` | `string` | Not validated | _none_ |
| `updatedBy` | `string` | Not validated | _none_ |
| `customFields` | `FieldValuesOptionDto[]` | Unclear (only `@ValidateNested`) | `ValidateNested({ each: true })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`FieldValuesOptionDto`** — [`src/user/dto/user-create.dto.ts:49`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/dto/user-create.dto.ts#L49)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `fieldId` | `string` | Yes | `IsUUID(undefined, { message: "Field Id must be a valid UUID" })` |
| `value` | `string` | Not validated | _none_ |

## `PATCH /user/v1/cohort/updateStatus`

- **Handler:** `CohortController.updateCohortStatuses()` — [`src/cohort/cohort.controller.ts:196`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L196)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Caller identity:** taken from the `Authorization` header via `@GetUserId`, which decodes the JWT **without verifying its signature** ([`src/common/decorators/getUserId.decorator.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/common/decorators/getUserId.decorator.ts#L4)). A Bearer token is therefore required even where no guard is applied. **[Confirmed]**
- **Validation pipes:** `new ValidationPipe({ transform: true, whitelist: true })`
- **Delegates to:** `cohortService.updateCohortStatuses()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`CohortStatusUpdateDto`** — [`src/cohort/dto/cohort-status-update.dto.ts:11`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/dto/cohort-status-update.dto.ts#L11)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `cohortIds` | `string[]` | Yes | `IsArray`, `IsUUID("4", { each: true })`, `IsNotEmpty` |
| `status` | `CohortStatus` | Yes | `IsEnum(CohortStatus, { message: "Status must be one of: active, inactive, archived, pen)`, `IsNotEmpty` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `DELETE /user/v1/cohort/delete/:cohortId`

- **Handler:** `CohortController.updateCohortStatus()` — [`src/cohort/cohort.controller.ts:218`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L218)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Caller identity:** taken from the `Authorization` header via `@GetUserId`, which decodes the JWT **without verifying its signature** ([`src/common/decorators/getUserId.decorator.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/common/decorators/getUserId.decorator.ts#L4)). A Bearer token is therefore required even where no guard is applied. **[Confirmed]**
- **Path parameters:** `cohortId`
- **Delegates to:** `cohortService.updateCohortStatus()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `GET /user/v1/cohort/mycohorts/:userId`

- **Handler:** `CohortController.getCohortsHierarachyData()` — [`src/cohort/cohort.controller.ts:233`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L233)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger); `academicyearid` (read in handler; declared in Swagger)
- **Path parameters:** `userId` (ParseUUIDPipe)
- **Query parameters:** `children`: `string`, `customField`: `string \| null`
- **Delegates to:** `cohortService.getCohortHierarchyData()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `POST /user/v1/cohort/geographical-hierarchy`

- **Handler:** `CohortController.getUserGeographicalHierarchy()` — [`src/cohort/cohort.controller.ts:273`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/cohort.controller.ts#L273)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `academicyearid` (read in handler; declared required in Swagger)
- **Validation pipes:** `new ValidationPipe({ transform: true, whitelist: true })`
- **Delegates to:** `cohortService.getUserGeographicalHierarchy()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`GeographicalHierarchySearchDto`** — [`src/cohort/dto/geographical-hierarchy-search.dto.ts:120`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/dto/geographical-hierarchy-search.dto.ts#L120)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `userId` | `string` | Yes | `IsUUID` |
| `filters` | `GeographicalHierarchyFiltersProperty` | No | `IsObject`, `ValidateNested` |
| `limit` | `number` | No | `IsNumber`, `Min(1)` |
| `offset` | `number` | No | `IsNumber`, `Min(0)` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`GeographicalHierarchyFiltersProperty`** — [`src/cohort/dto/geographical-hierarchy-search.dto.ts:14`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/dto/geographical-hierarchy-search.dto.ts#L14)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `parentId` | `string[]` | No | `IsArray` |
| `cohortId` | `string[]` | No | _none_ |
| `name` | `string` | No | `IsString` |
| `type` | `string` | No | `IsString` |
| `status` | `string[]` | No | `IsArray` |
| `state` | `string[]` | No | `IsArray` |
| `district` | `string[]` | No | `IsArray` |
| `block` | `string[]` | No | `IsArray` |
| `village` | `string[]` | No | `IsArray` |
| `customFieldsName` | `{}` | No | `IsObject` |

