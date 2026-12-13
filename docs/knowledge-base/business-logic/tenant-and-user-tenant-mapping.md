# Workflow: tenants and user–tenant mapping

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** How tenants (programs) are created and managed, and how users are mapped to tenants and their status changed.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Tenant CRUD — `src/tenant/`

| Endpoint | Behaviour | Evidence |
|---|---|---|
| `GET /tenant/read` | List tenants (cached in namespace `tenant`, 1 h) | `tenant.service.ts:26` |
| `POST /tenant/search` | Filtered search, `limit` max 200 | `tenant-search.dto.ts:88-90` |
| `POST /tenant/create` | Unique-name check (409); optional `parentId` must exist (404); uploads up to 10 `programImages` (multipart) to S3; saves; invalidates `tenant` | `tenant.service.ts:257-339`, `tenant.controller.ts:51-75` |
| `PATCH /tenant/update/:id` | Update with optional new images | `:405` |
| `DELETE /tenant/delete` | Hard delete; 409 if the tenant has child tenants | `:340-404` |

**All tenant endpoints have no authentication guard** in this service. Create, update and delete require a Bearer header only because `@GetUserId` decodes it, **without verifying the signature** **[Confirmed]**.

**Probable defect [Inferred]:** `DELETE /tenant/delete` reads `@Param("id", ParseUUIDPipe)`, but the route has no `:id` segment (`tenant.controller.ts:138-152`). `id` is therefore always undefined and `ParseUUIDPipe` should reject every call with 400. This needs verification in a non-production environment.

**Tenant hierarchy:** `Tenants.parentId`. A tenant with `parentId = NULL` is a **root tenant**. During user–tenant assignment, users mapped to a root tenant are moved to the new tenant (see below) **[Confirmed]**.

**Domain rule [Confirmed]:** `POST /users-hierarchy-view` (`searchUserMultiTenant`, `user.service.ts:444-520`) requires the tenant to have a parent tenant, and the **email in the request body** must have the same domain as the parent tenant's `domain`. A mismatch returns 403. Because the email comes from the request body rather than the caller's token, this checks input consistency rather than caller identity **[Inferred]**.

## User–tenant mapping — `src/userTenantMapping/`

| Endpoint | Behaviour | Evidence |
|---|---|---|
| `POST /user-tenant` | Validates the tenant exists; calls `assignUserToTenantAndRoll(..., userType=true)`; saves custom fields; publishes `USER_TENANT_MAPPING` | `user-tenant-mapping.service.ts:118-293` |
| `GET /user-tenant/:userId` | Lists a user's tenant mappings (`includeArchived` query); cached `usertenant:{userId}` 10 min | `:294-380` |
| `PATCH /user-tenant/status` | Changes mapping status (`active/inactive/archived/pending`) with `reason`; publishes `USER_TENANT_STATUS_UPDATE` | `:381-500` |

### Root-tenant replacement rule [Confirmed]

`handleTenantMappingForUser` and `handleRoleMappingForUser` (`user.service.ts:2480-2572`), with `shouldUpdateIfRoot = true`:

1. Load the user's **first** existing mapping (`findOne({ where: { userId } })`).
2. If that mapping's tenant is a root tenant → **update that row** to the new tenant (and role).
3. Otherwise → insert a new mapping (skipped if an active one already exists).

Observations:
- `findOne` without ordering picks an arbitrary row when a user has several mappings **[Inferred]**.
- If the user has **no** existing mapping, `existingMapping.tenantId` throws a `TypeError` (500) **[Inferred]**.

### Pending → active

Self-registered users can be created with tenant status `pending` (the Navapatham cron filters `tenantStatus: ["pending"]`). Activation happens through `PATCH /user-tenant/status` or automatically by the Navapatham cron when a batch is assigned **[Confirmed]**. See [scheduled-jobs.md](scheduled-jobs.md).

## Questions for the project team

1. Are tenant endpoints protected by the gateway? **[Needs confirmation]**
2. Is the root-tenant "move" rule intentional, and what is a root tenant used for (a holding or registration tenant)? **[Needs confirmation]**
3. Is `DELETE /tenant/delete` used today? If so, how is the ID supplied? **[Needs confirmation]**
