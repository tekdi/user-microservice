# API reference — rbac-assign-privilege

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `rbac-assign-privilege` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `AssignPrivilegeController` ([`src/rbac/assign-privilege/assign-privilege.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-privilege/assign-privilege.controller.ts#L1))

## `POST /user/v1/assignprivilege`

- **Handler:** `AssignPrivilegeController.create()` — [`src/rbac/assign-privilege/assign-privilege.controller.ts:38`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-privilege/assign-privilege.controller.ts#L38)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (declared in Swagger)
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** _no service call — see handler body_
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`CreatePrivilegeRoleDto`** — [`src/rbac/assign-privilege/dto/create-assign-privilege.dto.ts:5`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-privilege/dto/create-assign-privilege.dto.ts#L5)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `privilegeId` | `string[]` | Not validated | _none_ |
| `roleId` | `string` | Yes | `IsUUID`, `IsNotEmpty` |
| `deleteOld` | `boolean` | Yes | `IsNotEmpty` |
| `tenantId` | `string` | Yes | `IsNotEmpty` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `GET /user/v1/assignprivilege/:roleid`

- **Handler:** `AssignPrivilegeController.getRole()` — [`src/rbac/assign-privilege/assign-privilege.controller.ts:56`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-privilege/assign-privilege.controller.ts#L56)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (declared in Swagger)
- **Path parameters:** `roleid`
- **Delegates to:** _no service call — see handler body_
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

