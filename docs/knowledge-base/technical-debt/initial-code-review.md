# Initial code review

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Narrative summary of the first-pass review: strengths, main risks by category, and recommended next investigations. Detailed evidence is in the technical debt register.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Scope and method

Static review of `src/`, configuration, CI/CD and infrastructure files at commit `fb726eb`. Endpoints, DTOs and entities were extracted from the TypeScript syntax tree; workflows were traced manually. Nothing was executed against a database, Keycloak or any environment, and no exploit was attempted.

## Strengths observed [Confirmed]

- **Clear modular structure** following NestJS conventions; one module per domain concept.
- **Thoughtful recent hardening** in places: constant-time comparison of the internal secret, CAPTCHA that fails closed, RSA-OAEP client-side password encryption, SQL identifier validation and parameters in `fields.service.ts`, a cache circuit breaker with a non-blocking Redis health check, and `trust proxy` configured for correct per-IP limits.
- **Consistent response envelope** with API IDs.
- **Good in-repo design documents** for caching and PII encryption (`docs/superpowers/specs/`).
- **Performance work:** trigram and prefix indexes for user search, read-through caching with namespace versioning, timing logs.

## Main risks by category

| Category | Key findings | Register IDs |
|---|---|---|
| Authorization | Privilege model exists (roles, privileges, RBAC token) but is not enforced in this service; IDOR on user update/delete; privileged registration with any token | TD-01, TD-27, TD-16 |
| Authentication surface | 44 endpoints with no guard, including tenant, permission and cron writes; unverified JWT decode used for identity; public presigned uploads | TD-04, TD-07, TD-24, TD-28 |
| Data safety | Table-wide delete path; hard deletes without transactions | TD-02, TD-05 |
| Injection | Interpolated SQL in cohort member search | TD-03 |
| OTP | No attempt limiting, replayable, fallback key | TD-06 |
| Correctness | Cron date logic, tenant delete param, stub endpoints, metadata type, root-tenant edge cases | TD-08, TD-09, TD-10, TD-25, TD-29 |
| Integration | Lost or missing events | TD-11 |
| Performance | Unbounded lists | TD-12 |
| Validation | Global pipe disabled; no whitelist | TD-13 |
| Privacy | PII in logs; upstream errors to clients | TD-14 |
| Data governance | Schema outside Git; entity drift | TD-15 |
| Supply chain | 51 advisories; 11 unused packages; Git-branch dependency | TD-17 |
| Quality | Placeholder tests; no CI gates | TD-18 |
| Operations | No probes/limits; immediate pod kill; per-pod state | TD-19, TD-20, TD-26 |
| Maintainability | Hard-coded IDs; 5k-line services; dead code | TD-21, TD-22, TD-23 |

## Recommended next investigations (in order)

1. **Confirm gateway enforcement** (Q1). This single answer changes the severity of TD-01/04/27.
2. **Verify TD-02 and TD-03** in a local copy with a schema dump; these are the most concrete data risks.
3. **Check production configuration** for `SMS_KEY`, `STATIC_OTP_ENABLED`, `CAPTCHA_ENABLED`, `KAFKA_ENABLED` (Q5).
4. **Check Pragyanpath job logs** for the "no users created today" message (TD-08).
5. **Obtain the schema dump** to finish database docs and confirm TD-15/TD-29.
6. **Add a CI gate** (build + lint + tests) before further changes.

## Comparison with in-repo docs

The existing `docs/modules/*.md` were not systematically reconciled with the code in this pass (time-boxed). Spot checks: `docs/GLOBAL_CONTEXT.md` correctly states the base URL `/user/v1`, port 3000, and the stack versions. A full drift review is listed as follow-up work in the [README](../README.md).
