-- Support sign-in ("login as user", src/support): session log, request log and the support.access privilege.
-- Run once per environment (QA, then prod) BEFORE deploying the matching user-service and middleware builds.
-- The user service has no TypeORM migrations and synchronize is off.
-- Idempotent: safe to run more than once. Run the whole file so COMMIT runs too.
-- Rollback: 032_support_signin.down.sql
--
-- A SupportSession is one admin signed in as one user for a short, logged, read-only session.
-- status: pending (started, handoff code not yet used), open, ended, expired.
-- Only a hash of the one-time handoff code is stored. No token and no request body is stored.

BEGIN;

CREATE TABLE IF NOT EXISTS public."SupportSessions" (
  "sessionId"       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenantId"        uuid NOT NULL,
  "adminUserId"     uuid NOT NULL,
  "targetUserId"    uuid NOT NULL,
  "reason"          text NOT NULL,
  "ticketRef"       varchar(100) NOT NULL,
  "status"          varchar(16) NOT NULL DEFAULT 'pending'
                    CHECK ("status" IN ('pending', 'open', 'ended', 'expired')),
  "handoffCodeHash" varchar(64),
  "codeExpiresAt"   timestamptz,
  "keycloakSid"     varchar(100),
  "redeemedAt"      timestamptz,
  "expiresAt"       timestamptz,
  "endedAt"         timestamptz,
  "endedBy"         uuid,
  "adminIp"         varchar(64),
  "userAgent"       varchar(300),
  "writesBlocked"   integer NOT NULL DEFAULT 0,
  "createdAt"       timestamptz NOT NULL DEFAULT now()
);

-- The middleware looks a token's session id up on every request of a support session
CREATE INDEX IF NOT EXISTS idx_supportsessions_sid
  ON public."SupportSessions" ("keycloakSid") WHERE "keycloakSid" IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_supportsessions_admin_created
  ON public."SupportSessions" ("adminUserId", "createdAt" DESC);
-- One live session (pending or open) per target user
CREATE UNIQUE INDEX IF NOT EXISTS uq_supportsessions_live_target
  ON public."SupportSessions" ("targetUserId") WHERE "status" IN ('pending', 'open');

CREATE TABLE IF NOT EXISTS public."SupportSessionActions" (
  "actionId"   bigserial PRIMARY KEY,
  "sessionId"  uuid NOT NULL REFERENCES public."SupportSessions" ("sessionId") ON DELETE CASCADE,
  "at"         timestamptz NOT NULL DEFAULT now(),
  "method"     varchar(8) NOT NULL,
  "path"       varchar(300) NOT NULL,
  "blocked"    boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS idx_supportsessionactions_session
  ON public."SupportSessionActions" ("sessionId", "at");

-- The privilege, given to every admin-type role (admin, super_admin) in every tenant that has one.
INSERT INTO public."Privileges" (name, code, module, action, description)
SELECT 'Support sign-in', 'support.access', 'support', 'access',
       'Sign in as another user for a short, logged, read-only support session'
 WHERE NOT EXISTS (SELECT 1 FROM public."Privileges" WHERE code = 'support.access');

INSERT INTO public."RolePrivilegesMapping" ("roleId", "tenantId", "privilegeId")
SELECT r."roleId", r."tenantId", p."privilegeId"
  FROM public."Roles" r
  CROSS JOIN public."Privileges" p
 WHERE r."roleType" = 'admin'
   AND r."code" IN ('admin', 'super_admin')
   AND p."code" = 'support.access'
   AND NOT EXISTS (
     SELECT 1 FROM public."RolePrivilegesMapping" m
      WHERE m."roleId" = r."roleId" AND m."tenantId" = r."tenantId" AND m."privilegeId" = p."privilegeId"
   );

COMMIT;
