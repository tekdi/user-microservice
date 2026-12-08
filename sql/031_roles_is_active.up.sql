-- Role Management (admin portal, src/masters/role.*): an active flag on every role.
-- Run once per environment (QA, then prod) BEFORE deploying the matching user-service build.
-- The user service has no TypeORM migrations and synchronize is off.
-- Idempotent: safe to run more than once. Run the whole file so COMMIT runs too.
-- Rollback: 031_roles_is_active.down.sql
--
-- Roles are never deleted from Role Management: admins deactivate (isActive = false).
-- Users who already hold a deactivated role keep it and still sign in; the role only
-- stops being offered when a role is picked for a user.

BEGIN;

-- Adding a column with a constant default is metadata-only in PostgreSQL 11+ (no table rewrite).
ALTER TABLE public."Roles"
  ADD COLUMN IF NOT EXISTS "isActive" boolean NOT NULL DEFAULT true;

-- Role list by tenant, type and status (masters/role/list, rbac/roles/list/roles with filters)
CREATE INDEX IF NOT EXISTS idx_roles_tenant_type_active
  ON public."Roles" ("tenantId", "roleType", "isActive");

COMMIT;
