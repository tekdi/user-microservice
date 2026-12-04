-- Rollback for 030_add_gopalganj_district_bihar.up.sql
-- Removes the Gopalganj district from Bihar. Refuses to run while any branch is linked to it.

BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public."block" b
      JOIN public."city" c ON c."value" = b."controllingfieldfk" AND c."tenantId" = b."tenantId"
      JOIN public."states" s ON s."value" = c."controllingfieldfk" AND s."tenantId" = c."tenantId"
     WHERE s."tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26'
       AND LOWER(s."name") = 'bihar' AND LOWER(c."name") = 'gopalganj'
  ) THEN
    RAISE EXCEPTION 'Branches exist under Gopalganj; remove or move them before rolling back 030';
  END IF;
END $$;

DELETE FROM public."city" c
 USING public."states" s
 WHERE s."tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26'
   AND LOWER(s."name") = 'bihar'
   AND c."tenantId" = s."tenantId"
   AND c."controllingfieldfk" = s."value"
   AND LOWER(c."name") = 'gopalganj';

COMMIT;
