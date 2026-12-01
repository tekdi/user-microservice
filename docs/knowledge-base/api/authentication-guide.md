# Authentication guide (API consumers)

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** How a developer or tester obtains and sends the credentials each endpoint needs. Contains no secrets.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## 1. Get an access token

```http
POST /user/v1/auth/login
Content-Type: application/json

{ "username": "<username>", "password": "<password>", "captchaToken": "<token>" }
```

- `captchaToken` is required unless the environment sets `CAPTCHA_ENABLED=false` (typically only local/dev) **[Confirmed]**.
- `password` may be plaintext or RSA-OAEP-SHA256 encrypted with the key from `GET /user/v1/auth/public-key` (the response includes the key ID) **[Confirmed]**.
- A wrong username or password returns **HTTP 404** **[Confirmed]**.
- At most 5 attempts per minute per IP **[Confirmed]**.

Success `result`: `access_token`, `refresh_token`, `expires_in`, `refresh_expires_in`, `token_type` **[Confirmed — `auth.service.ts:63-69`]**.

Alternatively, obtain a token directly from the Keycloak realm with an authorised client. Ask the project team for test credentials. **Never use production accounts for testing.**

## 2. Send the token

```
Authorization: Bearer <access_token>
```

Most endpoints also need:
- `tenantid: <tenant UUID>`, used to scope data (not checked against the caller's memberships)
- `academicyearid: <academic year UUID>`, for cohort and membership endpoints and when creating users with cohorts

The [API inventory](api-inventory.md) shows which endpoints read these headers (columns T and AY).

## 3. Refresh and logout

```http
POST /user/v1/auth/refresh   { "refresh_token": "<refresh_token>" }
POST /user/v1/auth/logout    { "refresh_token": "<refresh_token>" }
```

Field name `refresh_token` is confirmed in `RefreshTokenRequestBody` and `LogoutRequestBody` (`src/auth/dto/auth-dto.ts:35-56`) **[Confirmed]**.

## 4. RBAC token (only if a downstream service needs it)

```http
GET /user/v1/auth/rbac/token
Authorization: Bearer <access_token>
tenantid: <tenant UUID>
```

Send the returned token as header `rbac_token`. In this service it is only checked on `GET /user/v1`.

## 5. Internal callers

Services that log in on behalf of users can bypass the login rate limit with the header `x-internal-secret` set to the shared `INTERNAL_SERVICE_SECRET`. Obtain it through the team's secret store; never put it in Postman exports.

## 6. Using the Postman collection

Import `postman/user-microservice.postman_collection.json`, then set the collection variables `baseUrl`, `hostUrl`, `accessToken`, `tenantId`, `academicYearId` (and `rbacToken`, `deviceId` if needed) **locally**. The collection contains no credentials, example payloads or response examples.
