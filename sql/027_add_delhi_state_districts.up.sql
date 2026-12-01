-- Add Delhi (NCT) to the Swadhaar location masters: the state, its 13 districts, and each
-- district's subdivisions / tehsils as branches (public."block"), as provided by Swadhaar.
-- Client action item: "Add Delhi and New Delhi".
--
-- Idempotent: rows are matched by name (case-insensitive) under their parent, so running
-- the file again adds nothing. New values continue after the current highest numeric
-- value in each table, because users store an option's `value` and existing values must
-- never be renumbered.
-- Branches are added without a branch code, like the existing branches; codes, if wanted,
-- come from a separate data script.
-- Rollback: 027_add_delhi_state_districts.down.sql

BEGIN;

-- 1. State: Delhi
INSERT INTO public."states" ("name", "value", "controllingfieldfk", "tenantId")
SELECT 'Delhi',
       (SELECT COALESCE(MAX("value"::int), 0) + 1 FROM public."states"
         WHERE "tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26')::text,
       NULL,
       '35529b5d-526f-4da5-bc6e-64f740023d26'
WHERE NOT EXISTS (
  SELECT 1 FROM public."states"
   WHERE "tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26' AND LOWER("name") = 'delhi'
);

-- 2. Districts of Delhi, linked to the state through controllingfieldfk
WITH delhi AS (
  SELECT "value" FROM public."states"
   WHERE "tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26' AND LOWER("name") = 'delhi'
),
next_value AS (
  SELECT COALESCE(MAX("value"::int), 0) AS base FROM public."city"
   WHERE "tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26'
),
missing AS (
  SELECT d.name, d.ord
    FROM (VALUES
      ('South East', 1), ('Old Delhi', 2), ('North', 3), ('New Delhi', 4), ('Central', 5),
      ('Central North', 6), ('South West', 7), ('Outer North', 8), ('North West', 9),
      ('North East', 10), ('East', 11), ('South', 12), ('West', 13)
    ) AS d(name, ord)
   WHERE NOT EXISTS (
     SELECT 1 FROM public."city" c, delhi
      WHERE c."tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26'
        AND c."controllingfieldfk" = delhi."value"
        AND LOWER(c."name") = LOWER(d.name)
   )
)
INSERT INTO public."city" ("name", "value", "controllingfieldfk", "tenantId")
SELECT m.name,
       (next_value.base + ROW_NUMBER() OVER (ORDER BY m.ord))::text,
       delhi."value",
       '35529b5d-526f-4da5-bc6e-64f740023d26'
  FROM missing m, delhi, next_value;

-- 3. Branches: each district's subdivisions / tehsils, linked to the district
WITH districts AS (
  SELECT c."value", c."name"
    FROM public."city" c
    JOIN public."states" s ON s."value" = c."controllingfieldfk" AND s."tenantId" = c."tenantId"
   WHERE s."tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26' AND LOWER(s."name") = 'delhi'
),
next_value AS (
  SELECT COALESCE(MAX("value"::int), 0) AS base FROM public."block"
   WHERE "tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26'
),
missing AS (
  SELECT b.district, b.name, b.ord, d."value" AS district_value
    FROM (VALUES
      ('South East',    'Jangpura',        1), ('South East',    'Kalkaji',        2),
      ('South East',    'Badarpur',        3),
      ('Old Delhi',     'Sadar Bazar',     4), ('Old Delhi',     'Chandni Chowk',  5),
      ('North',         'Burari',          6), ('North',         'Adarsh Nagar',   7),
      ('North',         'Badli',           8),
      ('New Delhi',     'Delhi Cantt',     9), ('New Delhi',     'New Delhi',     10),
      ('Central',       'Patel Nagar',    11), ('Central',       'Karol Bagh',    12),
      ('Central North', 'Shakur Basti',   13), ('Central North', 'Shalimar Bagh', 14),
      ('Central North', 'Model Town',     15),
      ('South West',    'Najafgarh',      16), ('South West',    'Matiala',       17),
      ('South West',    'Dwarka',         18), ('South West',    'Bijwasan',      19),
      ('Outer North',   'Mundka',         20), ('Outer North',   'Narela',        21),
      ('Outer North',   'Bawana',         22),
      ('North West',    'Kirari',         23), ('North West',    'Nangloi Jat',   24),
      ('North West',    'Rohini',         25),
      ('North East',    'Karawal Nagar',  26), ('North East',    'Gokalpur',      27),
      ('North East',    'Yamuna Vihar',   28), ('North East',    'Shahdara',      29),
      ('East',          'Gandhi Nagar',   30), ('East',          'Vishwas Nagar', 31),
      ('East',          'Patparganj',     32),
      ('South',         'Chhatarpur',     33), ('South',         'Malviya Nagar', 34),
      ('South',         'Deoli',          35), ('South',         'Mehrauli',      36),
      ('West',          'Vikaspuri',      37), ('West',          'Janakpuri',     38),
      ('West',          'Rajouri Garden', 39)
    ) AS b(district, name, ord)
    JOIN districts d ON LOWER(d."name") = LOWER(b.district)
   WHERE NOT EXISTS (
     SELECT 1 FROM public."block" x
      WHERE x."tenantId" = '35529b5d-526f-4da5-bc6e-64f740023d26'
        AND x."controllingfieldfk" = d."value"
        AND LOWER(x."name") = LOWER(b.name)
   )
)
INSERT INTO public."block" ("name", "value", "code", "controllingfieldfk", "tenantId", "isActive")
SELECT m.name,
       (next_value.base + ROW_NUMBER() OVER (ORDER BY m.ord))::text,
       NULL,
       m.district_value,
       '35529b5d-526f-4da5-bc6e-64f740023d26',
       true
  FROM missing m, next_value;

COMMIT;
