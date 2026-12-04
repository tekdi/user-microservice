# Open questions for the project team

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Every question this review could not answer from code, in one place, with the documents and register entries each answer affects. Reviewers: please answer inline or in the PR.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

| # | Question | Why it matters | Affects |
|---|---|---|---|
| Q1 | Is there a gateway (interface/middleware layer, `routeconfig.js`) in front of the service in each environment, and does it enforce authentication and **privileges** per route? Can the service be reached without it? | Decides whether TD-01/04/27 are Critical or mitigated | [authentication-authorization](architecture/authentication-authorization.md), TD-01, TD-04, TD-07, TD-27 |
| Q2 | Can we get a schema-only dump (`pg_dump --schema-only`) of a non-production database? Where is the authoritative DDL, and how are the two migrations applied? | Confirms types, FKs, constraints, indexes and dynamic source tables | [database/](database/database-overview.md), TD-15, TD-29 |
| Q3 | Which services consume `KAFKA_TOPIC` (`user-topic`) and `audit.events`? Do they need delete events? | Event contract and gaps | [integration-overview](architecture/integration-overview.md), TD-11 |
| Q4 | What does the Keycloak "Newton" extension (`/realms/pratham/newton-login`) validate, and where is its source? Does it restrict the role requested? | SSO trust model | [sso-newton-login](business-logic/sso-newton-login.md), TD-28 |
| Q5 | In QA and production: is `SMS_KEY` set, `STATIC_OTP_ENABLED` false, `CAPTCHA_ENABLED` not false, `KAFKA_ENABLED` true, `CACHE_ENABLED`/`CACHE_PROVIDER` set to what? | Security and behaviour depend on config | [configuration](services/user-microservice/configuration.md), TD-06 |
| Q6 | How many replicas run in production? | Throttle and cron behaviour | TD-20 |
| Q7 | Is the Pragyanpath job meant to process the previous day's users? What do its logs show? | Probable defect | [scheduled-jobs](business-logic/scheduled-jobs.md), TD-08 |
| Q8 | Does the `OnForgotPasswordReset` email template use `{redirectUrl}`? | Phishing risk | [otp-and-password-reset](business-logic/otp-and-password-reset.md), TD-24 |
| Q9 | Who may update or delete users, roles and tenants (intended policy)? Should deletion be soft (archive)? | Authorization design | [user-update-and-deletion](business-logic/user-update-and-deletion.md) |
| Q10 | Should any valid realm token be able to register users with non-learner roles? | Privilege escalation | [user-registration](business-logic/user-registration.md), TD-27 |
| Q11 | Is the root-tenant "move instead of add" rule intentional? What are root tenants used for? | Hidden business rule | [tenant-and-user-tenant-mapping](business-logic/tenant-and-user-tenant-mapping.md), TD-25 |
| Q12 | Are the hard-coded UUIDs (SSO tenant/roles, Navapatham tenant, TYPE_OF_CENTER and preferred-mode fields) the same in all environments? Are state `36` and capacity `100` current program rules? | Environment drift; business rules | [configuration](services/user-microservice/configuration.md), TD-21 |
| Q13 | Is `DELETE /tenant/delete` used? Are the `assignprivilege` endpoints expected to work? | Probable defects | TD-09, TD-10 |
| Q14 | What does `deploy.sh` on the dev host do? Is `manifest/configmap.yaml` a Secret or a ConfigMap? Is the Jenkinsfile still used? | Deployment knowledge | [build-and-deployment](devops/build-and-deployment.md), TD-26 |
| Q15 | Who triggers the Navapatham job and how often? Should the cron endpoints be internal-only? | Operations | [scheduled-jobs](business-logic/scheduled-jobs.md) |
| Q16 | Is `Cohort.metadata` stored as JSON/JSONB in the database? | Navapatham assignment may never match | TD-29 |
| Q17 | Is the "centre → batch" meaning of cohort hierarchy valid across all programs? Should archiving a cohort change member status? | Domain model | [cohort-membership](business-logic/cohort-membership.md) |
| Q18 | When will plaintext password acceptance be removed (client-side encryption rollout)? | Security roadmap | [user-registration](business-logic/user-registration.md) |
| Q19 | On-call contacts, SLAs, dashboards, CloudWatch log groups, backup/restore procedure | Runbook completeness | [incident-runbook](production-support/incident-runbook.md) |
| Q20 | Are the in-repo `docs/modules/*.md` maintained, and should this knowledge base replace or link to them? | Avoid duplicate/contradictory docs | [README](README.md) |
