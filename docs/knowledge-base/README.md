# Pratham knowledge base

Evidence-backed technical documentation of Pratham Learning Platform repositories, produced from source code as part of the codebase discovery assignment. It is organised for developer onboarding, production support, impact analysis, and future ingestion into **Pratham Brain / braincore**.

## How to read this documentation

Every document starts with a metadata block (repository, branch, commit, date, purpose). Statements carry one of three labels:

| Label | Meaning |
|---|---|
| **[Confirmed]** | Directly visible in code at the documented commit, with a file path (and usually a line) |
| **[Inferred]** | Concluded from code; the evidence is stated |
| **[Needs confirmation]** | Cannot be established from the repository; listed in [open-questions.md](open-questions.md) |

Line references point to the documented commit (`fb726eb`); they drift as code changes. No secrets, credentials or personal data are included; configuration is documented by variable **name** only.

## Repositories covered

| Repository | Branch | Commit | Status |
|---|---|---|---|
| `tekdi/user-microservice` | `sdbv_rbac_changes` | `fb726eb` (2026-11-20) | First pass complete — pending team review |

## Start here

1. [architecture/system-overview.md](architecture/system-overview.md): what the service is and where it sits
2. [services/user-microservice/README.md](services/user-microservice/README.md): service entry page
3. [business-logic/feature-to-code-mapping.md](business-logic/feature-to-code-mapping.md): find the code for a feature
4. [technical-debt/technical-debt-register.md](technical-debt/technical-debt-register.md): risks found (29 entries)
5. [open-questions.md](open-questions.md): 20 questions for the project team

## Contents

| Folder | Documents |
|---|---|
| `architecture/` | repository-inventory, service-inventory, service-dependency-map, system-overview, application-architecture, authentication-authorization, integration-overview |
| `database/` | database-overview, data-dictionary, er-diagram, indexes-and-constraints, migrations, service-table-mapping |
| `api/` | api-inventory (96 endpoints), reference/user-microservice/ (21 module files), authentication-guide, error-handling |
| `postman/` | user-microservice.postman_collection.json (96 requests, variables only, no secrets) |
| `services/user-microservice/` | README, setup, configuration (59 variables), troubleshooting |
| `developer-guide/` | local-development |
| `business-logic/` | user-registration, login-and-token-lifecycle, sso-newton-login, otp-and-password-reset, cohort-membership, tenant-and-user-tenant-mapping, user-update-and-deletion, scheduled-jobs, feature-to-code-mapping, api-to-database-mapping |
| `devops/` | build-and-deployment, docker-and-local-infrastructure, logging-and-monitoring |
| `production-support/` | troubleshooting-guide, incident-runbook |
| `technical-debt/` | technical-debt-register, dependency-inventory, test-coverage-and-gaps, initial-code-review |
| root | [glossary.md](glossary.md), [open-questions.md](open-questions.md) |

## Coverage note — user-microservice

**Covered:**
- All 96 endpoints; reference files generated from controller and DTO syntax trees, so they match the code exactly
- All 19 entity classes
- Every environment variable read in code
- CI/CD and infrastructure files
- Eight workflows traced method by method

**Partially covered or not covered:**
- **Workflows for fields, forms, locations and automatic membership** are mapped in [feature-to-code-mapping](business-logic/feature-to-code-mapping.md) but have no dedicated workflow documents.
- **Response payloads** are not documented beyond the envelope; they need verification against a running environment, as the brief requires.
- **Database constraints, foreign keys and real column types** are not covered; a schema dump is needed (Q2).
- **Setup steps** were not executed. A second developer must follow [setup.md](services/user-microservice/setup.md) and mark the steps verified.
- **The in-repo `docs/`** (about 6,500 lines) was not systematically reconciled with the code (Q20).

**Method:**
- Endpoints, DTOs and entities were extracted with the TypeScript compiler API.
- Workflows were traced manually.
- The dependency audit used `npm audit --package-lock-only --omit=dev`.
- No application code was modified. No migrations, deployments or production calls were made.

## Adding the next repository

Add a row to *Repositories covered*. Add sections to `architecture/repository-inventory.md`, `service-inventory.md` and `service-dependency-map.md`. Create `services/<name>/`, `api/reference/<name>/` and `postman/<name>.postman_collection.json`. Prefix new workflow, debt and question IDs to avoid collisions (for example `TD-xyz-01`).
