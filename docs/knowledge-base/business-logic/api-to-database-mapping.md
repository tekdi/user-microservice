# API-to-database mapping

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** For each endpoint group, which tables are read (R) or written (W). Derived from the service methods traced in the workflow documents and from repository/raw-SQL usage per module.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Precision levels:
- Rows marked **traced** were followed method by method in this review **[Confirmed]**.
- Rows marked **module-level** list the tables the module's service can touch (from [service-table-mapping](../database/service-table-mapping.md)); the exact subset per endpoint is **[Inferred]**.

| Endpoint | Users | UTM | URM | Roles | Tenants | Cohort | CAY | AY | CM | Fields | FV | Other | Level |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `POST /create` | W | W | W | R | R | R | R | R | W | R | W | AutomaticMember W | traced |
| `PATCH /update/:userid` | R/W | R | | | | | | | | R | W | AutomaticMember R/W | traced |
| `DELETE /delete/:userId` | W (delete) | W (delete) | W (delete) | | | | | | W (delete) | | W (delete) | | traced |
| `GET /read/:userId` | R | R | R | R | R | | | | | R | R | | module-level |
| `POST /list` | R | R | R | R | | | | | | R | R | | module-level |
| `POST /hierarchical-search`, `/district-user-count` | R | R | R | R | | R | R | | R | R | R | district R | module-level |
| `GET /auth` | R/W (lastLogin) | R | R | R | R | | | | | | | | traced |
| `GET /auth/rbac/token` | R | | R | R | | | | | | | | Privileges, RolePrivilegesMapping R | traced |
| `POST /sso/authenticate` | R/W | W | W | R | | | | | | R | W | | traced |
| `/forgot-password`, `/reset-password` | R/W (temporaryPassword) | | | | | | | | | | | Keycloak | traced |
| `POST /user-tenant` | R | W | W | R | R | | | | | R | W | | traced |
| `PATCH /user-tenant/status` | | W | | | | | | | | | | | traced |
| `/tenant/create`, `/update`, `/delete` | | | | R | W | | | | | | | S3 | traced |
| `POST /cohort/create` | | | | | | W | W | R | | R | W | | traced |
| `PUT /cohort/update/:id` | | | | | | W | R | | R/W | R | W | | module-level |
| `DELETE /cohort/delete/:id` | | | | | | W (status) | | | | | | | traced |
| `POST /cohortmember/create` | R | | | | | R | R | R | W | | | | traced |
| `DELETE /cohortmember/delete/:id` | | | | | | | | | W (delete) | | | | traced |
| `POST /cohortmember/list` | R | R | R | R | | | | | R | R | R | | traced (raw SQL) |
| `/rbac/roles/*` | | | R | W | R | | | | | | | RolePrivilegesMapping | module-level |
| `/rbac/usersRoles*` | | | W | R | | | | | | | | | module-level |
| `/fields/*` | R | R | | | | R | | | | W | W | dynamic source tables R/W/**delete** | module-level |
| `/form/*` | | | | | | | | | | R | | forms R/W | module-level |
| `/academicyears/*` | | | | | R | | | W | | | | | module-level |
| `/cron/navapatham/assign-students` | R | W | | | | R | R | R | W | | R | | traced |
| `/cron/pragyanpath/map-users` | R | W | W | | | | | | | | | | traced |

Abbreviations: UTM = UserTenantMapping, URM = UserRolesMapping, CAY = CohortAcademicYear, AY = AcademicYears, CM = CohortMembers, FV = FieldValues.
