# Local development guide

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Cross-repository guide for running Pratham services locally. Currently covers the user-microservice only.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## user-microservice

Follow [services/user-microservice/setup.md](../services/user-microservice/setup.md). Summary of local infrastructure:

| Dependency | Needed for | Local option | Required? |
|---|---|---|---|
| PostgreSQL (+ `pg_trgm`) | Everything | Local Postgres or a container | Yes |
| Keycloak | Login, user create/update/delete, token verification | Local Keycloak container with a realm, a client, an admin user and the realm public key | Yes for auth flows |
| Redis | Cache | `CACHE_ENABLED=false` (default) | No |
| Kafka | Events | `KAFKA_ENABLED` unset (default off) | No |
| Notification service | OTP / reset emails | `STATIC_OTP_ENABLED=true` locally | No |
| S3 | Uploads, presigned URLs | Skip, or use a test bucket | No |
| reCAPTCHA | Login, send-otp | `CAPTCHA_ENABLED=false` | No |

No Docker Compose file for local infrastructure exists in this repository **[Confirmed]**. Creating one (Postgres + Keycloak) would make onboarding easier. This is listed as a recommendation, not an existing feature.

## Debugging

- `npm run start:debug` starts Nest with `--debug --watch` (Node inspector on the default port 9229) and lets you attach VS Code or Chrome DevTools.
- Logs are JSON lines on stdout (Winston console transport) plus Nest `Logger` output.
- `/swagger-docs` lets you exercise endpoints with an `Authorization` header (registered as API key `access-token` in `main.ts:68-71`).

## Safety rules for local work

- Never point a local instance at a production database, Keycloak or Kafka.
- Do not run the cron trigger endpoints against shared environments.
- `npm run lint` auto-fixes files. Avoid it on documentation-only branches so you don't introduce code changes.
