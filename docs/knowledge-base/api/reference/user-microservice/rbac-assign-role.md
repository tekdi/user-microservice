# API reference — rbac-assign-role

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `rbac-assign-role` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `AssignRoleController` ([`src/rbac/assign-role/assign-role.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-role/assign-role.controller.ts#L1))

## `POST /user/v1/rbac/usersRoles`

- **Handler:** `AssignRoleController.create()` — [`src/rbac/assign-role/assign-role.controller.ts:49`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-role/assign-role.controller.ts#L49)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `assignRoleService.createAssignRole()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`CreateAssignRoleDto`** — [`src/rbac/assign-role/dto/create-assign-role.dto.ts:5`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-role/dto/create-assign-role.dto.ts#L5)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `tenantId` | `string` | Yes | `IsUUID` |
| `userId` | `string` | Yes | `IsUUID` |
| `roleId` | `string[]` | Yes | `IsArray`, `IsUUID(undefined, { each: true })`, `IsNotEmpty({ each: true })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `GET /user/v1/rbac/usersRoles/:userId`

- **Handler:** `AssignRoleController.getRole()` — [`src/rbac/assign-role/assign-role.controller.ts:75`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-role/assign-role.controller.ts#L75)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (declared in Swagger)
- **Path parameters:** `userId`
- **Delegates to:** `assignRoleService.getAssignedRole()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `DELETE /user/v1/rbac/usersRoles/:userId`

- **Handler:** `AssignRoleController.deleteRole()` — [`src/rbac/assign-role/assign-role.controller.ts:92`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-role/assign-role.controller.ts#L92)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (declared in Swagger)
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `assignRoleService.deleteAssignedRole()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`DeleteAssignRoleDto`** — [`src/rbac/assign-role/dto/delete-assign-role.dto.ts:6`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-role/dto/delete-assign-role.dto.ts#L6)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `userId` | `string` | Not validated | _none_ |
| `tenantId` | `string` | Yes | `IsNotEmpty` |
| `roleId` | `string[]` | Yes | `IsArray`, `IsString({ each: true })` |
| `status` | `UserRoleMappingStatus` | Yes | `IsNotEmpty`, `IsEnum(UserRoleMappingStatus)` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `PATCH /user/v1/rbac/usersRoles/bulkUpdate`

- **Handler:** `AssignRoleController.bulkUpdateUserRoles()` — [`src/rbac/assign-role/assign-role.controller.ts:108`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-role/assign-role.controller.ts#L108)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Caller identity:** taken from the `Authorization` header via `@GetUserId`, which decodes the JWT **without verifying its signature** ([`src/common/decorators/getUserId.decorator.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/common/decorators/getUserId.decorator.ts#L4)). A Bearer token is therefore required even where no guard is applied. **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared required in Swagger)
- **Validation pipes:** `new ValidationPipe({ transform: true, whitelist: true })`
- **Delegates to:** `assignRoleService.bulkUpdateUserRoles()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`BulkAssignRoleDto`** — [`src/rbac/assign-role/dto/bulk-assign-role.dto.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-role/dto/bulk-assign-role.dto.ts#L4)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `userIds` | `string[]` | Yes | `IsArray`, `IsUUID("4", { each: true })`, `IsNotEmpty` |
| `roleId` | `string` | Yes | `IsUUID`, `IsNotEmpty` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

