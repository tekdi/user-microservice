# Troubleshooting — user-microservice (development)

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Common setup and runtime errors a developer may hit, with causes taken from the code.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Each entry links the symptom to code evidence. None were reproduced in a running environment **[Inferred from code]**.

| Symptom | Likely cause | Evidence | What to check |
|---|---|---|---|
| `npm install` fails with peer-dependency errors | Peer conflicts | Dockerfile uses `--legacy-peer-deps` | Use `npm install --legacy-peer-deps` |
| `npm install` fails fetching `@tekdi/audit-logger` | GitHub dependency not reachable | `package.json` | Network / GitHub access |
| App fails on boot with `JwtStrategy requires a secret or key` | `KEYCLOAK_REALM_RSA_PUBLIC_KEY` or `RBAC_JWT_SECRET` missing | `keycloak.strategy.ts:17`, `rbac.strategy.ts:12` | `.env` |
| Every guarded call returns 401 | Wrong or mis-formatted realm public key, expired token, or token from another realm | `keycloak.strategy.ts` | The key must be PEM-formatted (exact format expected not shown in code — **[Needs confirmation]**) |
| Login returns 400 "CAPTCHA verification failed" | CAPTCHA enabled by default | `captcha.service.ts:18-19` | Set `CAPTCHA_ENABLED=false` locally |
| Login returns 404 | Wrong username/password (by design) | `auth.service.ts:79-80` | Credentials |
| Login returns 429 | More than 5 attempts per minute from the same IP | `auth.module.ts:33-39` | Wait 60 s |
| Login or user create returns 500 mentioning Keycloak URLs | `KEYCLOAK` missing a trailing `/`, or wrong `KEYCLOAK_ADMIN` / `KEYCLOAK_ADMIN_TOKEN` paths (paths are concatenated directly) | `keycloak.service.ts:51`, `keycloak.adapter.util.ts:50, 106` | URL composition |
| `/health` shows `healthy: false` | `SELECT 1` failed | `health.controller.ts:20-26` | `POSTGRES_*`, network |
| Logs say "Caching disabled for this process" | `CACHE_PROVIDER=redis` without `REDIS_URL` | `cache.config.ts:42-47` | Set `REDIS_URL` or use `memory` |
| Logs say "Kafka is disabled…" | `KAFKA_ENABLED` not `true` | `kafka.service.ts` | Expected locally |
| Kafka enabled but cannot connect | Using `KAFKA_HOST` instead of `KAFKA_BROKERS` | `kafka.config.ts:4` vs `kafka.service.ts:37` | Set `KAFKA_BROKERS` |
| OTP SMS not received locally | Notification service not configured | `notification.axios.ts` | Use `STATIC_OTP_ENABLED=true` locally only |
| Validation errors not appearing for some endpoints | Handler has no `ValidationPipe`, and the global pipe is disabled | `main.ts:55-61` | See the per-endpoint "Validation pipes" line in the API reference |
| `npm run test:e2e` fails immediately | Missing `test/jest-e2e.json` | `package.json` | Known gap |
