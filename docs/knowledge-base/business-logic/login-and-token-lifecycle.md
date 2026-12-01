# Workflow: login, token lifecycle and RBAC token

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** How users obtain, refresh and revoke tokens, how the profile-by-token endpoint works, and how the separate RBAC token is issued.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Endpoints

| Endpoint | Handler | Guard |
|---|---|---|
| `POST /user/v1/auth/login` | `AuthService.login()` `src/auth/auth.service.ts:39` | `LoginThrottlerGuard` (5 requests / 60 s per IP) |
| `POST /user/v1/auth/refresh` | `refreshToken()` `:145` | none |
| `POST /user/v1/auth/logout` | `logout()` `:170` | none |
| `GET /user/v1/auth` | `getUserByAuth()` `:94` | `JwtAuthGuard` |
| `GET /user/v1/auth/public-key` | returns the RSA public key and key id | none |
| `GET /user/v1/auth/rbac/token` | `AuthRbacService.signInRbac()` `src/authRbac/authRbac.service.ts:42` | `JwtAuthGuard` |

## Login sequence

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant A as AuthService
    participant G as reCAPTCHA
    participant KC as Keycloak
    C->>A: POST /auth/login {username, password, captchaToken}
    A->>G: verify captchaToken (skipped if CAPTCHA_ENABLED=false)
    alt captcha fails
        A-->>C: 400 "CAPTCHA verification failed"
    end
    A->>A: decryptIfEncrypted(password)
    A->>KC: POST realms/{realm}/protocol/openid-connect/token (grant_type=password)
    alt 401 from Keycloak
        A-->>C: 404 "Invalid username or password"
    else success
        A-->>C: 200 {access_token, refresh_token, expires_in, refresh_expires_in, token_type}
    end
```

Rules and observations:
- **CAPTCHA comes first**, and is on by default: any value other than `CAPTCHA_ENABLED=false` keeps it enabled (`captcha.service.ts:18-19`). A missing secret, Google error or network failure returns `false`, so the login fails closed **[Confirmed]**.
- **Rate limit:** 5 attempts per 60 s per IP (`auth.module.ts:33-39`). `trust proxy 1` makes `req.ip` the client IP behind one proxy (`main.ts:46`). Internal callers bypass the limit with header `x-internal-secret` equal to `INTERNAL_SERVICE_SECRET`, compared in constant time (`login-throttler.guard.ts`) **[Confirmed]**. The throttler uses its default in-memory storage, so limits are per pod **[Inferred]**.
- **Invalid credentials return HTTP 404**, not 401 (`auth.service.ts:79-80`) **[Confirmed]**. Clients must handle 404 as "wrong password".
- Keycloak client credentials come from `KEYCLOAK_CLIENT_ID` / `KEYCLOAK_CLIENT_SECRET` (`keycloak.service.ts:35-36`).

## Profile by token (`GET /auth`)

1. Decode the access token (already verified by `JwtAuthGuard`), read `preferred_username`.
2. `findUserDetails(null, username, tenantId)` using the `tenantid` header.
3. Update `Users.lastLogin = now()`.
4. Send the response, then publish `USER_LOGIN` to Kafka asynchronously (`auth.service.ts:94-143`) **[Confirmed]**.

## Refresh and logout

- Refresh: `grant_type=refresh_token` to Keycloak; any failure → 401 (`auth.service.ts:145-168`).
- Logout: Keycloak `openid-connect/logout` with the refresh token; a Keycloak 400 → 401 (`:170-195`) **[Confirmed]**.

## RBAC token (`GET /auth/rbac/token`)

1. Requires a Keycloak token and a UUID `tenantid` header.
2. Loads the user, their roles in that tenant (`findUserRoleData`) and the privilege codes of those roles.
3. Signs `{ userData: {…user, roles, privileges, tenantId}, iss: ISSUER, aud: AUDIENCE }` with **HS256 secret `RBAC_JWT_SECRET`**, expiry `RBAC_JWT_EXPIRES_IN` (default `1h`) (`authRbac.service.ts`, `authRbac.module.ts:19-22`) **[Confirmed]**.
4. The success message reads "User and related entries deleted Successfully." — a copy-paste message, harmless but confusing (`authRbac.service.ts:100`) **[Confirmed]**.

The RBAC token is checked by `RbacJwtStrategy` (`src/common/guards/rbac.strategy.ts`) from header `rbac_token`. **In this service it only protects `GET /user/v1`**. See [authentication-authorization.md](../architecture/authentication-authorization.md).

## Questions for the project team

1. Which services consume the RBAC token (`rbac_token`)? **[Needs confirmation]**
2. Is the 404-on-bad-password behaviour relied on by frontends? **[Needs confirmation]**
3. How many pods run in production? This decides whether the in-memory throttle is effective. **[Needs confirmation]**
