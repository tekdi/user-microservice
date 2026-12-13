# API reference — rbac-privilege

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `rbac-privilege` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `PrivilegeController` ([`src/rbac/privilege/privilege.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/privilege/privilege.controller.ts#L1))

## `GET /user/v1/rbac/privileges`

- **Handler:** `PrivilegeController.getPrivilegebyRoleId()` — [`src/rbac/privilege/privilege.controller.ts:49`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/privilege/privilege.controller.ts#L49)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Query parameters:** `tenantId`: `string`, `roleId`: `string`
- **Delegates to:** `privilegeService.getPrivilegebyRoleId()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `GET /user/v1/rbac/privileges/:privilegeId`

- **Handler:** `PrivilegeController.getPrivilege()` — [`src/rbac/privilege/privilege.controller.ts:66`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/privilege/privilege.controller.ts#L66)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (declared in Swagger)
- **Path parameters:** `privilegeId`
- **Delegates to:** `privilegeService.getPrivilege()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `POST /user/v1/rbac/privileges/create`

- **Handler:** `PrivilegeController.createPrivilege()` — [`src/rbac/privilege/privilege.controller.ts:83`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/privilege/privilege.controller.ts#L83)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (declared in Swagger)
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `privilegeService.createPrivilege()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`CreatePrivilegesDto`** — [`src/rbac/privilege/dto/privilege.dto.ts:50`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/privilege/dto/privilege.dto.ts#L50)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `privileges` | `PrivilegeDto[]` | Unclear (only `@ValidateNested`) | `ValidateNested({ each: true })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`PrivilegeDto`** — [`src/rbac/privilege/dto/privilege.dto.ts:11`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/privilege/dto/privilege.dto.ts#L11)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `privilegeId` | `string` | Not validated | _none_ |
| `title` | `string` | Yes | `IsNotEmpty` |
| `code` | `string` | Yes | `IsNotEmpty` |
| `createdAt` | `Date` | Not validated | _none_ |
| `updatedAt` | `Date` | Not validated | _none_ |
| `createdBy` | `string` | Not validated | _none_ |
| `updatedBy` | `string` | Not validated | _none_ |

## `DELETE /user/v1/rbac/privileges/:privilegeId`

- **Handler:** `PrivilegeController.deleteRole()` — [`src/rbac/privilege/privilege.controller.ts:139`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/privilege/privilege.controller.ts#L139)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (declared in Swagger)
- **Path parameters:** `privilegeId` (ParseUUIDPipe)
- **Delegates to:** `privilegeService.deletePrivilege()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

