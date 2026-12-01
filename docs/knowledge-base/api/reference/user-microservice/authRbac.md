# API reference — authRbac

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `authRbac` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `AuthRbacController` ([`src/authRbac/authRbac.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/authRbac/authRbac.controller.ts#L1))

## `GET /user/v1/auth/rbac/token`

- **Handler:** `AuthRbacController.signInRbac()` — [`src/authRbac/authRbac.controller.ts:22`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/authRbac/authRbac.controller.ts#L22)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared required in Swagger)
- **Delegates to:** `authService.signInRbac()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

