# Authentication and authorization

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Explains every authentication and authorization mechanism in the user-microservice, what each one actually protects, and the gaps visible in code.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Summary

| Mechanism | Type | Where defined | What it protects in this service |
|---|---|---|---|
| `JwtAuthGuard` (`jwt-keycloak`) | Verifies Keycloak access token (RS256) from `Authorization: Bearer`, signature checked against `KEYCLOAK_REALM_RSA_PUBLIC_KEY`, expiry enforced | `src/common/guards/keycloak.guard.ts`, `keycloak.strategy.ts` | 52 of 96 endpoints — see [api-inventory](../api/api-inventory.md) **[Confirmed]** |
| `RbacAuthGuard` (`jwt-rbac`) | Verifies HS256 RBAC token from header `rbac_token` with `RBAC_JWT_SECRET`; checks `iss`/`aud` and that the token's `privileges` include every privilege in `@Permissions(...)` | `src/common/guards/rbac.guard.ts`, `rbac.strategy.ts` | **Only `GET /user/v1`** (`app.controller.ts:18-19`), which has no `@Permissions`, so the guard short-circuits **[Confirmed]** |
| `PermissionMiddleware` | Path + role lookup in `RolePermission` table | `src/middleware/permission.middleware.ts` | **Nothing — never registered** (imported in `app.module.ts:28`, not applied in `configure()`) **[Confirmed]** |
| `LoginThrottlerGuard` | 5 requests / 60 s per IP; bypass with `x-internal-secret` | `src/auth/login-throttler.guard.ts`, `auth.module.ts:33-39` | `POST /auth/login` **[Confirmed]** |
| CAPTCHA | Google reCAPTCHA verification | `src/common/services/captcha.service.ts` | `POST /auth/login`, `POST /send-otp` **[Confirmed]** |
| In-service role gate | Requires a verified token when registering non-learner roles | `user.service.ts:1859-1912` | `POST /create` **[Confirmed]** |
| `@GetUserId` | **Decodes** the JWT (`jwt-decode`) to read `sub`. **No signature verification.** | `src/common/decorators/getUserId.decorator.ts` | Supplies `createdBy`/`updatedBy`; on unguarded routes (tenant create/update/delete, form create, cohort-academic-year create) it is the only "auth" **[Confirmed]** |
| `@GetTenantId` | Requires a UUID `tenantid` header (400 otherwise); no membership check | `src/common/decorators/getTenantId.decorator.ts` | `POST /users-hierarchy-view` **[Confirmed]** |

## Authentication flow

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant UMS as user-microservice
    participant KC as Keycloak
    C->>UMS: POST /auth/login (username, password, captchaToken)
    UMS->>KC: password grant
    KC-->>UMS: access_token (RS256), refresh_token
    UMS-->>C: tokens
    C->>UMS: Any guarded API, Authorization: Bearer access_token
    UMS->>UMS: JwtAuthGuard verifies signature + expiry locally (no Keycloak call)
    Note over UMS: req.user = {userId: sub, name, username: preferred_username}
    opt services that use RBAC tokens
        C->>UMS: GET /auth/rbac/token (Bearer + tenantid)
        UMS-->>C: rbac_token (HS256: roles, privileges, tenantId)
    end
```

Token verification is **local**: revocation in Keycloak (for example logout or a disabled user) takes effect only when the access token expires **[Inferred]**.

## Authorization: what the code does and does not do

**Tenant isolation [Inferred from code].** Most handlers read `tenantid` from a header and filter by it, but nothing checks that the caller belongs to that tenant. A valid token holder can pass any tenant ID.

**Role/privilege enforcement [Confirmed].** No business endpoint uses `@Permissions` or `RbacAuthGuard`, and `PermissionMiddleware` is inactive. Inside this service, therefore:
- any authenticated user can update or delete any user (`PATCH /update/:userid`, `DELETE /delete/:userId`)
- any authenticated user can create or delete roles and privileges, assign roles, and change user–tenant status
- several administrative endpoints need no token at all (tenant CRUD, role-permission CRUD, locations, automatic-member, cron triggers, `fields/update`)

**Possible compensating control [Needs confirmation].** `src/constants/routeconfig.js` maps `/interface/v1/...` routes to this service, which suggests an interface/gateway layer. If that gateway enforces authentication and privileges, the gaps above may be mitigated in deployed environments. This is the most important question for reviewers.

**`RbacJwtStrategy` details [Confirmed]** (`rbac.strategy.ts:22-46`):
- A token whose `userData.roles` contains `"admin"` is accepted **before** the issuer/audience check (the signature is still verified).
- `payload.userData.privileges` is read without a null check, so a token without `userData` causes a `TypeError` (500, not 401).

## Unauthenticated endpoints in this service (44, counting `/auth/login` and `/health`)

| Category | Endpoints | Intentional? |
|---|---|---|
| Login and recovery | `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/public-key`, `/send-otp`, `/verify-otp`, `/password-reset-otp`, `/password-reset-link`, `/forgot-password` | Likely intentional **[Inferred]** |
| Registration helpers | `/create` (learners), `/check`, `/suggestUsername`, `/sso/authenticate`, `/form/read`, `/fields/search`, `/fields/options/read`, `/fields/formFields`, `/tenant/read`, `/tenant/search` | Plausibly intentional for sign-up forms **[Needs confirmation]** |
| Administrative or write operations | `/tenant/create`, `/tenant/update/:id`, `/tenant/delete`, `/role-permission/*` (4), `/locations*` (5), `/automaticMember*` (5), `/fields/update/:fieldId`, `/form/create`, `/cohort-academic-year/create`, `/cron/*` (2) | **[Needs confirmation]** — high impact if exposed |
| Files | `GET /presigned-url` (24-hour S3 upload URL, any content type, no size limit), `GET /files/:fileName` | **[Needs confirmation]** |
| Infrastructure | `/health` | Intentional |

## Secrets and keys involved (names only)

`KEYCLOAK_REALM_RSA_PUBLIC_KEY`, `KEYCLOAK_CLIENT_ID`, `KEYCLOAK_CLIENT_SECRET`, `KEYCLOAK_USERNAME`, `KEYCLOAK_PASSWORD` (admin), `RBAC_JWT_SECRET` (also signs password-reset tokens), `ISSUER`, `AUDIENCE`, `INTERNAL_SERVICE_SECRET`, `RECAPTCHA_SECRET_KEY`, `PASSWORD_ENCRYPTION_PRIVATE_KEY` / `PASSWORD_ENCRYPTION_PUBLIC_KEY` / `PASSWORD_ENCRYPTION_KEY_ID`, `SMS_KEY` (OTP HMAC). See [configuration](../services/user-microservice/configuration.md).
