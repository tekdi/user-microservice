# Service dependency map

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Shows which systems the user-microservice calls or is called by, with code evidence for every edge.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Diagram

Solid lines are confirmed in code. Dotted lines are inferred and need confirmation.

```mermaid
flowchart LR
    subgraph Callers
        FE["Frontend apps\n(learner / admin)"]
        GW["Interface / middleware gateway\n(routeconfig.js)"]
        PM["pratham-microservice\n(cron / ERP webhook)"]
    end
    UMS["user-microservice\n(NestJS, port 3000)"]
    PG[("PostgreSQL")]
    RD[("Redis\n(optional cache)")]
    KC["Keycloak\n(realm pratham)"]
    NW["Keycloak 'Newton' endpoint\n/realms/pratham/newton-login"]
    NS["Notification service\n/notification/send"]
    GR["Google reCAPTCHA"]
    S3[("AWS S3")]
    KF[["Kafka\nKAFKA_TOPIC + audit.events"]]

    FE -.-> GW
    GW -.-> UMS
    FE -.-> UMS
    PM -.->|"POST /auth/login\nx-internal-secret"| UMS
    UMS --> PG
    UMS --> RD
    UMS -->|"token, refresh, logout,\nadmin user CRUD"| KC
    UMS -->|"SSO authenticate"| NW
    UMS -->|"email / SMS"| NS
    UMS -->|"login, send-otp"| GR
    UMS -->|"presigned URL, uploads"| S3
    UMS -->|"publish events"| KF
```

## Edges and evidence

| From → To | Purpose | Sync/async | Evidence | Status |
|---|---|---|---|---|
| UMS → PostgreSQL | All persistent data | Sync | `src/common/database.module.ts` | **[Confirmed]** |
| UMS → Redis | Read-through cache, only when `CACHE_ENABLED=true` and `CACHE_PROVIDER=redis` | Sync, with 150 ms timeout and circuit breaker | `src/cache/cache.config.ts`, `cache.service.ts` | **[Confirmed]** |
| UMS → Keycloak (OIDC) | Password grant, refresh, logout | Sync HTTP | `src/common/utils/keycloak.service.ts:40-130` | **[Confirmed]** |
| UMS → Keycloak (Admin API) | Create/update/enable/disable/delete users, reset passwords, read credentials | Sync HTTP | `src/common/utils/keycloak.adapter.util.ts`, `src/user/user.service.ts:2784-2990, 3187-3200` | **[Confirmed]** |
| UMS → Keycloak "Newton" | SSO login against ERP-backed identity | Sync HTTP (timeout `NEWTON_API_TIMEOUT`, default 30 s) | `src/sso/sso.service.ts:190-290` | **[Confirmed]**; what Newton checks is **[Needs confirmation]** |
| UMS → Notification service | Password-reset emails, OTP SMS/email | Sync HTTP | `src/common/utils/notification.axios.ts`, `user.service.ts:3492-3700` | **[Confirmed]** |
| UMS → reCAPTCHA | Verify `captchaToken` on login and send-otp | Sync HTTP | `src/common/services/captcha.service.ts` | **[Confirmed]** |
| UMS → S3 | Presigned upload URLs; tenant `programImages` upload | Sync | `src/common/services/upload-S3.service.ts`, `upload-file.ts` | **[Confirmed]** |
| UMS → Kafka | Domain events (fire-and-forget) and audit events | Async | `src/kafka/kafka.service.ts`, `app.module.ts:46-49` | **[Confirmed]** |
| pratham-microservice → UMS | Login without rate limit using `x-internal-secret` | Sync HTTP | `src/auth/login-throttler.guard.ts:5-9` (comment) | **[Inferred]** |
| Gateway → UMS | Route mapping `/interface/v1/*` → `shiksha-user` | Sync HTTP | `src/constants/routeconfig.js` | **[Inferred]** — not loaded by the application itself (no imports found) |
| Kafka → consumers | Who consumes `user-topic` events | Async | None in this repo | **[Needs confirmation]** |
