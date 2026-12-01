# API reference — sso

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `sso` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `SsoController` ([`src/sso/sso.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/sso/sso.controller.ts#L1))

## `POST /user/v1/sso/authenticate`

- **Handler:** `SsoController.authenticate()` — [`src/sso/sso.controller.ts:14`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/sso/sso.controller.ts#L14)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `ssoService.authenticate()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`SsoRequestDto`** — [`src/sso/dto/sso-request.dto.ts:5`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/sso/dto/sso-request.dto.ts#L5)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `accessToken` | `string` | Yes | `IsNotEmpty`, `IsString` |
| `userId` | `string` | Yes | `IsNotEmpty`, `IsString` |
| `tenantId` | `string` | No | `IsUUID(undefined, { message: 'Please enter valid Tenant UUID' })` |
| `roleId` | `string` | No | `IsUUID` |
| `roles` | `string` | No | `IsString` |
| `ssoProvider` | `string` | Yes | `IsNotEmpty`, `IsString` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

