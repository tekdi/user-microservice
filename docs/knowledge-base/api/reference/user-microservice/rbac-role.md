# API reference — rbac-role

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `rbac-role` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `RoleController` ([`src/rbac/role/role.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/role.controller.ts#L1))

## `GET /user/v1/rbac/roles/read/:id`

- **Handler:** `RoleController.getRole()` — [`src/rbac/role/role.controller.ts:45`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/role.controller.ts#L45)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (declared in Swagger)
- **Path parameters:** `id` (ParseUUIDPipe)
- **Delegates to:** `roleService.getRole()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `POST /user/v1/rbac/roles/create`

- **Handler:** `RoleController.createRole()` — [`src/rbac/role/role.controller.ts:62`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/role.controller.ts#L62)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (declared in Swagger)
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `roleService.createRole()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`CreateRolesDto`** — [`src/rbac/role/dto/role.dto.ts:42`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/dto/role.dto.ts#L42)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `tenantId` | `string` | No | _none_ |
| `roles` | `RoleDto[]` | Unclear (only `@ValidateNested`) | `ValidateNested({ each: true })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`RoleDto`** — [`src/rbac/role/dto/role.dto.ts:9`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/dto/role.dto.ts#L9)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `roleId` | `string` | Not validated | _none_ |
| `title` | `string` | Yes | `IsNotEmpty` |
| `code` | `string` | Not validated | _none_ |
| `createdAt` | `Date` | Not validated | _none_ |
| `updatedAt` | `Date` | Not validated | _none_ |
| `createdBy` | `string` | Not validated | _none_ |
| `updatedBy` | `string` | Not validated | _none_ |

## `PUT /user/v1/rbac/roles/update/:id`

- **Handler:** `RoleController.updateRole()` — [`src/rbac/role/role.controller.ts:80`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/role.controller.ts#L80)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (declared in Swagger)
- **Path parameters:** `id`
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `roleService.updateRole()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`RoleDto`** — [`src/rbac/role/dto/role.dto.ts:9`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/dto/role.dto.ts#L9)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `roleId` | `string` | Not validated | _none_ |
| `title` | `string` | Yes | `IsNotEmpty` |
| `code` | `string` | Not validated | _none_ |
| `createdAt` | `Date` | Not validated | _none_ |
| `updatedAt` | `Date` | Not validated | _none_ |
| `createdBy` | `string` | Not validated | _none_ |
| `updatedBy` | `string` | Not validated | _none_ |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/rbac/roles/list/roles`

- **Handler:** `RoleController.searchRole()` — [`src/rbac/role/role.controller.ts:98`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/role.controller.ts#L98)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger)
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `roleService.searchRole()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`RoleSearchDto`** — [`src/rbac/role/dto/role-search.dto.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/dto/role-search.dto.ts#L4)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `limit` | `string` | Yes | `IsNumberString` |
| `page` | `number` | Not validated | _none_ |
| `filters` | `object` | Not validated | _none_ |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `DELETE /user/v1/rbac/roles/delete/:roleId`

- **Handler:** `RoleController.deleteRole()` — [`src/rbac/role/role.controller.ts:119`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/role.controller.ts#L119)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (declared in Swagger)
- **Path parameters:** `roleId`
- **Delegates to:** `roleService.deleteRole()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

