-- Add the Gopalganj district to Bihar in the Swadhaar location masters.
-- Needed so the 5 Gopalganj branches (Hathua, Bhorey, Gopalganj, Kuchaikote, Sidhwaliya) can be
-- created by the bulk branch script (scripts/bulk-branches).
--
-- Idempotent: matched by name (case-insensitive) under Bihar, so re-running adds nothing.
-- The new value continues after the current highest numeric value in public."city"; users store a
-- district's `value`, so existing values are never renumbered.
-- Rollback: 030_add_gopalganj_district_bihar.down.sql

BEGIN;

WITH bihar AS (
  SELECT "value" FROM public."states"
   WHERE "tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26' AND LOWER("name") = 'bihar'
)
INSERT INTO public."city" ("name", "value", "controllingfieldfk", "tenantId")
SELECT 'Gopalganj',
       (SELECT COALESCE(MAX("value"::int), 0) + 1 FROM public."city"
         WHERE "tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26')::text,
       bihar."value",
       '35529b5d-526f-4da5-bc6e-64f740023d26'
  FROM bihar
 WHERE NOT EXISTS (
   SELECT 1 FROM public."city" c
    WHERE c."tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26'
      AND c."controllingfieldfk" = bihar."value"
      AND LOWER(c."name") = 'gopalganj'
 );

COMMIT;
