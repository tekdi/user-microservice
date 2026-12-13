# Service-to-table mapping

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Shows which code module reads or writes which table, so impact analysis can find every consumer of a table.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Columns: **Repo** = module injects a TypeORM repository for the table (`@InjectRepository`); **SQL** = table appears in raw SQL in that module. Extracted by searching each service file **[Confirmed]**.

| Module (service file) | Tables via repository | Tables via raw SQL |
|---|---|---|
| `user` (`user.service.ts`) | Users, UserTenantMapping, UserRolesMapping, Roles, Tenants, CohortMembers, FieldValues | Users, UserTenantMapping, UserRolesMapping, Roles, Cohort, CohortMembers, CohortAcademicYear, AcademicYears, Fields, FieldValues, district |
| `fields` (`fields.service.ts`) | Fields, FieldValues | Fields, FieldValues, Users, Cohort, UserTenantMapping, **dynamic source tables** |
| `cohort` (`cohort.service.ts`) | Cohort, CohortMembers, Fields, FieldValues, UserTenantMapping | Cohort, CohortMembers, CohortAcademicYear, Fields, FieldValues |
| `cohortMembers` | CohortMembers, Cohort, CohortAcademicYear, Fields, Users | CohortMembers, Users, UserTenantMapping, UserRolesMapping, Roles, Fields, FieldValues |
| `cohortAcademicYear` | CohortAcademicYear, Cohort | CohortAcademicYear, AcademicYears |
| `academicyears` | AcademicYears, Tenants | — |
| `userTenantMapping` | UserTenantMapping, Users, Tenants, Roles, UserRolesMapping | UserTenantMapping, Tenants |
| `tenant` | Tenants | Roles |
| `rbac/role` | Roles, RolePrivilegesMapping, UserRolesMapping | Tenants |
| `rbac/privilege` | Privileges, Roles, RolePrivilegesMapping | Privileges, RolePrivilegesMapping |
| `rbac/assign-role` | Roles, UserRolesMapping | — |
| `permissionRbac` | RolePermission | — |
| `automatic-member` | AutomaticMember, Users | AutomaticMember |
| `forms` | forms | — |
| `location` | location | — |
| `auth` | Users (updates `lastLogin`) | — |
| `sso` | — (delegates to user / userTenantMapping services) | Roles |
| `cron` | AcademicYears, Cohort, CohortAcademicYear, CohortMembers, Tenants, Users, UserRolesMapping, UserTenantMapping | — |
| `kafka` | FieldValues (reads `TYPE_OF_CENTER` for cohort events) | — |
| `health` | — | `SELECT 1` |

## Tables touched by many modules (highest change impact)

| Table | Modules |
|---|---|
| `Users` | user, cohortMembers, fields, userTenantMapping, automatic-member, auth, cron |
| `UserTenantMapping` | user, userTenantMapping, cohort, cohortMembers, fields, cron |
| `FieldValues` | user, fields, cohort, cohortMembers, kafka |
| `CohortMembers` | user, cohort, cohortMembers, cron |
| `Roles` | user, tenant, rbac/*, userTenantMapping, cohortMembers, sso |

## Shared with other services

No cross-service table sharing can be established from this repository. Whether other services (for example the attendance or assessment services) read these tables directly is **[Needs confirmation]**. The `PERMISSIONS` constants include `attendance.*` privileges (`src/common/decorators/permission.config.ts:9-12`), which suggests other services rely on roles and privileges defined here **[Inferred]**.

See also [business-logic/api-to-database-mapping.md](../business-logic/api-to-database-mapping.md).
