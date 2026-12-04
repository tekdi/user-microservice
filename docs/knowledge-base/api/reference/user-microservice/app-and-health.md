# API reference — app-and-health

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `app-and-health` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `AppController` ([`src/app.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/app.controller.ts#L1)), `HealthController` ([`src/health.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/health.controller.ts#L1))

## `GET /user/v1`

- **Handler:** `AppController.getHello()` — [`src/app.controller.ts:18`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/app.controller.ts#L18)
- **Authentication:** Keycloak JWT + RBAC token — guards: `RbacAuthGuard`, `JwtAuthGuard` **[Confirmed]**
- **Headers:** `rbac_token` (declared in Swagger)
- **Delegates to:** `appService.getHello()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `GET /user/v1/files/:fileName`

- **Handler:** `AppController.seeUploadedFile()` — [`src/app.controller.ts:28`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/app.controller.ts#L28)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Path parameters:** `fileName`
- **Delegates to:** _no service call — see handler body_
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `GET /health`

- **Handler:** `HealthController.getHealth()` — [`src/health.controller.ts:13`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/health.controller.ts#L13)
- **Authentication:** None in this service **[Confirmed]**
- **Delegates to:** `dataSource.query()`, `cacheHealth.check()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

