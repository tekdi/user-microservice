# API reference — tenant

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `tenant` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `TenantController` ([`src/tenant/tenant.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/tenant.controller.ts#L1))

## `GET /user/v1/tenant/read`

- **Handler:** `TenantController.getTenants()` — [`src/tenant/tenant.controller.ts:22`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/tenant.controller.ts#L22)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** `ValidationPipe`
- **Delegates to:** `tenantService.getTenants()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `POST /user/v1/tenant/search`

- **Handler:** `TenantController.searchTenants()` — [`src/tenant/tenant.controller.ts:37`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/tenant.controller.ts#L37)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** `new ValidationPipe({ transform: true, whitelist: true })`
- **Delegates to:** `tenantService.searchTenants()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`TenantSearchDTO`** — [`src/tenant/dto/tenant-search.dto.ts:79`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/dto/tenant-search.dto.ts#L79)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `limit` | `number` | Yes | `IsNumber`, `Min(1)`, `Max(200)` |
| `offset` | `number` | Yes | `IsNumber`, `Min(0)`, `Max(200)` |
| `filters` | `TenantFilters` | No | `IsObject`, `IsNotEmpty({ each: true })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`TenantFilters`** — [`src/tenant/dto/tenant-search.dto.ts:18`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/dto/tenant-search.dto.ts#L18)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `tenantId` | `string` | No | `IsString`, `IsUUID` |
| `name` | `string` | No | `IsString` |
| `type` | `string` | No | `IsString` |
| `domain` | `string` | No | `IsString` |
| `status` | `TenantStatus[]` | No | `IsArray`, `ArrayNotEmpty`, `IsIn([TenantStatus.ACTIVE, TenantStatus.INACTIVE, TenantStatus.ARCHIVED], { each: tru)`, `IsNotEmpty({ each: true })` |
| `createdBy` | `string` | No | `IsString`, `IsUUID` |
| `updatedBy` | `string` | No | `IsString`, `IsUUID` |
| `programHead` | `string` | No | `IsString` |
| `parentId` | `string` | No | `IsString`, `IsUUID` |

## `POST /user/v1/tenant/create`

- **Handler:** `TenantController.createTenants()` — [`src/tenant/tenant.controller.ts:51`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/tenant.controller.ts#L51)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Caller identity:** taken from the `Authorization` header via `@GetUserId`, which decodes the JWT **without verifying its signature** ([`src/common/decorators/getUserId.decorator.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/common/decorators/getUserId.decorator.ts#L4)). A Bearer token is therefore required even where no guard is applied. **[Confirmed]**
- **File upload:** `FilesInterceptor('programImages', 10)` (multipart/form-data)
- **Validation pipes:** `ValidationPipe`
- **Delegates to:** `filesUploadService.saveFile()`, `tenantService.createTenants()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`TenantCreateDto`** — [`src/tenant/dto/tenant-create.dto.ts:5`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/dto/tenant-create.dto.ts#L5)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `tenantId` | `string` | Not validated | _none_ |
| `createdAt` | `string` | Not validated | _none_ |
| `updatedAt` | `string` | Not validated | _none_ |
| `createdBy` | `string` | Not validated | _none_ |
| `updatedBy` | `string` | Not validated | _none_ |
| `name` | `string` | Yes | `IsString`, `IsNotEmpty` |
| `type` | `string` | No | `IsString` |
| `domain` | `string` | No | `IsString` |
| `params` | `object` | No | _none_ |
| `contentFilter` | `object` | No | _none_ |
| `programImages` | `string[]` | No | `IsArray`, `IsString({ each: true })` |
| `description` | `string` | Yes | `IsString`, `IsNotEmpty` |
| `programHead` | `string` | Yes | `IsString`, `IsNotEmpty` |
| `parentId` | `string` | No | `IsString`, `IsUUID` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `PATCH /user/v1/tenant/update/:id`

- **Handler:** `TenantController.updateTenants()` — [`src/tenant/tenant.controller.ts:77`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/tenant.controller.ts#L77)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Caller identity:** taken from the `Authorization` header via `@GetUserId`, which decodes the JWT **without verifying its signature** ([`src/common/decorators/getUserId.decorator.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/common/decorators/getUserId.decorator.ts#L4)). A Bearer token is therefore required even where no guard is applied. **[Confirmed]**
- **Path parameters:** `id` (new ParseUUIDPipe())
- **File upload:** `FilesInterceptor('programImages', 10)` (multipart/form-data)
- **Validation pipes:** `ValidationPipe`
- **Delegates to:** `filesUploadService.saveFile()`, `tenantService.updateTenants()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`TenantUpdateDto`** — [`src/tenant/dto/tenant-update.dto.ts:6`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/dto/tenant-update.dto.ts#L6)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `name` | `string` | No | `IsString` |
| `type` | `string` | No | `IsString` |
| `domain` | `string` | No | `IsString` |
| `params` | `object` | No | _none_ |
| `contentFilter` | `object` | No | _none_ |
| `programImages` | `string[]` | No | _none_ |
| `description` | `string` | No | `IsString` |
| `status` | `TenantStatus` | No | `IsString`, `IsIn([TenantStatus.ACTIVE, TenantStatus.INACTIVE, TenantStatus.ARCHIVED])` |
| `createdBy` | `string` | No | `IsString` |
| `updatedBy` | `string` | Not validated | _none_ |
| `programHead` | `string` | No | `IsString` |
| `parentId` | `string` | No | `IsString`, `IsUUID` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `DELETE /user/v1/tenant/delete`

- **Handler:** `TenantController.deleteTenants()` — [`src/tenant/tenant.controller.ts:138`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/tenant.controller.ts#L138)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Caller identity:** taken from the `Authorization` header via `@GetUserId`, which decodes the JWT **without verifying its signature** ([`src/common/decorators/getUserId.decorator.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/common/decorators/getUserId.decorator.ts#L4)). A Bearer token is therefore required even where no guard is applied. **[Confirmed]**
- **Path parameters:** `id` (new ParseUUIDPipe())
- **Validation pipes:** `ValidationPipe`
- **Delegates to:** `tenantService.deleteTenants()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

