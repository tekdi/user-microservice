# Incident runbook

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** A first-response runbook for user-microservice incidents. It covers only what the repository establishes; escalation contacts and SLAs must be added by the team.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## 1. Triage (first 10 minutes)

1. **Scope.** Is it login only, all APIs, one tenant, or one feature?
2. **Health.** `GET /health` on the service (via port-forward or internal URL): `healthy` = database reachable.
3. **Pods.** `kubectl get pods -n microservices -l app=backend` (prod) or `-n microservices-qa`; `kubectl logs <pod> -c backend-pratham --tail=200`. The manifest has no probes, so a hung pod is **not** restarted automatically **[Confirmed]**.
4. **Recent deploys.** Check the last run of `BACKEND-TAG-BASED-DEPLOYMENT-AWS-EKS` (image tag) and pushes to `sdbv_rbac_changes` (dev).
5. **Dependencies.** Keycloak, PostgreSQL, notification service, Kafka, Redis.

## 2. Common incident types

| Incident | Immediate actions | Rollback |
|---|---|---|
| Bad release | Identify the tag; redeploy the previous tag via the manual EKS workflow (`environment`, `tag`) | Image tags are immutable per Git tag **[Inferred]** |
| Database outage | Confirm with `/health`; the app cannot serve without the DB (caching does not cover all reads) | — |
| Keycloak outage | Login, refresh, user create/update/delete and SSO fail. Already-issued tokens keep working until expiry (verification is local) | — |
| Redis outage | No action required: cache degrades to the DB via the circuit breaker; expect higher DB load | — |
| Kafka outage | API keeps working; **events are lost** (no outbox). Record the time window so downstream data can be reconciled | Re-publishing requires a manual process **[Needs confirmation]** |
| Notification outage | OTP/reset flows return 503 or errors; login with a password unaffected | — |
| Suspected abuse (credential stuffing, OTP brute force, mass reset emails) | Check logs for repeated `/auth/login`, `/verify-otp`, `/password-reset-link`; apply gateway/WAF rate limits | Only `/auth/login` is rate-limited in-service |

## 3. Things not to do during an incident

- Do not call `POST /cron/*` unless the owner asks; they write data in bulk.
- Do not call `DELETE /fields/options/delete/:fieldName` without `option`: it deletes **all rows** of the field's source table (TD-02).
- Do not hard-delete users to "fix" duplicates; deletion is permanent and spans Keycloak and five tables.
- Do not set `STATIC_OTP_ENABLED=true` or `CAPTCHA_ENABLED=false` in production.

## 4. After the incident

- Reconcile Keycloak users vs `Users` rows if registrations failed mid-way.
- Reconcile downstream consumers if Kafka events were lost.
- Add findings to [technical-debt-register](../technical-debt/technical-debt-register.md).

## To be completed by the team **[Needs confirmation]**

On-call contacts, escalation path, SLAs/SLOs, dashboards, CloudWatch log group names, database backup/restore procedure, Keycloak owner.
