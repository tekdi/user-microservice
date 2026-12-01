# Integration overview

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Describes every external integration of the user-microservice: protocol, configuration, failure behaviour and the events it publishes.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Keycloak

| Use | Endpoint (relative to `KEYCLOAK`) | Auth used | Code |
|---|---|---|---|
| Login | `realms/{KEYCLOAK_REALM}/protocol/openid-connect/token` (password grant) | client id + secret | `keycloak.service.ts:40-59` |
| Refresh / logout | `.../token` (refresh_token), `.../logout` | client id + secret | `:94-135` |
| Admin token | `KEYCLOAK_ADMIN_TOKEN` path | `KEYCLOAK_USERNAME` / `KEYCLOAK_PASSWORD` (password grant) | `keycloak.adapter.util.ts:38-62` |
| User create / update / enable-disable / search by email or username | `KEYCLOAK_ADMIN` path (`/users`) | admin token | `keycloak.adapter.util.ts` |
| Password reset, credentials, delete | `KEYCLOAK_ADMIN/{id}/reset-password`, `/credentials`, `DELETE /{id}` | admin token | `user.service.ts:2784-2990, 3187-3200` |
| SSO | `realms/pratham/newton-login` | none from this service (form fields `userId`, `access_token`, `roles`) | `sso.service.ts:190-250` |

Failure behaviour: login 401 → HTTP 404 "Invalid username or password"; other Keycloak errors → 500 with the error message in `params.err`. A new admin token is fetched for every admin operation; there is no token caching **[Inferred]**.

## Notification service

- `POST {NOTIFICATION_URL}/notification/send`, JSON body `{ isQueue, context, key, replacements, email?: {receipients}, sms?: {receipients} }` (`notification.axios.ts`, `user.service.ts:3492-3700`) **[Confirmed]**
- Template keys used: `OnForgotPasswordReset` (context `USER`); `SEND_OTP` (context `OTP`); others in `sendOtpOnMail` / `sendPasswordResetOTP`. The templates themselves live in the notification service **[Needs confirmation]**.
- `MSG91_TEMPLATE_KEY` is read (`user.service.ts:136`), which suggests MSG91 is the SMS provider behind the notification service **[Inferred]**.
- Errors: connection refused → 503; HTTP errors are mapped to 400/404/500.

## Google reCAPTCHA

`RECAPTCHA_VERIFY_URL`, `RECAPTCHA_SECRET_KEY`, `RECAPTCHA_TIMEOUT_MS`; enabled unless `CAPTCHA_ENABLED=false`; any failure counts as invalid (fails closed) (`captcha.service.ts`) **[Confirmed]**.

## AWS S3

- Presigned POST for client uploads: key `{foldername}/{filename}-{uuid}{fileType}`, **expires in 24 h**, any `Content-Type`, **no size limit** (comments in code say so explicitly) (`upload-S3.service.ts:64-160`) **[Confirmed]**
- Server-side upload of tenant `programImages` (`upload-file.ts`, file-type allow-list in that file)
- Credentials: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `AWS_BUCKET_NAME`

## Kafka (producer only)

| Setting | Value | Evidence |
|---|---|---|
| Enable flag | `KAFKA_ENABLED=true` (read as `kafkaEnabled`) | `kafka.config.ts:3`, `kafka.service.ts:36` |
| Brokers | `KAFKA_BROKERS` (comma-separated, default `localhost:9092`). `KAFKA_HOST` is also read but **unused** | `kafka.service.ts:37`, `kafka.config.ts:4` |
| Client id | `KAFKA_CLIENT_ID` (default `user-service`) | `:38` |
| Topic | `KAFKA_TOPIC` (default `user-topic`), created automatically if missing | `:204-250` |
| Retries | kafkajs `retries: 8`, `initialRetryTime: 100` | `:44-47` |
| Message | key = entity ID; value = JSON `{ eventType, timestamp, <id field>, data }` | `:259-330` |

**Events published [Confirmed]**

| eventType | Triggered by |
|---|---|
| `USER_CREATED` | `POST /create`, SSO new user |
| `USER_UPDATED` | `PATCH /update`, SSO existing user, bulk cohort member flow |
| `USER_DELETED` | `DELETE /delete/:userId` |
| `USER_LOGIN` | `GET /auth` |
| `USER_TENANT_MAPPING` | `POST /user-tenant`, Pragyanpath cron |
| `USER_TENANT_STATUS_UPDATE` | `PATCH /user-tenant/status`, Navapatham cron |
| `COHORT_CREATED` / `COHORT_UPDATED` / `COHORT_DELETED` | cohort create / update / archive (payload includes `TYPE_OF_CENTER` read via a hard-coded field UUID, `kafka.service.ts:18`) |
| `COHORT_MEMBER_CREATED` / `COHORT_MEMBER_UPDATED` | member create, bulk create, update, Navapatham cron |
| `COHORT_ACADEMIC_YEAR_CREATED` | `POST /cohort-academic-year/create` |

Defined but **never published**: `COHORT_MEMBER_DELETED`, `COHORT_ACADEMIC_YEAR_UPDATED/DELETED`, `USER_TENANT_DELETED` **[Confirmed by search]**.

Delivery semantics: events are sent after the database write and usually after the HTTP response; failures are logged and dropped (at-most-once). There is no outbox **[Confirmed]**.

## Audit logger

`@tekdi/audit-logger` (GitHub dependency, branch `product-release1.0.0`) configured with `serviceName = AUDIT_SERVICE_NAME || 'user-service'` and topic `audit.events` (`app.module.ts:46-49`). It is emitted from `user.service.ts` and `role-permission-mapping.service.ts`. The actor comes from `getAuditContext()`, which falls back to the all-zero UUID and "System" when there is no authenticated user (`src/common/utils/audit-helper.ts`) **[Confirmed]**.

## Redis

Optional cache backend. See [application-architecture](application-architecture.md#caching).
