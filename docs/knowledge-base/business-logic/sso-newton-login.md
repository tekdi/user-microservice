# Workflow: SSO login via Keycloak 'Newton' endpoint

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** How POST /user/v1/sso/authenticate logs a user in through the Keycloak Newton extension and provisions new users.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Trigger

`POST /user/v1/sso/authenticate` → `SsoService.authenticate()` (`src/sso/sso.service.ts:73`). **No authentication guard** in this service **[Confirmed]**.

Request (`SsoRequestDto`): `accessToken` (from the SSO provider), `userId` (provider user ID), `ssoProvider`, optional `tenantId`, optional `roleId`.

## Sequence

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant S as SsoService
    participant DB as PostgreSQL
    participant NW as Keycloak /realms/pratham/newton-login
    participant U as UserService
    C->>S: POST /sso/authenticate
    S->>S: default tenantId = DEFAULT_TENANT_ID, default roleId = DEFAULT_LEARNER_ROLE_ID
    S->>DB: SELECT name FROM Roles WHERE roleId = $1
    S->>NW: form POST userId, access_token, roles=<role name>
    alt success=false
        S-->>C: 401 "Email address is not registered in ERP…"
    else existing user
        S-->>C: tokens from Newton
        S-)U: background: update newtonData custom fields, publish USER_UPDATED
    else new user
        S->>U: createUserInDatabase + tenant/role mapping + custom fields
        S-->>C: tokens from Newton
        S-)U: publish USER_CREATED
    end
```

## Details with evidence

| Item | Value | Evidence |
|---|---|---|
| Newton URL | `${KEYCLOAK}/realms/pratham/newton-login` (realm hard-coded) | `sso.service.ts:64, 203-205` **[Confirmed]** |
| Timeout | `NEWTON_API_TIMEOUT`, default 30,000 ms | `:65` |
| Defaults | Tenant and role UUIDs hard-coded in `src/constants/sso.constants.ts` (`DEFAULT_TENANT_ID`, `DEFAULT_LEARNER_ROLE_ID`, `MANAGER_ROLE_ID`) | **[Confirmed]** |
| Token expiry in response | Fixed `expires_in: 86400`, `refresh_expires_in: 604800`, not taken from Keycloak | `createStandardResponse` `:299-322` **[Confirmed]** |
| Existing users | Response first, then `handleExistingUser()` in the background (errors only logged) | `:124-137, 570` |
| New users | `handleNewUser()` → `UserService.createUserInDatabase()` (no Keycloak create here — Newton is expected to have created the Keycloak user) | `:327-395` **[Inferred]** |

## Observations

- The caller chooses `roleId`. The role **name** is passed to Newton as `roles`. Whether Newton restricts which roles a caller may request is **[Needs confirmation]**. If it does not, a caller could request a privileged role **[Inferred risk]**.
- The 401 message always says "Email address is not registered in ERP", whatever the actual Newton failure reason.
- SSO users can later set a password with `POST /user/v1/set-password` (allowed only if Keycloak shows no `password` credential yet, otherwise 403) (`user.service.ts:2764-2853`) **[Confirmed]**.
- The Pragyanpath daily cron also uses `SSO_DEFAULTS.DEFAULT_TENANT_ID` (see [scheduled-jobs.md](scheduled-jobs.md)).

## Questions for the project team

1. What does the Newton extension validate (the provider access token? the ERP email?), and where is its source code? **[Needs confirmation]**
2. Should `roleId` be accepted from the client at all? **[Needs confirmation]**
3. Should the token lifetimes come from Keycloak instead of fixed values? **[Needs confirmation]**
