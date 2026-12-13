# Repository inventory

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Lists every repository documented in this knowledge base, with its purpose, stack and entry points. New repositories are added as new sections.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## user-microservice

| Item | Value |
|---|---|
| Repository | `tekdi/user-microservice` (GitHub) |
| Branch documented | `sdbv_rbac_changes` — this branch is auto-deployed to the dev server on every push (`.github/workflows/dev-deployment.yaml`) **[Confirmed]** |
| Commit documented | `fb726eb` (2026-11-20) |
| Package name | `shiksha-backend-v2` (`package.json`) — the repo name and package name differ **[Confirmed]** |
| Apparent purpose | Central user, identity and organisation-structure service for the Shiksha / Pratham platform: users, tenants (programs), cohorts (centres/batches), academic years, roles and privileges, custom fields and forms, login via Keycloak, OTP and password flows **[Confirmed from module list and README.md]** |
| Language / framework | TypeScript 4.9.5, NestJS 11.1.x **[Confirmed]** |
| Runtime | Node.js ≥ 20 (`engines` in `package.json`), Docker image `node:20` **[Confirmed]** |
| Database | PostgreSQL via TypeORM 0.3.27 **[Confirmed]** |
| Entry point | `src/main.ts` → `src/app.module.ts` |
| Size | ~31,000 lines of TypeScript in `src/`, 22 controllers, 96 HTTP endpoints, 19 TypeORM entity classes |
| Start commands | `npm run start:dev` (watch), `npm run build && npm run start:prod` (`node dist/main`). The Dockerfile uses `npm start` (= `nest start`) rather than `start:prod` **[Confirmed]** |
| Build / test / lint | `npm run build`, `npm test`, `npm run test:cov`, `npm run lint` |
| Important config files | `package.json`, `tsconfig.json`, `nest-cli.json`, `.eslintrc.js`, `Dockerfile`, `docker-compose.yml`, `manifest/backend.yaml`, `.github/workflows/*.yaml`, `Jenkinsfile`, `.coderabbit.yaml` |
| Existing in-repo docs | `README.md`, `docs/GLOBAL_CONTEXT.md`, `docs/modules/*.md` (19 files), `docs/security/`, `docs/superpowers/specs/` (PII-encryption and caching design specs), `caching-strategy.md`, `NAVAPATHAM_CRON_DOCUMENTATION.md` — about 6,500 lines. This knowledge base treats them as secondary evidence; the code was used as the primary source. |
| Helper scripts | `scripts/fetch-cohort-ids.js`, `scripts/fetch-multi-cohort-details.js` — one-off CSV export scripts that read the database directly using the same `POSTGRES_*` variables **[Confirmed]** |

### Related repositories and services (referenced from this code)

| Name | Evidence | Status |
|---|---|---|
| Keycloak (realm `pratham`) | `src/common/utils/keycloak.service.ts`, `keycloak.adapter.util.ts`; realm name hard-coded in `src/sso/sso.service.ts:204` | External system **[Confirmed]** |
| Keycloak custom endpoint "Newton" (`/realms/pratham/newton-login`) | `src/sso/sso.service.ts:190-250` | Custom Keycloak extension; its source repository is unknown **[Needs confirmation]** |
| Notification service | `NOTIFICATION_URL` + `/notification/send` (`src/common/utils/notification.axios.ts:23`) | Probably the Tekdi notification-microservice **[Needs confirmation]** |
| "pratham-microservice" (cron / ERP webhook) | Comment in `src/auth/login-throttler.guard.ts:6` | Internal caller of `/auth/login` **[Inferred]** |
| `@tekdi/audit-logger` | `package.json` (GitHub dependency `tekdi/audit-logs#product-release1.0.0`) | Shared library publishing to Kafka topic `audit.events` **[Confirmed]** |
| Interface / middleware layer | `src/constants/routeconfig.js` maps `/interface/v1/...` routes to package `shiksha-user`; `INTERFACE_URL`, `MIDDLEWARE_URL` placeholders in forms | Probably an API gateway in front of this service **[Inferred]** |
| `tekdi/shiksha-backend` | Referenced by `Jenkinsfile` (branch `Shiksha-2.0`) | Probably a predecessor; the Jenkinsfile appears stale **[Inferred]** |
| Kafka consumers of `KAFKA_TOPIC` | Events are published, but no consumer exists in this repo | Unknown **[Needs confirmation]** |
