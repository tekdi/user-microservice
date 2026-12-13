# ER diagram

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Entity-relationship diagram for the user-microservice tables. Relationships are derived from code; database foreign keys are not confirmed.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## How to read this diagram

Relationship lines come from **join conditions and UUID reference columns in code**, not from database constraints:
- Relationships marked `"ORM"` are declared TypeORM relations **[Confirmed in code]**.
- All others are **[Inferred]** from raw SQL joins and column names (for example `CohortMembers.userId` joined to `Users.userId` in `cohortMembers.service.ts:276`).
- Whether any of these are enforced by a database foreign key is **[Needs confirmation]**.

```mermaid
erDiagram
    Tenants ||--o{ Tenants : "parentId (child tenants)"
    Tenants ||--o{ UserTenantMapping : tenantId
    Users ||--o{ UserTenantMapping : "userId (ORM)"
    Users ||--o{ UserRolesMapping : userId
    Roles ||--o{ UserRolesMapping : roleId
    Tenants ||--o{ Roles : tenantId
    Roles ||--o{ RolePrivilegesMapping : roleId
    Privileges ||--o{ RolePrivilegesMapping : privilegeId
    Tenants ||--o{ AcademicYears : tenantId
    Tenants ||--o{ Cohort : tenantId
    Cohort ||--o{ Cohort : "parentId (centre to batch)"
    Cohort ||--o{ CohortAcademicYear : cohortId
    AcademicYears ||--o{ CohortAcademicYear : academicYearId
    CohortAcademicYear ||--o{ CohortMembers : cohortAcademicYearId
    Cohort ||--o{ CohortMembers : cohortId
    Users ||--o{ CohortMembers : userId
    Fields ||--o{ FieldValues : "fieldId (ORM)"
    Users ||--o{ FieldValues : "itemId when context USERS"
    Cohort ||--o{ FieldValues : "itemId when context COHORT"
    Tenants ||--o{ Fields : tenantId
    Tenants ||--o{ forms : tenantId
    Users ||--o{ AutomaticMember : userId
    Tenants ||--o{ AutomaticMember : tenantId

    Users {
        uuid userId PK
        varchar username "unique (declared)"
        varchar firstName
        varchar lastName
        enum gender
        varchar email
        number mobile
        enum status
        timestamptz lastLogin
    }
    Tenants {
        uuid tenantId PK
        text name
        text domain
        enum status
        uuid parentId
        jsonb params
    }
    UserTenantMapping {
        uuid Id PK
        uuid userId
        uuid tenantId
        enum status
        text reason
    }
    Roles {
        uuid roleId PK
        varchar name
        varchar code
        uuid tenantId
    }
    UserRolesMapping {
        uuid userRolesId PK
        uuid userId
        uuid roleId
        uuid tenantId
        enum status
    }
    Privileges {
        uuid privilegeId PK
        varchar name
        varchar code
    }
    RolePrivilegesMapping {
        uuid rolePrivilegesId PK
        uuid roleId
        uuid privilegeId
        uuid tenantId
    }
    Cohort {
        uuid cohortId PK
        varchar parentId
        varchar name
        varchar type
        varchar status
        varchar tenantId
        varchar metadata
    }
    AcademicYears {
        uuid id PK
        date startDate
        date endDate
        varchar session
        boolean isActive
        uuid tenantId
    }
    CohortAcademicYear {
        uuid cohortAcademicYearId PK
        uuid cohortId
        uuid academicYearId
    }
    CohortMembers {
        uuid cohortMembershipId PK
        uuid cohortId
        uuid cohortAcademicYearId
        uuid userId
        varchar cohortMemberRole
        enum status
        varchar statusReason
    }
    Fields {
        uuid fieldId PK
        varchar context
        varchar contextType
        varchar name
        enum type
        jsonb fieldParams
        jsonb sourceDetails
        uuid tenantId
    }
    FieldValues {
        uuid fieldValuesId PK
        uuid fieldId
        uuid itemId
        varchar value
        uuid tenantId
    }
    forms {
        uuid formid PK
        varchar title
        varchar context
        varchar contextType
        jsonb fields
        uuid tenantId
    }
    AutomaticMember {
        uuid id PK
        uuid userId
        jsonb rules
        uuid tenantId
        boolean isActive
    }
```

## Tables not shown

- `RolePermission`: path-based permission records keyed by role **title** (string), not by role ID. Used by the unregistered `PermissionMiddleware` and by the `role-permission` endpoints.
- `location`, `states`, `district` and the dynamic field source tables: no reference columns link them to the tables above in entity code. Location IDs are stored as **custom field values** in `FieldValues` (used by hierarchical search, `user.service.ts:4082` onwards) **[Inferred]**.

## Polymorphic `FieldValues.itemId`

`FieldValues.itemId` points to a `Users.userId` or a `Cohort.cohortId`, depending on `Fields.context` (`USERS` / `COHORT`). See the raw SQL at `fields.service.ts:1739-1745` **[Confirmed]**. A database foreign key cannot exist for a polymorphic column like this.
