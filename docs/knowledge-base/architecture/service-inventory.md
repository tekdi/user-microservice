# Service inventory

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Describes each runtime service: what it owns, what it exposes, and what it depends on.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## user-microservice

**Responsibilities [Confirmed from module list in `src/app.module.ts:39-71`]**

| Area | Module(s) | What it owns |
|---|---|---|
| Users | `user` | User profile CRUD, search, hierarchical/location search, district counts, username suggestions, user existence check, S3 presigned URLs |
| Authentication | `auth`, `authRbac`, `sso` | Keycloak password login, token refresh/logout, profile-by-token, RSA public key for client-side password encryption, RBAC token issuing, SSO via the Keycloak "Newton" endpoint |
| OTP and passwords | `user` | Send/verify OTP (SMS via notification service), forgot/reset/set password, password-reset links and OTPs |
| Tenants | `tenant`, `userTenantMapping` | Tenant (program) CRUD with parent/child hierarchy; user-to-tenant mapping and status |
| Cohorts | `cohort`, `cohortMembers`, `cohortAcademicYear`, `academicyears` | Cohorts (centres/batches, hierarchical via `parentId`), membership, academic years and cohort-to-year mapping |
| RBAC | `rbac/role`, `rbac/privilege`, `rbac/assign-role`, `rbac/assign-privilege`, `permissionRbac/rolePermissionMapping` | Roles per tenant, privileges, user-role mapping, role-privilege mapping, role-permission (path-based) records |
| Custom fields | `fields`, `forms` | Field definitions per context (USERS/COHORT), field values, dynamic option lists from source tables, form definitions |
| Locations | `location` | Simple CRUD over a `location` table |
| Automatic membership | `automatic-member` | Rules that map a user to cohorts automatically based on field values |
| Scheduled jobs | `cron` | Navapatham batch assignment (manual trigger), Pragyanpath tenant mapping (daily) |
| Events | `kafka` | Publishes user / user-tenant / cohort / cohort-member / cohort-academic-year events |
| Caching | `cache` | Read-through cache (memory or Redis) with namespace versioning and a circuit breaker |

**Interfaces exposed [Confirmed]**
- HTTP REST on port 3000, prefix `/user/v1` (96 endpoints — see [api-inventory.md](../api/api-inventory.md))
- `GET /health` (no prefix)
- Swagger UI at `/swagger-docs`
- Kafka producer (topic from `KAFKA_TOPIC`, default `user-topic`; audit events to `audit.events`)

**Dependencies:** see [service-dependency-map.md](service-dependency-map.md).

**Boundaries — what this service does not do [Confirmed by absence]**
- It does not store passwords. Passwords live in Keycloak; the service only proxies login and resets.
- It does not send email or SMS itself. It calls the notification service.
- It does not consume Kafka messages (producer only).
- It does not hold the base database schema (no schema migrations in the repo — see [database/migrations.md](../database/migrations.md)).
