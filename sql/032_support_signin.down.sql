-- Rollback of 032_support_signin.up.sql. Deletes every support session and its log.
BEGIN;
DELETE FROM public."RolePrivilegesMapping"
 WHERE "privilegeId" IN (SELECT "privilegeId" FROM public."Privileges" WHERE code = 'support.access');
DELETE FROM public."Privileges" WHERE code = 'support.access';
DROP TABLE IF EXISTS public."SupportSessionActions";
DROP TABLE IF EXISTS public."SupportSessions";
COMMIT;
