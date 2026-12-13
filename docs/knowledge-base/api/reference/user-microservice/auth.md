# API reference — auth

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `auth` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `AuthController` ([`src/auth/auth.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/auth/auth.controller.ts#L1))

## `POST /user/v1/auth/login`

- **Handler:** `AuthController.login()` — [`src/auth/auth.controller.ts:46`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/auth/auth.controller.ts#L46)
- **Authentication:** None (rate-limited) — guards: `LoginThrottlerGuard` **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** `ValidationPipe`
- **Delegates to:** `authService.login()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`AuthDto`** — [`src/auth/dto/auth-dto.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/auth/dto/auth-dto.ts#L4)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `username` | `string` | Yes | `IsString`, `IsNotEmpty` |
| `password` | `string` | Yes | `IsString`, `IsNotEmpty` |
| `captchaToken` | `string` | No | `IsString({ message: "captchaToken must be a string" })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `GET /user/v1/auth`

- **Handler:** `AuthController.getUserByAuth()` — [`src/auth/auth.controller.ts:57`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/auth/auth.controller.ts#L57)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (read in handler)
- **Delegates to:** `authService.getUserByAuth()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `POST /user/v1/auth/refresh`

- **Handler:** `AuthController.refreshToken()` — [`src/auth/auth.controller.ts:71`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/auth/auth.controller.ts#L71)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** `ValidationPipe`
- **Delegates to:** `authService.refreshToken()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`RefreshTokenRequestBody`** — [`src/auth/dto/auth-dto.ts:35`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/auth/dto/auth-dto.ts#L35)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `refresh_token` | `string` | Yes | `IsString`, `IsNotEmpty` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/auth/logout`

- **Handler:** `AuthController.logout()` — [`src/auth/auth.controller.ts:85`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/auth/auth.controller.ts#L85)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** `ValidationPipe`
- **Delegates to:** `authService.logout()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`LogoutRequestBody`** — [`src/auth/dto/auth-dto.ts:49`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/auth/dto/auth-dto.ts#L49)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `refresh_token` | `string` | Yes | `IsString`, `IsNotEmpty` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `GET /user/v1/auth/public-key`

- **Handler:** `AuthController.getPublicKey()` — [`src/auth/auth.controller.ts:96`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/auth/auth.controller.ts#L96)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Delegates to:** `passwordEncryptionService.getKeyId()`, `passwordEncryptionService.getPublicKey()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

