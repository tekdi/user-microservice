-- Learning paths (pathways) per tenant.
-- Run once per environment (QA, then prod) BEFORE deploying the matching user-service build.
-- The user service has no TypeORM migrations and synchronize is off.
-- Idempotent: safe to run more than once. Run the whole file so COMMIT runs too.
-- Rollback: 029_pathway_tenant.down.sql
--
-- Until now the pathways table had no tenant, so every tenant on this user service listed, opened and
-- could change every other tenant's paths. The service now scopes all pathway APIs to the request's
-- tenantid header; this adds the column and gives existing paths their tenant.

BEGIN;

ALTER TABLE public.pathways
  ADD COLUMN IF NOT EXISTS "tenantId" uuid;

-- Backfill: a path belongs to the tenant of the admin who created it (when that admin is in exactly one tenant).
UPDATE public.pathways p
   SET "tenantId" = owner."tenantId"
  FROM (
    SELECT m."userId", MIN(m."tenantId"::text)::uuid AS "tenantId"
      FROM public."UserTenantMapping" m
     GROUP BY m."userId"
    HAVING COUNT(DISTINCT m."tenantId") = 1
  ) owner
 WHERE p."tenantId" IS NULL
   AND owner."userId" = p.created_by;

-- Otherwise: the tenant of the users assigned to it (when they are all in one tenant).
UPDATE public.pathways p
   SET "tenantId" = users."tenantId"
  FROM (
    SELECT h.pathway_id, MIN(m."tenantId"::text)::uuid AS "tenantId"
      FROM public.user_pathways h
      JOIN public."UserTenantMapping" m ON m."userId" = h.user_id
     GROUP BY h.pathway_id
    HAVING COUNT(DISTINCT m."tenantId") = 1
  ) users
 WHERE p."tenantId" IS NULL
   AND users.pathway_id = p.id;

-- The admin list filters by tenant and active.
CREATE INDEX IF NOT EXISTS idx_pathways_tenant_active
  ON public.pathways ("tenantId", is_active);

COMMIT;

-- Check afterwards: paths per tenant, and any path left without one (no tenant sees those; set it by hand).
SELECT COALESCE(t.name, '(no tenant)') AS tenant, p.is_active, COUNT(*) AS pathways
  FROM public.pathways p
  LEFT JOIN public."Tenants" t ON t."tenantId" = p."tenantId"
 GROUP BY 1, 2
 ORDER BY 1, 2;
