# Logging and monitoring

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** What the service logs, where logs go, which health and metrics hooks exist, and what is missing.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Logging [Confirmed]

- **`LoggerUtil`** (`src/common/logger/LoggerUtil.ts`): Winston, level `info`, console transport, custom JSON format with `timestamp`, `level`, `message`, `context`, `user`, `error`. Values are passed through `sanitizeLogValue` / `sanitizeContext` (lines 6-24).
- **Nest `Logger`** in `sso`, `kafka`, `cron` and other services (plain Nest format). There are two log formats in the same stream.
- **Shipping:** stdout → Fluent Bit sidecar → CloudWatch Logs group from `LOG_GROUP` (`manifest/backend.yaml`).
- **Timing logs:** user creation logs `[TIMING]` lines for the database steps (for example `user.service.ts:1819, 1837, 1941`).
- **No correlation/request ID** is generated or propagated (the `resmsgid` in responses is random per response and is not logged with the request) **[Confirmed by absence]**.

### Sensitive data in logs [Confirmed]

- User creation logs username, email, first and last name (`user.service.ts:1790-1803`).
- SSO logs the provider `userId` and Newton response details (`sso.service.ts:107-115`). On Newton HTTP errors it puts `JSON.stringify(error.response.data)` into the **exception message returned to the client** (`sso.service.ts:272-275`), so upstream error bodies can leak to callers.
- Cron logs user IDs and emails (`cron.service.ts`, Pragyanpath).
- Passwords and tokens are not logged in the paths reviewed (the SSO form data log prints only `userId` and `roles`, `sso.service.ts:200`).

## Audit trail

Audit events are sent to Kafka topic `audit.events` via `@tekdi/audit-logger` from the user and role-permission services (see [integration-overview](../architecture/integration-overview.md#audit-logger)).

## Health

`GET /health` (no prefix, no auth) runs `SELECT 1`. `result.healthy` reflects **PostgreSQL only**; Redis status is informational (`src/health.controller.ts`) **[Confirmed]**. Keycloak, Kafka and the notification service are not checked. The Kubernetes manifest does not use this endpoint for probes.

## Metrics

- `src/cache/cache.metrics.ts` keeps in-process cache counters (hits, misses, errors) **[Confirmed]**. How or whether they are exposed (no `/metrics` endpoint was found) is **[Needs confirmation]**.
- No Prometheus, OpenTelemetry or APM integration is present **[Confirmed by absence]**.

## Suggested signals for operations (derived from code paths)

| Signal | Where it appears |
|---|---|
| `healthy: false` on `/health` | database connectivity |
| "Kafka is disabled" / "Failed to publish message to topic" | `kafka.service.ts` |
| "Circuit open" / cache timeouts | `cache.service.ts` |
| "Newton API … Error" | `sso.service.ts` |
| "No users with pratha.org email created today" | Pragyanpath cron (see [scheduled-jobs](../business-logic/scheduled-jobs.md)) |
| 5xx with `Error : …` in `params.err` | most services |
