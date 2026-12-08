-- Rollback for 031_roles_is_active.up.sql
-- WARNING: drops the active flag, so deactivated roles become active again. Take a backup first.

BEGIN;

DROP INDEX IF EXISTS public.idx_roles_tenant_type_active;

ALTER TABLE public."Roles"
  DROP COLUMN IF EXISTS "isActive";

COMMIT;
