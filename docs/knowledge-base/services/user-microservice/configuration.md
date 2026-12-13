# Configuration — user-microservice

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Every environment variable the code reads: purpose, whether it is required, default, and where it is used. Names only — never values.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Extracted by searching `src/` and `scripts/` for `process.env.*` and `configService.get(...)` **[Confirmed]**. There is **no `.env.example`** in the repository, and `.env` is git-ignored. "Required" means the related feature breaks without it **[Inferred from usage]**; the app does not validate configuration at startup (there is no config schema).

## Core

| Variable | Purpose | Required | Default | Used in |
|---|---|---|---|---|
| `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DATABASE`, `POSTGRES_USERNAME`, `POSTGRES_PASSWORD` | Database connection (also used by `scripts/*.js`) | Yes | — | `src/common/database.module.ts:10-15` |
| `IMAGEPATH` | URL path where `./uploads` is served as static files | Yes (passed to `app.use`; startup may fail if unset) **[Inferred]** | — | `src/main.ts:47-50`, `cohort.controller.ts:172` |

## Keycloak and tokens

| Variable | Purpose | Required | Default | Used in |
|---|---|---|---|---|
| `KEYCLOAK` | Keycloak base URL (expected to end with `/`; paths are appended directly) | Yes | — | `keycloak.service.ts:32`, `keycloak.adapter.util.ts`, `sso.service.ts:64`, `user.service.ts` |
| `KEYCLOAK_REALM` | Realm for login, refresh and logout | Yes | — | `keycloak.service.ts:34` |
| `KEYCLOAK_CLIENT_ID`, `KEYCLOAK_CLIENT_SECRET` | OIDC client for the password grant | Yes | — | `keycloak.service.ts:35-36` |
| `KEYCLOAK_USER_TOKEN` | Read but no active use found (commented code) | No | — | `keycloak.service.ts:33` |
| `KEYCLOAK_ADMIN_TOKEN` | Path of the admin token endpoint | Yes | — | `keycloak.adapter.util.ts:50` |
| `KEYCLOAK_ADMIN` | Path of the admin users API | Yes | — | `keycloak.adapter.util.ts`, `user.service.ts:2784, 3123` |
| `KEYCLOAK_USERNAME`, `KEYCLOAK_PASSWORD` | Keycloak admin credentials (secret) | Yes | — | `keycloak.adapter.util.ts:42-43` |
| `KEYCLOAK_REALM_RSA_PUBLIC_KEY` | Verifies access tokens (`JwtAuthGuard`) and the non-learner registration token | Yes | — | `keycloak.strategy.ts:17`, `user.service.ts:1889` |
| `RBAC_JWT_SECRET` | HS256 secret for RBAC tokens **and** password-reset tokens (secret) | Yes | — | `authRbac.*`, `rbac.strategy.ts:12`, `user.service.ts:125` |
| `RBAC_JWT_EXPIRES_IN` | RBAC token lifetime | No | `1h` | `authRbac.module.ts:19` |
| `ISSUER`, `AUDIENCE` | `iss`/`aud` of RBAC tokens | Yes (RBAC) | — | `authRbac.service.ts:27-28`, `rbac.strategy.ts:29-30` |
| `PASSWORD_RESET_JWT_EXPIRES_IN` | Reset-link token lifetime | Yes (reset) | — | `user.service.ts:126-128` |
| `RESET_FRONTEND_URL` | Base URL of the frontend reset page (`/reset-password` is appended) | Yes (reset) | — | `user.service.ts:130` |
| `PASSWORD_ENCRYPTION_PUBLIC_KEY`, `PASSWORD_ENCRYPTION_PRIVATE_KEY` | RSA key pair for client-side password encryption (private key is secret; git-ignored `rsa_*.pem` suggests file-based keys locally) | Needed for encrypted passwords | — | `password-encryption.service.ts:102, 123` |
| `PASSWORD_ENCRYPTION_KEY_ID` | Key ID returned by `/auth/public-key` | No | `v1` | `password-encryption.service.ts:92` |
| `INTERNAL_SERVICE_SECRET` | Shared secret to bypass the login rate limit (secret) | No (unset = nobody bypasses) | — | `login-throttler.guard.ts:13` |

## OTP, SMS, CAPTCHA

| Variable | Purpose | Required | Default | Used in |
|---|---|---|---|---|
| `OTP_DIGITS` | OTP length | No | `6` | `user.service.ts:132`, `otpVerify.dto.ts:14-19` |
| `OTP_EXPIRY` | OTP validity in minutes | No | `10` | `user.service.ts:131` |
| `SMS_KEY` | HMAC key for OTP hashes (secret) | **Yes** — falls back to a hard-coded key if unset | `'static-otp-fallback-key'` | `user.service.ts:133, 3259` |
| `STATIC_OTP_ENABLED` | `true` = fixed OTP, no SMS sent (testing) | Must be `false`/unset outside test | — | `user.service.ts:134` |
| `STATIC_OTP` | Fixed OTP value | No | `1234` | `user.service.ts:135` |
| `MSG91_TEMPLATE_KEY` | SMS template identifier passed to notifications | Yes (SMS) | — | `user.service.ts:136` |
| `NOTIFICATION_URL` | Notification service base URL | Yes | — | `notification.axios.ts:15` |
| `CAPTCHA_ENABLED` | `false` disables CAPTCHA | No | enabled | `captcha.service.ts:18` |
| `RECAPTCHA_VERIFY_URL`, `RECAPTCHA_SECRET_KEY`, `RECAPTCHA_TIMEOUT_MS` | reCAPTCHA verification (secret key is secret) | Yes when CAPTCHA is enabled (no defaults in code) | — | `captcha.service.ts:35-37` |

## Integrations

| Variable | Purpose | Required | Default | Used in |
|---|---|---|---|---|
| `KAFKA_ENABLED` | Turns Kafka publishing on (`'true'`) | No | off | `kafka.config.ts:3` |
| `KAFKA_BROKERS` | Comma-separated brokers | When Kafka is on | `localhost:9092` | `kafka.service.ts:37` |
| `KAFKA_HOST` | Read by config but **not used** by the producer | No | `localhost:9092` | `kafka.config.ts:4` |
| `KAFKA_CLIENT_ID` | Kafka client ID | No | `user-service` | `kafka.service.ts:38` |
| `KAFKA_TOPIC` | Topic for domain events | No | `user-topic` | `kafka.service.ts:300` |
| `AUDIT_SERVICE_NAME` | Service name in audit events | No | `user-service` | `app.module.ts:47` |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `AWS_BUCKET_NAME` | S3 uploads and presigned URLs (secret key is secret) | Yes (uploads) | — | `upload-S3.service.ts`, `upload-file.ts` |
| `NEWTON_API_TIMEOUT` | SSO call timeout (ms) | No | `30000` | `sso.service.ts:65` |
| `INTERFACE_URL`, `MIDDLEWARE_URL` | Replace `{{interfaceUrl}}` / `{{middlewareUrl}}` placeholders in form definitions | No | `""` | `forms.service.ts:120-121` |

## Cache

| Variable | Purpose | Default | Used in |
|---|---|---|---|
| `CACHE_ENABLED` | Master switch | `false` | `cache.config.ts:32` |
| `CACHE_PROVIDER` | `memory` or `redis` | `memory` | `cache.config.ts:30` |
| `REDIS_URL` | Redis connection (required if the provider is `redis`; otherwise caching is disabled with a warning) | — | `cache.config.ts:33-47` |
| `CACHE_KEY_PREFIX` | Key prefix | `ums` | `cache.config.ts:55` |
| `CACHE_DISABLED_NAMESPACES` | Comma-separated namespaces to bypass | `""` | `cache.config.ts:57` |
| `CACHE_OP_TIMEOUT_MS` | Per-operation timeout | `150` | `cache.config.ts:62` |
| `CACHE_CB_FAILURES`, `CACHE_CB_COOLDOWN_MS` | Circuit breaker threshold and cooldown | `5`, `30000` | `cache.config.ts:63-64` |

## Hard-coded configuration (in code, not environment)

| Value | Location | Note |
|---|---|---|
| Default SSO tenant, learner role and manager role UUIDs | `src/constants/sso.constants.ts` | Also used by the Pragyanpath cron |
| Navapatham tenant UUID | `src/cron/navapatham.config.ts` | "Add your IDs directly here" |
| `TYPE_OF_CENTER` field UUID | `src/kafka/kafka.service.ts:18` | Used in cohort events |
| Preferred-mode-of-learning field UUID, state `"36"`, batch capacity `100` | `src/cron/cron.service.ts` | Navapatham rules |
| Keycloak realm `pratham` in the SSO URL | `src/sso/sso.service.ts:204` | Ignores `KEYCLOAK_REALM` |
| Login throttle 5 / 60 s | `src/auth/auth.module.ts:33-39` | |
| DB pool 20 / 30 s / 2 s | `src/common/database.module.ts:19-23` | |
| Port 3000 | `src/main.ts:77` | |

These IDs differ per environment. **[Needs confirmation]**: whether the same UUIDs exist in dev, QA and production.

## Creating a safe local configuration

Create a local `.env` (git-ignored) with your own local database and Keycloak values. Set `CAPTCHA_ENABLED=false`, `KAFKA_ENABLED=false`, `CACHE_ENABLED=false` and `STATIC_OTP_ENABLED=true` **only locally**. Secret values for shared environments must be obtained from the team's secret store (Kubernetes secret `backend-service-config`, GitHub environment secrets). Never copy them into documentation or Postman.
