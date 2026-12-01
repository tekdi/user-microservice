# user-microservice — service README

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Entry page for the user-microservice: what it is, how to run it, and where to find each kind of documentation.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## In one paragraph

A NestJS 11 / TypeScript service (port 3000, prefix `/user/v1`) that owns users, tenants (programs), cohorts (centres/batches), academic years, roles/privileges and custom fields for the Pratham / Shiksha platform. Keycloak is the identity provider, and PostgreSQL is the store. Optionally it uses Redis for caching and Kafka for publishing domain events. **[Confirmed]**

## Quick facts

| | |
|---|---|
| Repository / branch | `tekdi/user-microservice` / `sdbv_rbac_changes` (dev auto-deploy branch) |
| Run locally | `npm install --legacy-peer-deps` → create `.env` → `npm run start:dev` |
| Health | `GET /health` (checks PostgreSQL; Redis reported but non-blocking) |
| API docs | Swagger UI at `/swagger-docs`; [api-inventory](../../api/api-inventory.md); [reference](../../api/reference/user-microservice/) |
| Postman | [postman/user-microservice.postman_collection.json](../../postman/user-microservice.postman_collection.json) |
| Deploy | GitHub Actions → dev server (Docker via SSH) and AWS EKS (QA/prod) |

## Documentation map

| Need | Document |
|---|---|
| Set it up locally | [setup.md](setup.md), [developer-guide/local-development.md](../../developer-guide/local-development.md) |
| Environment variables | [configuration.md](configuration.md) |
| Something is broken | [troubleshooting.md](troubleshooting.md), [production-support/troubleshooting-guide.md](../../production-support/troubleshooting-guide.md) |
| Architecture | [system-overview](../../architecture/system-overview.md), [application-architecture](../../architecture/application-architecture.md), [authentication-authorization](../../architecture/authentication-authorization.md), [integration-overview](../../architecture/integration-overview.md) |
| Data | [database-overview](../../database/database-overview.md), [data-dictionary](../../database/data-dictionary.md), [er-diagram](../../database/er-diagram.md) |
| Business flows | [business-logic/](../../business-logic/feature-to-code-mapping.md) |
| Known risks | [technical-debt-register](../../technical-debt/technical-debt-register.md) |
| Unanswered questions | [open-questions](../../open-questions.md) |
