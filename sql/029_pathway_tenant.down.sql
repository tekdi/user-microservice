-- Rollback of 029_pathway_tenant.up.sql. Deploy the previous user-service build first: the current one
-- reads pathways."tenantId" and fails without it.

BEGIN;

DROP INDEX IF EXISTS public.idx_pathways_tenant_active;

ALTER TABLE public.pathways
  DROP COLUMN IF EXISTS "tenantId";

COMMIT;
