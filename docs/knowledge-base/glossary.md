# Glossary

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Terms used in the code and in this knowledge base. Each definition is based on code evidence; business meanings that need confirmation are marked.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

| Term | Meaning in this codebase | Evidence |
|---|---|---|
| **Tenant** | Top-level grouping of users, described as a "program". Can have a parent (`parentId`); a tenant without a parent is a **root tenant**. | `README.md`, `src/tenant/entities/tenent.entity.ts` |
| **Root tenant** | Tenant with `parentId = NULL`. User mappings to a root tenant are replaced when the user is assigned to another tenant via `POST /user-tenant`. Business purpose **[Needs confirmation]**. | `user.service.ts:2443-2572` |
| **Cohort** | Group of users within a tenant; hierarchical via `parentId`. Used as **centre** (parent) and **batch** (child) in the Navapatham logic **[Inferred]**. | `cohort.entity.ts`, `cron.service.ts` |
| **Academic year** | Per-tenant period (`startDate`, `endDate`, `session`, `isActive`); passed in the `academicyearid` header. | `academicyears-entity.ts` |
| **Cohort academic year** | Link between a cohort and an academic year; memberships reference it. | `cohortAcademicYear.entity.ts` |
| **Cohort member / membership** | A user in a cohort, with `cohortMemberRole` and `status` (active, dropout, placed, …). | `cohort-member.entity.ts` |
| **Role** | Per-tenant role with `name` and `code` (for example `learner`). | `role.entity.ts` |
| **Privilege** | Permission code (for example `users.read`) mapped to roles via `RolePrivilegesMapping`; embedded in the RBAC token. | `privilege.entity.ts`, `authRbac.service.ts` |
| **Role permission** | Separate path-based permission record (`roleTitle`, `apiPath`, `requestType`) used by the inactive `PermissionMiddleware`. | `rolePermissionMapping.ts` |
| **RBAC token** | HS256 JWT issued by `GET /auth/rbac/token` containing roles, privileges and tenant; sent as `rbac_token`. | `authRbac.service.ts` |
| **Core field / custom field** | Core fields are `Users`/`Cohort` columns; custom fields are defined in `Fields` and stored in `FieldValues`. | `README.md`, `fields.entity.ts` |
| **Context / contextType** | Field and form scoping: `context` such as `USERS` or `COHORT`; `contextType` such as a role or cohort type. | `fields.entity.ts`, `forms.service.ts` |
| **Source table (field)** | A table named in `Fields.sourceDetails.table` that holds dropdown options (`<table>_id`, `<table>_name`, `is_active`). | `fields.service.ts:1660-1700` |
| **Automatic member** | Rules (`AutomaticMember.rules`, JSON) that map a user to cohorts based on a custom-field value. | `automatic-member.entity.ts`, `user.service.ts:2396` |
| **TYPE_OF_CENTER** | Custom field whose value (`regular` / `remote`) is added to cohort events. | `kafka.service.ts:18, 70-110` |
| **Navapatham** | Program-specific job assigning pending "remote" learners in state 36 (Telangana) to batches. | `cron.service.ts`, `navapatham.config.ts` |
| **Pragyanpath** | Tenant that `@pratham.org` users are mapped to daily; same UUID as the default SSO tenant. | `cron.service.ts:443`, `sso.constants.ts` |
| **Newton** | Keycloak custom endpoint used for SSO against ERP data. | `sso.service.ts` |
| **Temporary password** | `Users.temporaryPassword` flag (default true), cleared after a reset or change. | `user-entity.ts`, `user.service.ts` |
| **Learner self-registration** | `POST /create` without a token, allowed only for the `learner` role. | `user.service.ts:1859-1912` |
| **API ID** | Identifier in the response envelope (`api.user.create`, …). | `api-id.config.ts` |
