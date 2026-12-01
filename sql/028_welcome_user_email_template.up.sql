-- Task 30 (Swadhaar): WELCOME_USER email template, sent by the user service after a user
-- is created (POST /user/v1/create, bulk upload of OTP users) and by
-- POST /user/v1/resend-welcome/:userId.
--
-- RUN AGAINST THE NOTIFICATION SERVICE DATABASE (POSTGRES_DATABASE of
-- notification-microservice), NOT the user service database. The notification service
-- has no SQL folder; templates otherwise come from its template-create API, which writes
-- the same two tables: "NotificationActions" (key + context) and
-- "NotificationActionTemplates" (subject/body per channel).
--
-- Placeholders (the user service sends all four):
--   {name}          user's full name
--   {organisation}  organisation name (from the organisation code)
--   {employeeId}    Employee ID
--   {appLink}       learner app link (user service env WELCOME_EMAIL_APP_URL)
-- No password: learners sign in with their phone number and OTP.
-- The wording is a placeholder until the client sends the final text; change it with an
-- UPDATE of "NotificationActionTemplates".subject/body (or the template update API).
--
-- Idempotent: safe to run more than once. Run the whole file so COMMIT runs too.
-- Rollback: 028_welcome_user_email_template.down.sql

BEGIN;

-- createdBy is NOT NULL; no user created this row, so the nil UUID marks it as a system seed.
INSERT INTO public."NotificationActions"
  (title, key, status, context, "replacementTags", "createdBy", "updatedBy")
SELECT 'Swadhaar Welcome User', 'WELCOME_USER', 'published', 'USER',
       '[{"name": "{name}", "description": "Full name of the user"},
         {"name": "{organisation}", "description": "Organisation name"},
         {"name": "{employeeId}", "description": "Employee ID"},
         {"name": "{appLink}", "description": "Learner app link"}]'::jsonb,
       '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'
 WHERE NOT EXISTS (
   SELECT 1 FROM public."NotificationActions" WHERE context = 'USER' AND key = 'WELCOME_USER'
 );

INSERT INTO public."NotificationActionTemplates"
  ("actionId", language, subject, body, status, type, "createdBy", "updatedBy")
SELECT a."actionId", 'en',
       'Welcome to Swadhaar',
       '<p>Dear {name},</p>'
       || '<p>Welcome to Swadhaar. Your learning account has been created.</p>'
       || '<p>Organisation: {organisation}<br>Employee ID: {employeeId}</p>'
       || '<p>Open the app here: <a href="{appLink}">{appLink}</a><br>'
       || 'Sign in with your registered mobile number. You will receive a one-time password (OTP) on it.</p>'
       || '<p>Regards,<br>Team Swadhaar</p>',
       'published', 'email',
       '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000000'
  FROM public."NotificationActions" a
 WHERE a.context = 'USER' AND a.key = 'WELCOME_USER'
   AND NOT EXISTS (
     SELECT 1 FROM public."NotificationActionTemplates" t
      WHERE t."actionId" = a."actionId" AND t.type = 'email'
   );

COMMIT;
