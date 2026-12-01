-- Rollback for 027_add_delhi_state_districts.up.sql
-- Removes Delhi, its districts and every branch under them (including branches an admin
-- added later in Branch Management). Refuses to run if any user is assigned a Delhi
-- branch: move those users first, or they would point at a branch that no longer exists.

BEGIN;

CREATE TEMP TABLE delhi_branches ON COMMIT DROP AS
SELECT b."value"
  FROM public."block" b
  JOIN public."city" c ON c."value" = b."controllingfieldfk" AND c."tenantId" = b."tenantId"
  JOIN public."states" s ON s."value" = c."controllingfieldfk" AND s."tenantId" = c."tenantId"
 WHERE s."tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26' AND LOWER(s."name") = 'delhi';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public."FieldValues" fv
     WHERE fv."value" IN (SELECT "value" FROM delhi_branches)
       AND fv."fieldId" IN (SELECT f."fieldId" FROM public."Fields" f WHERE f."name" = 'block')
  ) THEN
    RAISE EXCEPTION 'Users are assigned to Delhi branches; move them before rolling back 027';
  END IF;
END $$;

DELETE FROM public."block"
 WHERE "tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26'
   AND "value" IN (SELECT "value" FROM delhi_branches);

DELETE FROM public."city" c
 USING public."states" s
 WHERE s."tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26'
   AND LOWER(s."name") = 'delhi'
   AND c."tenantId" = s."tenantId"
   AND c."controllingfieldfk" = s."value";

DELETE FROM public."states"
 WHERE "tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26' AND LOWER("name") = 'delhi';

COMMIT;
