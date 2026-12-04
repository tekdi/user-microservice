# Production troubleshooting guide

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Safe, read-only diagnosis steps for common production symptoms, mapped to the code that produces them.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

> **Safety:** these steps are for diagnosis. Do not call write endpoints, run cron triggers, run migrations or change data in production without the service owner's approval. All steps are derived from code and are **[Inferred — not validated in production]**.

| Symptom | Possible causes (from code) | Safe checks |
|---|---|---|
| Pod up but all requests fail with 500 mentioning the database | PostgreSQL unreachable or pool exhausted (max 20, 2 s acquire timeout, `database.module.ts:19-23`) | `GET /health` → `result.checks[0].healthy`; CloudWatch for "timeout exceeded when trying to connect" |
| Login returns 404 for valid users | Keycloak returned 401: wrong realm/client secret, user disabled in Keycloak, or genuinely wrong password | Check the user in the Keycloak admin console (read-only); check `KEYCLOAK_REALM`, `KEYCLOAK_CLIENT_*` in the secret |
| Login returns 400 CAPTCHA for everyone | `RECAPTCHA_SECRET_KEY` missing/invalid, Google unreachable, or timeout (fails closed) | Logs from `CaptchaService`; outbound network |
| Login returns 429 for many users behind the same NAT | Per-IP limit 5/min | Confirm the client IP seen (`trust proxy 1`); consider an internal bypass only for trusted services |
| Users can log in but `GET /auth` or profile is empty | User exists in Keycloak but not in `Users` (orphan from a failed registration) | Read-only query: `SELECT "userId" FROM "Users" WHERE username = …`; compare with the Keycloak user ID |
| A user is "inactive" in the app but can still log in | Async Keycloak status sync failed after update (`user.service.ts:1455-1468`) | Logs "Keycloak user status sync failed"; Keycloak enabled flag |
| SSO fails with "Email address is not registered in ERP" | Newton returned `success=false`; the message is generic | Logs `[SPI] Newton authentication failed … Reason:` |
| SSO slow or timing out | Newton call timeout 30 s default | `NEWTON_API_TIMEOUT`; Keycloak health |
| OTP never arrives | Notification service down (503), template or MSG91 issue, or static OTP mode on | Response code; `STATIC_OTP_ENABLED` must be false; notification service logs |
| Reset email not received | Notification `email.errors` returned | Logs around `sendPasswordResetLink`; user has an email |
| Downstream services miss user/cohort changes | `KAFKA_ENABLED` not `true`, broker issue (publish failures are only logged), or event types that are never published (member deletion) | Logs "Kafka is disabled" / "Failed to publish message"; see [integration-overview](../architecture/integration-overview.md) |
| Stale data after an update | Cache TTL (up to 1 h for tenants, fields, forms) or a missed invalidation | `CACHE_ENABLED`; temporarily add the namespace to `CACHE_DISABLED_NAMESPACES` (config change → owner approval) |
| `@pratham.org` users not mapped to the Pragyanpath tenant | Cron timing defect (selects "today" at midnight) | Logs "No users with pratha.org email created today"; see [scheduled-jobs](../business-logic/scheduled-jobs.md) |
| Pending Navapatham learners not assigned to batches | Job is manual-only; batch metadata not JSON; batch full (100); learner not "remote" | Logs from `CronService` "Skipping user …" |
| Slow `/list` or member list responses | No default limit (unbounded), raw SQL with `ILIKE` | Request payloads for missing `limit`; database slow-query log |
