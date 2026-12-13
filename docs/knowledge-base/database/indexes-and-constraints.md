# Indexes and constraints

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Lists indexes and constraints that can be established from the repository, and separates them from what must be verified in the database.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Confirmed from migrations

| Index | Table / column | Type | Purpose (from migration comments) | Source |
|---|---|---|---|---|
| `idx_users_name_trgm` | `Users(name)` | GIN `gin_trgm_ops` | Speeds up `ILIKE '%term%'` on name | `migrations/1749513600000-AddTrgmIndexOnUsersNameAndUsername.ts` **[Confirmed]** |
| `idx_users_username_trgm` | `Users(username)` | GIN `gin_trgm_ops` | Speeds up `ILIKE '%term%'` on username | same **[Confirmed]** |
| `idx_users_username_lower_prefix` | `Users(LOWER(username) text_pattern_ops)` | B-tree, created `CONCURRENTLY` | Serves `LOWER(username) LIKE 'prefix%'` in `suggestUsername` | `migrations/1761600000000-AddLowerUsernameIndexOnUsers.ts` **[Confirmed]** |

Whether these migrations have been applied in each environment is **[Needs confirmation]**. See [migrations.md](migrations.md).

## Declared in entities (not proof of database constraints)

| Table | Declared | Source |
|---|---|---|
| `Users` | `username` `unique: true` | `src/user/entities/user-entity.ts:22` |
| All tables | Primary keys (`@PrimaryGeneratedColumn('uuid')` or `@PrimaryColumn`) | entity files |
| Several | Enum columns: `Users.gender`, `Users.status`, `UserTenantMapping.status`, `UserRolesMapping.status`, `CohortMembers.status`, `Tenants.status`, `Fields.type` | entity files — values listed in [data-dictionary.md](data-dictionary.md) |

No `@Index`, `@Unique` or `@Check` decorators exist in any entity **[Confirmed by search]**.

## Uniqueness enforced only by application code [Confirmed]

These "unique" rules are checked with a read before write, not by a constraint. Under concurrent requests they can race (a check-then-insert pattern) **[Inferred]**.

| Rule | Where checked |
|---|---|
| A user is not added to the same cohort twice | `cohortMembers.service.ts` (`createCohortMembers`, "User '…' is already assigned to cohort") |
| Tenant name is unique | `tenant.service.ts:277` (`createTenants`, CONFLICT) |
| Username / email exists check before Keycloak create | `user.service.ts:2299` (`checkUserinKeyCloakandDb`) and the Keycloak 409 response |
| One active user-tenant mapping per user and tenant | `cron.service.ts` (Pragyanpath) and `user.service.ts` (`handleTenantMappingForUser`) |

## Query patterns that would benefit from index verification [Inferred]

Frequent filter columns in raw SQL include `UserTenantMapping(tenantId, userId)`, `UserRolesMapping(userId, tenantId)`, `CohortMembers(cohortId, userId, status)`, `FieldValues(itemId, fieldId)`, `CohortAcademicYear(cohortId, academicYearId)` and `Users(createdAt)` (cron `DATE(createdAt) = ...`). Whether indexes exist on these is **[Needs confirmation]** from a schema dump.
