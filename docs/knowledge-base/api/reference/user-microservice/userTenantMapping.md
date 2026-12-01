# API reference — userTenantMapping

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `userTenantMapping` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `AssignTenantController` ([`src/userTenantMapping/user-tenant-mapping.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/userTenantMapping/user-tenant-mapping.controller.ts#L1))

## `POST /user/v1/user-tenant`

- **Handler:** `AssignTenantController.createUserTenantMapping()` — [`src/userTenantMapping/user-tenant-mapping.controller.ts:51`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/userTenantMapping/user-tenant-mapping.controller.ts#L51)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `userTenantMappingService.userTenantMapping()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`UserTenantMappingDto`** — [`src/userTenantMapping/dto/user-tenant-mapping.dto.ts:5`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/userTenantMapping/dto/user-tenant-mapping.dto.ts#L5)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `userId` | `string` | Yes | `IsNotEmpty`, `IsUUID` |
| `tenantId` | `string` | Yes | `IsNotEmpty`, `IsUUID` |
| `roleId` | `string` | Yes | `IsNotEmpty`, `IsUUID` |
| `userTenantStatus` | `string` | No | `IsString({ message: "userTenantStatus must be a string" })`, `IsIn(["active", "inactive", "archived", "pending"], { message: "userTenantStatus must)` |
| `customField` | `Array<{ fieldId: string; value: any; }>` | No | `IsArray` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `GET /user/v1/user-tenant/:userId`

- **Handler:** `AssignTenantController.getUserTenantMappings()` — [`src/userTenantMapping/user-tenant-mapping.controller.ts:74`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/userTenantMapping/user-tenant-mapping.controller.ts#L74)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Path parameters:** `userId` (ParseUUIDPipe)
- **Query parameters:** `includeArchived`: `string`
- **Delegates to:** `userTenantMappingService.getUserTenantMappings()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `PATCH /user/v1/user-tenant/status`

- **Handler:** `AssignTenantController.updateAssignTenantStatus()` — [`src/userTenantMapping/user-tenant-mapping.controller.ts:102`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/userTenantMapping/user-tenant-mapping.controller.ts#L102)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Query parameters:** `userId`: `string`, `tenantId`: `string`
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `userTenantMappingService.updateAssignTenantStatus()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`UpdateAssignTenantStatusDto`** — [`src/userTenantMapping/dto/user-tenant-mapping.dto.ts:74`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/userTenantMapping/dto/user-tenant-mapping.dto.ts#L74)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `status` | `string` | Yes | `IsNotEmpty({ message: "Status is required" })`, `IsString({ message: "Status must be a string" })`, `IsIn(["active", "inactive", "archived", "pending"], { message: "Status must be one of)` |
| `reason` | `string` | No | `IsString({ message: "Reason must be a string" })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

