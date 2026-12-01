# Database overview

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Explains what database the service uses, how it connects, what the code reveals about the schema, and what cannot be confirmed from Git.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Summary

| Item | Value | Evidence |
|---|---|---|
| Engine | PostgreSQL | `src/common/database.module.ts:9` **[Confirmed]** |
| ORM | TypeORM 0.3.27, `autoLoadEntities: true` | `database.module.ts:18` **[Confirmed]** |
| Connection | `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DATABASE`, `POSTGRES_USERNAME`, `POSTGRES_PASSWORD` | `database.module.ts:10-15` **[Confirmed]** |
| Pool | max 20 connections, idle timeout 30 s, connect timeout 2 s | `database.module.ts:19-23` **[Confirmed]** |
| Schema sync | `synchronize` not set, so TypeORM's default `false` applies; the app never alters the schema | **[Confirmed]** |
| Schema source of truth | **Not in this repository.** Only 2 index migrations exist; there is no base-schema migration, SQL dump or DataSource config | `migrations/` **[Confirmed]** |
| Schema used | `public` (explicit in raw SQL and in the `FieldValues` entity) | **[Confirmed]** |
| Extensions | `pg_trgm` (created by migration `1749513600000`) | **[Confirmed]** |

## Tables known to the code

19 entity classes map to **18 tables**: `Users`, `Tenants`, `UserTenantMapping`, `Cohort`, `CohortMembers`, `AcademicYears`, `CohortAcademicYear`, `Fields`, `FieldValues`, `forms`, `Roles`, `Privileges`, `UserRolesMapping`, `RolePrivilegesMapping`, `RolePermission`, `AutomaticMember`, `location`, `states`. Full column lists are in [data-dictionary.md](data-dictionary.md).

Tables referenced **only in raw SQL** (no entity):
- `district` (`src/user/user.service.ts`, district-wise user count) **[Confirmed]**
- **Dynamic "source tables"** for field options: `Fields.sourceDetails.table` names a table read by `fields.service.ts` (`findDynamicOptions`, line 1660 onwards) and written by `createSourceFields` / `updateSourceDetails` (lines 773, 816). These queries expect columns named `<table>_id`, `<table>_name` and `is_active` (lines 1685-1689). Which tables these are (likely state/district/block/village location masters) is **[Needs confirmation]**.

## Important observations

1. **Two entities for one table [Confirmed].** `Tenant` (`src/tenant/entities/tenent.entity.ts`) and `Tenants` (`src/userTenantMapping/entities/tenant.entity.ts`) both map `Tenants`, with different column sets. Reads through the smaller entity silently ignore other columns. This is fine for reads, but it is a maintenance trap.
2. **Entities may not match the live schema [Inferred].** See the warning at the top of [data-dictionary.md](data-dictionary.md) (`enrollmentId`, `mobile`). Also, `Cohort.metadata` is declared as a plain string column, yet the Navapatham cron treats it as an object (`cron.service.ts:236-241`, checks `typeof batch.metadata !== 'object'`). Either the real column is `json/jsonb`, or the cron skips every batch. **[Needs confirmation]**
3. **Few relations are declared [Confirmed].** Only `FieldValues.field → Fields` and `UserTenantMapping.user → Users` are ORM relations. Everything else is joined in raw SQL on UUID columns. Database-level foreign keys cannot be confirmed.
4. **Heavy raw SQL [Confirmed].** About 56 `.query()` call sites: `user.service.ts` (23), `fields.service.ts` (16), `cohortMembers.service.ts` (5), `cohort.service.ts` (3), others 1–2. Some build SQL by string interpolation (see the technical debt register, TD-03).
5. **Mixed timestamp types [Confirmed].** `CohortMembers` and `CohortAcademicYear` use `date` for `createdAt`/`updatedAt` (no time component). Most other tables use `timestamptz`; `AcademicYears` uses `timestamp` without time zone.
6. **Hard vs soft delete [Confirmed].** Users are hard-deleted along with their mappings (`user.service.ts:3121-3264`). Cohorts are soft-deleted (`status = 'archived'`, `cohort.service.ts:1219`). Tenants are hard-deleted (`tenant.service.ts:376`). Cohort members are hard-deleted (`cohortMembers.service.ts:1025`).

## What is needed to complete database documentation

A schema-only dump (`pg_dump --schema-only`) from a non-production environment would confirm real types, NOT NULL constraints, defaults, primary and foreign keys, unique constraints and indexes, and would list all tables (including the dynamic source tables). **[Needs confirmation]**
