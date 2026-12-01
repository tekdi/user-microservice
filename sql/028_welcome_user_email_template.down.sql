-- Rollback for 028_welcome_user_email_template.up.sql
-- RUN AGAINST THE NOTIFICATION SERVICE DATABASE.
-- Removes the WELCOME_USER template. The user service then logs a failure for every
-- welcome email (user creation is not affected) and resend-welcome returns 500.

BEGIN;

DELETE FROM public."NotificationActionTemplates"
 WHERE "actionId" IN (
   SELECT "actionId" FROM public."NotificationActions"
    WHERE context = 'USER' AND key = 'WELCOME_USER'
 );

DELETE FROM public."NotificationActions"
 WHERE context = 'USER' AND key = 'WELCOME_USER';

COMMIT;
