# Workflow: cohorts, academic years and cohort membership

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** How cohorts (centres/batches) are created, linked to academic years, archived, and how users become cohort members.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Concepts (from code)

- **Cohort:** a group with optional `parentId`, so it can form a hierarchy. The Navapatham cron treats parent cohorts as **centres** and children as **batches** (`cron.service.ts`) **[Inferred]**. Status values in use include `active` and `archived` (the column is free text) **[Confirmed]**.
- **Academic year:** per tenant, with `isActive`. Most cohort APIs require an `academicyearid` header that must be an active year for the tenant (`getActiveAcademicYear`) **[Confirmed]**.
- **CohortAcademicYear:** links a cohort to an academic year. Memberships reference this link (`CohortMembers.cohortAcademicYearId`) **[Confirmed]**.
- **CohortMembers:** user ↔ cohort membership with `cohortMemberRole` and `status` (`active, inactive, dropout, archived, reassigned, pending, in_training, course_completed, placed, retention_complete`) **[Confirmed]**.

## Create cohort — `POST /cohort/create` (`cohort.service.ts:334`)

1. Check that the academic year is active for the tenant (404 otherwise).
2. Validate custom fields against field definitions.
3. Save `Cohort`; save custom field values (`FieldValues`, context COHORT).
4. Insert `CohortAcademicYear` for the given year.
5. Invalidate `cohort:{tenantId}`; respond 201; publish `COHORT_CREATED` with `TYPE_OF_CENTER` read from field values (`kafka.service.ts`) **[Confirmed]**.

The duplicate-name check is **commented out** (`cohort.service.ts:388-405`), so duplicate cohort names are allowed **[Confirmed]**.

## Archive cohort — `DELETE /cohort/delete/:cohortId` (`:1200`)

A soft delete: `UPDATE "Cohort" SET status='archived', updatedBy=…`, then publish `COHORT_DELETED` (`:1219-1255`) **[Confirmed]**. Memberships are not changed by this call **[Inferred]**.

## Add a member — `POST /cohortmember/create` (`cohortMembers.service.ts:559`)

```mermaid
flowchart TD
    A[Request with tenantid + academicyearid] --> B{User exists?}
    B -- no --> E1[400]
    B -- yes --> C{Academic year active for tenant?}
    C -- no --> E2[404]
    C -- yes --> D{Cohort linked to that academic year?}
    D -- no --> E3[404]
    D -- yes --> F{Already a member?}
    F -- yes --> E4[409 conflict]
    F -- no --> G[INSERT CohortMembers]
    G --> H[invalidate cohortmember + userlist caches]
    H --> I[respond 200, publish COHORT_MEMBER_CREATED]
```

Evidence: lines 569-680 **[Confirmed]**.

- **Bulk create** (`POST /cohortmember/bulkCreate`, `:1109`) and **update** (`PUT /cohortmember/update/:id`, `:819`, used for status changes such as dropout or reassigned) also publish member events.
- **Delete** (`DELETE /cohortmember/delete/:id`, `:1001`) is a **hard delete** and **does not publish** `COHORT_MEMBER_DELETED`, although that event type exists (`kafka.service.ts:478`) **[Confirmed]**. Event consumers will not learn about deletions **[Inferred]**.

## Search members — `POST /cohortmember/list`

Builds raw SQL in `getUsers()` (`cohortMembers.service.ts:705-800`). Filter values such as `firstName`, `name`, `role`, `status` and unknown keys are **concatenated into the SQL string** (see TD-03). The default `limit` is `0` (`:332`), which means no limit is applied **[Inferred]**.

## Questions for the project team

1. Is "centre → batch" the intended meaning of cohort hierarchy across all programs? **[Needs confirmation]**
2. Should archiving a cohort also change its members' status? **[Needs confirmation]**
3. Do consumers need a `COHORT_MEMBER_DELETED` event? **[Needs confirmation]**
