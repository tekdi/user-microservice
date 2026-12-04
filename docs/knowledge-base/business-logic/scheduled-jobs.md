# Workflow: scheduled jobs (Navapatham and Pragyanpath)

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Documents the two jobs in src/cron: what they do, when they run, and the risks visible in code.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Overview

| Job | Method | Schedule | Manual trigger | Evidence |
|---|---|---|---|---|
| Navapatham batch assignment | `CronService.assignStudentsToBatches()` | **Disabled** — `@Cron(EVERY_DAY_AT_MIDNIGHT)` is commented out | `POST /user/v1/cron/navapatham/assign-students` | `cron.service.ts:57-58`, `cron.controller.ts:24` **[Confirmed]** |
| Pragyanpath tenant mapping | `CronService.mapPrathaUsersToTenant()` | `@Cron(EVERY_DAY_AT_MIDNIGHT)` — runs in every running instance | `POST /user/v1/cron/pragyanpath/map-users` | `cron.service.ts:443-444`, `cron.controller.ts:51` **[Confirmed]** |

Both manual-trigger endpoints have **no authentication guard** in this service **[Confirmed]**.

The scheduler is `@nestjs/schedule` (`ScheduleModule.forRoot()` in `cron.module.ts:23`). There is no distributed lock, so with several replicas the daily job runs once per pod **[Inferred]**. The manifest has 1 replica today.

## Navapatham — assign remote learners to batches [Confirmed]

Configuration: tenant UUID hard-coded in `src/cron/navapatham.config.ts`; the active academic year is looked up for that tenant.

```mermaid
flowchart TD
    S[Start] --> A[Find active academic year for configured tenant]
    A --> B["Search users: created today (fromDate), state '36' (Telangana), tenantStatus 'pending', with custom fields"]
    B --> C{Preferred mode of learning = remote?}
    C -- no --> SKIP[Skip user]
    C -- yes --> D[Read user's district and block]
    D --> E[Find active cohorts in district = centres]
    E --> F[Find active child batches whose metadata.blockId matches]
    F --> G{Batch linked to academic year AND active members < 100?}
    G -- no --> NEXT[Try next batch]
    G -- yes --> H[Create CohortMembers active, reason 'Auto-assigned by Navapatham cron job']
    H --> I[Publish COHORT_MEMBER_CREATED]
    I --> J[Set UserTenantMapping status pending → active, invalidate caches]
    J --> K[Publish USER_TENANT_STATUS_UPDATE]
```

Business rules hard-coded in code **[Confirmed]**, all **[Needs confirmation]** with the program team:
- State ID `"36"`, commented as Telangana (`cron.service.ts:85`)
- Only learners whose custom field `WHAT_IS_YOUR_PREFERRED_MODE_OF_LEARNING` = `remote` (matched by a hard-coded field UUID or by label, `:113-128`)
- **Batch capacity 100** active members (`:287`)
- Batch matching by `Cohort.metadata.blockId`. Note: `metadata` is declared as a string column, so if the database column is not JSON, every batch would be skipped (`:236-241`) **[Inferred]**

Full narrative: the in-repo file `NAVAPATHAM_CRON_DOCUMENTATION.md` (secondary source).

## Pragyanpath — map `@pratham.org` users to the Pragyanpath tenant [Confirmed]

1. `todayDate = format(new Date(), "yyyy-MM-dd")`.
2. Select users where `DATE(createdAt) = todayDate` and `email LIKE '%@pratham.org'` (`:456-460`).
3. For each user: skip if already mapped to `SSO_DEFAULTS.DEFAULT_TENANT_ID`; otherwise create an **active** `UserTenantMapping` and, if missing, a `UserRolesMapping` with `DEFAULT_LEARNER_ROLE_ID`; publish `USER_TENANT_MAPPING` (`:500-560`).

### Probable timing defect [Inferred]

The job runs at **00:00** (server time) and selects users created **on the same calendar day**. At midnight the new day has just started, so it will find almost no users, and the users created during the previous day are never processed. The impact depends on the container timezone (UTC in a default `node:20` image **[Inferred]**) versus the database session timezone used by `DATE(createdAt)`. With UTC, the job runs at 05:30 IST and processes only users created between 05:30 IST and the moment the job runs. **[Needs confirmation]** by checking job logs ("No users with pratha.org email created today", `:462-465`) in production.

Log messages say `pratha.org`, but the filter is `%@pratham.org` (cosmetic).

## Questions for the project team

1. Is the Pragyanpath job meant to process the *previous* day's users? **[Needs confirmation]**
2. Who triggers the Navapatham job today, and how often? **[Needs confirmation]**
3. Should the trigger endpoints be restricted to internal callers? **[Needs confirmation]**
