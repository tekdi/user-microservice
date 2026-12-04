# API reference — permissionRbac-rolePermissionMapping

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `permissionRbac-rolePermissionMapping` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `RolePermissionMappingController` ([`src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts#L1))

## `POST /user/v1/role-permission/create`

- **Handler:** `RolePermissionMappingController.createPermission()` — [`src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts:12`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts#L12)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `rolePermissionService.createPermission()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`RolePermissionCreateDto`** — [`src/permissionRbac/rolePermissionMapping/dto/role-permission-create-dto.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/permissionRbac/rolePermissionMapping/dto/role-permission-create-dto.ts#L1)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `roleTitle` | `string` | Not validated | _none_ |
| `module` | `string` | Not validated | _none_ |
| `apiPath` | `string` | Not validated | _none_ |
| `requestType` | `string` | Not validated | _none_ |
| `rolePermissionId` | `string` | No | _none_ |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/role-permission/get`

- **Handler:** `RolePermissionMappingController.getPermission()` — [`src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts:25`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts#L25)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `rolePermissionService.getPermission()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

Body typed as `string` — no DTO class, so no validation rules are declared.

## `POST /user/v1/role-permission/update`

- **Handler:** `RolePermissionMappingController.updatePermission()` — [`src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts:38`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts#L38)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `rolePermissionService.updatePermission()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`RolePermissionCreateDto`** — [`src/permissionRbac/rolePermissionMapping/dto/role-permission-create-dto.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/permissionRbac/rolePermissionMapping/dto/role-permission-create-dto.ts#L1)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `roleTitle` | `string` | Not validated | _none_ |
| `module` | `string` | Not validated | _none_ |
| `apiPath` | `string` | Not validated | _none_ |
| `requestType` | `string` | Not validated | _none_ |
| `rolePermissionId` | `string` | No | _none_ |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `DELETE /user/v1/role-permission/delete`

- **Handler:** `RolePermissionMappingController.deletePermission()` — [`src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts:50`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/permissionRbac/rolePermissionMapping/role-permission-mapping.controller.ts#L50)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `rolePermissionService.deletePermission()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

Body typed as `string` — no DTO class, so no validation rules are declared.

