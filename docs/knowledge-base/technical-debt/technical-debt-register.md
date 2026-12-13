# Technical debt and risk register

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** First-pass, evidence-based register of risks found in the user-microservice. This is not a penetration test: nothing was exploited or executed, and findings marked Medium/Low confidence must be verified in a non-production environment before acting.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

**Severity scale:** Critical (immediate data or security exposure, likely exploitable) · High (serious exposure or likely production defect) · Medium (real risk, limited scope, or depends on context) · Low (quality or maintainability).
**Confidence:** High (code path is unambiguous) · Medium (depends on runtime configuration or upstream controls) · Low (suspicion; needs investigation).

Many security severities **depend on whether an upstream gateway enforces authentication and authorization** (open question Q1). If it does not, TD-01, TD-04 and TD-27 should be treated as **Critical**.

## Summary

| ID | Title | Area | Severity | Confidence |
|---|---|---|---|---|
| TD-01 | No privilege checks on business endpoints; any authenticated user can update or delete any user | Security | High | High (code) / Medium (impact) |
| TD-02 | Field option delete without `option` deletes the entire source table | Data safety | High | High |
| TD-03 | SQL built by string interpolation with request values | Security | High | Medium |
| TD-04 | Administrative write endpoints without authentication; unverified JWT decode for identity | Security | High | Medium |
| TD-05 | Multi-step writes without transactions (Keycloak + DB) | Data integrity | Medium | High |
| TD-06 | OTP design: no attempt limit or single use; fallback HMAC key; static OTP default | Security | High | Medium |
| TD-07 | Unauthenticated S3 presigned upload: 24 h, any type, no size limit | Security / cost | Medium | High |
| TD-08 | Pragyanpath cron selects "today" at midnight | Correctness | Medium | Medium |
| TD-09 | `DELETE /tenant/delete` reads an `id` param the route does not define | Correctness | Low | Medium |
| TD-10 | `assignprivilege` endpoints throw "not implemented" | Correctness | Low | High |
| TD-11 | Lost or missing domain events (no outbox; deletes not published) | Integration | Medium | High |
| TD-12 | Unbounded result sets (no default/maximum limit) | Performance | Medium | High |
| TD-13 | DTO validation not enforced on many handlers | Validation | Medium | High |
| TD-14 | Personal data in logs; upstream error details returned to clients | Privacy | Medium | High |
| TD-15 | Schema not in Git; entity/schema drift; duplicate `Tenants` entities | Data | Medium | Medium |
| TD-16 | RBAC secret reused for reset tokens; RBAC strategy edge cases | Security | Low | High |
| TD-17 | Vulnerable and unused dependencies | Dependencies | Medium | High |
| TD-18 | Placeholder tests only; no CI quality gate | Quality | High | High |
| TD-19 | Kubernetes and Docker runtime hardening gaps | Operations | Medium | High |
| TD-20 | Per-pod login throttle; cron without distributed lock | Operations | Low | Medium |
| TD-21 | Environment-specific IDs and business rules hard-coded | Maintainability | Medium | High |
| TD-22 | Very large service classes; dead code; two response styles | Maintainability | Low | High |
| TD-23 | Non-standard status codes (404 for bad password; status as string) | API design | Low | High |
| TD-24 | Public reset-link endpoint: no throttle, caller-supplied `redirectUrl` | Security | Medium | Low |
| TD-25 | Root-tenant replacement uses unordered `findOne`; crashes when no mapping | Correctness | Low | Medium |
| TD-26 | Stale Jenkinsfile; dev `.env` quoting bug; secrets possibly in a ConfigMap | DevOps | Low | Medium |
| TD-27 | Any valid realm token can register users with privileged roles | Security | High | Medium |
| TD-28 | SSO caller chooses `roleId` | Security | Medium | Low |
| TD-29 | `Cohort.metadata` declared as string but used as object | Correctness | Medium | Low |

## Details

### TD-01 — No privilege checks on business endpoints
- **Files:** `src/common/guards/rbac.guard.ts`, `src/middleware/permission.middleware.ts`, `src/app.module.ts:28,76-79`, `src/user/user.controller.ts:160-186, 339-356`
- **Evidence:** `@Permissions`/`RbacAuthGuard` are used only on `GET /user/v1`. `PermissionMiddleware` is imported but not applied. Update and delete compare neither the caller with the target nor the caller's role. Role/privilege create/delete and user–tenant status are open to any token.
- **Impact:** any authenticated user (for example a learner) could modify or delete other users, roles and mappings.
- **Severity:** High (Critical if no gateway enforcement); full user-management takeover by low-privilege accounts.
- **Next step:** confirm gateway behaviour (Q1). If absent, design authorization per endpoint (privilege codes already exist in `Privileges`).

### TD-02 — Field option delete can wipe a table
- **Files:** `src/fields/fields.service.ts:1566-1590`; endpoint `DELETE /fields/options/delete/:fieldName` (`fields.controller.ts:174`)
- **Evidence:** `whereCond` is set only when `option` is provided; otherwise the query is `DELETE FROM public.<sourceTable>` with no WHERE.
- **Impact:** a single call without `?option=` deletes every option (for example all districts) for that field's source table. JWT only; no role check (TD-01).
- **Severity:** High — irreversible bulk data loss with a simple request.
- **Next step:** verify in a non-production DB copy; require `option` or an explicit "delete all" flag restricted to admins.

### TD-03 — String-interpolated SQL
- **Files:** `cohortMembers.service.ts:705-760` (`firstName`, `middleName`, `lastName`, `name`, `role`, `status`, arbitrary keys → `CM."${key}"`), `user.service.ts:2362`, `tenant.service.ts:78`, `cohort.service.ts:1219-1222`
- **Evidence:** values are concatenated into SQL. `CohortMembersSearchDto` validates `firstName` etc. only as `@IsString()`.
- **Impact:** potential SQL injection by authenticated users on `POST /cohortmember/list`. The other sites are lower risk (values are UUID-validated or token-derived).
- **Severity:** High (data exposure or modification).
- **Confidence:** Medium — exploitability depends on whether the `filters` keys are whitelisted before `getUsers` (the ValidationPipe on this handler has no `whitelist`). Verify with a safe test in a local environment.
- **Next step:** convert to parameterised queries (the pattern already used in `fields.service.ts`).

### TD-04 — Unauthenticated write endpoints
- **Files:** `tenant.controller.ts`, `role-permission-mapping.controller.ts`, `location.controller.ts`, `automatic-member.controller.ts`, `cron.controller.ts`, `fields.controller.ts:71`, `forms.controller.ts:60`, `cohortAcademicYear.controller.ts:24`; `getUserId.decorator.ts`
- **Evidence:** no guard; `@GetUserId` uses `jwt-decode` without verification, so any self-made token string satisfies it.
- **Impact:** anyone who can reach the service can create or delete tenants, permissions, locations and automatic-member rules, change field definitions, and trigger bulk cron jobs.
- **Severity:** High (Critical if reachable without the gateway).
- **Next step:** confirm network exposure (Q1); add `JwtAuthGuard` plus authorization.

### TD-05 — No transactions
- **Evidence:** no `transaction`/`QueryRunner` usage in `src/`. `createUser` (Keycloak → Users → mappings → field values), `deleteUserById` (5 deletes → Keycloak), and Navapatham assignment (member insert → tenant status update) run as separate statements.
- **Impact:** partial users, orphan Keycloak identities, or members without activated tenant status after mid-way failures.
- **Severity:** Medium. **Next step:** wrap DB steps in a transaction; add compensation for Keycloak.

### TD-06 — OTP weaknesses
- **Files:** `user.service.ts:131-135, 3250-3460`
- **Evidence:** stateless HMAC OTP returned to the client; no attempt counter; no single-use store; `SMS_KEY` fallback `'static-otp-fallback-key'`; `STATIC_OTP` default `1234` when enabled; `/verify-otp` not throttled.
- **Impact:** brute force of a 6-digit OTP within 10 minutes is limited only by request rate. With `SMS_KEY` unset, hashes can be forged. Static mode bypasses SMS entirely.
- **Severity:** High (Critical if `SMS_KEY` is unset or static mode is enabled in production).
- **Confidence:** Medium (depends on configuration and gateway rate limits).
- **Next step:** confirm production config (Q5); add attempt limits and single-use tracking (Redis); remove the fallback key.

### TD-07 — Unauthenticated presigned uploads
- **Files:** `user.controller.ts:388-402`, `upload-S3.service.ts:64-160`
- **Evidence:** no guard; caller controls `foldername`, `filename`, extension; any `Content-Type` (including `text/html`); no size limit; 24 h expiry (comments state these choices).
- **Impact:** storage and cost abuse; hosting arbitrary content in the bucket; overwriting is prevented by the UUID in the key.
- **Severity:** Medium. **Next step:** require auth; restrict types, size and folders; shorten expiry.

### TD-08 — Pragyanpath cron timing
- **Files:** `cron.service.ts:443-470`
- **Evidence:** `@Cron(EVERY_DAY_AT_MIDNIGHT)` and `DATE(createdAt) = today`.
- **Impact:** previous-day `@pratham.org` users are likely never mapped automatically.
- **Severity:** Medium (functional). **Confidence:** Medium (timezone-dependent). **Next step:** check production logs; process "yesterday" or use a watermark.

### TD-09 — Tenant delete parameter
- **Files:** `tenant.controller.ts:138-152`. `@Delete("/delete")` with `@Param("id", new ParseUUIDPipe())`.
- **Impact:** endpoint likely always returns 400. **Severity:** Low. **Next step:** verify; fix the route (`/delete/:id`) or read from query/body.

### TD-10 — Unimplemented endpoints exposed
- **Files:** `rbac/assign-privilege/assign-privilege.controller.ts:38-70` (both throw `Error("Service not yet implemented")` → 500).
- **Severity:** Low. **Next step:** remove from routing/Swagger or implement.

### TD-11 — Event delivery gaps
- **Evidence:** fire-and-forget publishing after commit; no outbox. `COHORT_MEMBER_DELETED`, `USER_TENANT_DELETED`, `COHORT_ACADEMIC_YEAR_UPDATED/DELETED` are never published (member delete at `cohortMembers.service.ts:1001-1050` publishes nothing). `terminationGracePeriodSeconds: 0` increases loss on deploy.
- **Impact:** downstream services drift from the source of truth.
- **Severity:** Medium. **Next step:** identify consumers (Q3); add missing events; consider an outbox.

### TD-12 — Unbounded queries
- **Evidence:** `UserSearchDto.limit` has no `@Max` and `findAllUserDetailsUncached` applies a limit only if given (`user.service.ts:1024-1025`); cohort member search defaults `limit = 0` (`cohortMembers.service.ts:332`); `fields-search.dto.ts` has no max. (Cohort search caps at 200; tenant search at 200; hierarchical search at 100.)
- **Impact:** large tenants can trigger very large responses and DB load.
- **Severity:** Medium. **Next step:** enforce default and maximum limits.

### TD-13 — Validation not enforced
- **Evidence:** global `ValidationPipe` commented out (`main.ts:55-61`). Handlers without pipes accept unvalidated bodies, for example `PATCH /locations/update/:id` and `POST /locations/search` (body typed `any`), `role-permission/*`, `cohort/mycohorts`. Most pipes lack `whitelist`, so unknown properties pass through to services (for example `createdBy` in `UserCreateDto` is client-settable).
- **Severity:** Medium. **Next step:** enable a global pipe with `whitelist` and `forbidNonWhitelisted` after regression testing.

### TD-14 — Personal data in logs and error leakage
- **Evidence:** username/email/names logged on user create (`user.service.ts:1790-1803`); emails in cron logs; Newton error body returned to clients (`sso.service.ts:272-275`); many 500 responses include raw `error.message`.
- **Severity:** Medium (privacy/compliance). **Next step:** define a logging policy; mask PII; generic client errors.

### TD-15 — Schema governance
- **Evidence:** no base migrations; entities conflict with plausible schema (`enrollmentId` NOT NULL never set; `mobile` as `number`); two entities map `Tenants`; no ORM relations or FK evidence.
- **Severity:** Medium. **Next step:** obtain a schema dump (Q2); generate a baseline migration; align entities.

### TD-16 — Token and secret hygiene
- **Evidence:** `RBAC_JWT_SECRET` signs RBAC tokens and password-reset tokens (`user.service.ts:125, 203`); `RbacJwtStrategy` accepts `"admin"` before the `iss`/`aud` check and throws `TypeError` when `userData` is missing (`rbac.strategy.ts:22-46`).
- **Severity:** Low. **Next step:** separate secrets; order checks; null-safe validation.

### TD-17 — Dependencies
- See [dependency-inventory.md](dependency-inventory.md): `npm audit --omit=dev` on the lock file reports 51 advisories (2 critical transitive: `proxy-addr`, `fast-xml-parser`; 35 high incl. `axios`, `multer`, `path-to-regexp`, `jws`, `lodash`); 9 declared dependencies are never imported.
- **Severity:** Medium (auditing ≠ exploitability). **Next step:** `npm audit fix` in a branch with regression tests; remove unused packages.

### TD-18 — Tests and CI
- **Evidence:** 13 spec files, mostly one "should be defined" test each; `test:e2e` config missing; no workflow runs tests, lint or build before deploying; dev auto-deploys on push.
- **Severity:** High — changes to a 31k-line identity service ship without automated safety nets. See [test-coverage-and-gaps.md](test-coverage-and-gaps.md).

### TD-19 — Runtime hardening
- **Evidence:** `manifest/backend.yaml` has no probes and no resource requests/limits, grace period 0, sidecar `:latest`; Dockerfile single-stage, root user, devDependencies included, runs `nest start`; no `.dockerignore`.
- **Severity:** Medium. **Next step:** add probes on `/health`, resources, graceful shutdown (`enableShutdownHooks`), multi-stage image.

### TD-20 — Per-instance state
- **Evidence:** `ThrottlerModule.forRoot` with default in-memory storage; `@Cron` without a lock.
- **Severity:** Low today (1 replica). Becomes Medium when scaled.

### TD-21 — Hard-coded configuration
- **Evidence:** tenant/role/field UUIDs (`sso.constants.ts`, `navapatham.config.ts`, `kafka.service.ts:18`, `cron.service.ts`), state `"36"`, capacity `100`, realm `pratham`.
- **Severity:** Medium — environment drift and code changes for business-rule updates. **Next step:** move to configuration or database.

### TD-22 — Maintainability
- **Evidence:** `user.service.ts` 5,433 lines, `fields.service.ts` 2,472; dead files (`permission.middleware.ts`, empty `user-adapter.ts`, `src/utils/response*.ts`, unused `routeconfig.js`); two response helper families; large commented-out blocks (for example `user.service.ts:590-760`).
- **Severity:** Low.

### TD-23 — API status conventions
- **Evidence:** bad credentials → 404 (`auth.service.ts:79-80`); `params.err` sometimes `"404"` string; RBAC token success message says "deleted".
- **Severity:** Low. Changing them would break clients, so coordinate first.

### TD-24 — Reset-link endpoint
- **Evidence:** public `POST /password-reset-link`, no CAPTCHA or throttle; caller `redirectUrl` passed into the email template (`user.service.ts:218-233`).
- **Severity:** Medium if the template uses `redirectUrl` in links (phishing with genuine tokens). **Confidence:** Low until the template is checked (Q8).

### TD-25 — Root-tenant replacement edge cases
- **Evidence:** `findOne({ where: { userId } })` without order; dereferences `existingMapping.tenantId` without a null check (`user.service.ts:2494-2497, 2530-2533`).
- **Severity:** Low (500s or wrong row moved for multi-tenant users).

### TD-26 — DevOps hygiene
- **Evidence:** `Jenkinsfile` targets `tekdi/shiksha-backend`; `dev-deployment.yaml` writes `'${{ secrets.DEV_ENV }}"'` (stray quote); the EKS workflow writes env content to `manifest/configmap.yaml`.
- **Severity:** Low/Medium (Medium if secrets are stored in a ConfigMap). **Next step:** delete stale files; confirm the resource kind.

### TD-27 — Privileged self-registration with any token
- **Evidence:** `user.service.ts:1859-1912` only verifies the token signature; it does not check the caller's role before creating a user with any requested role.
- **Impact:** any realm user (for example a learner) can create admin-role accounts.
- **Severity:** High. **Confidence:** Medium (depends on gateway). **Next step:** require an admin/manager privilege for non-learner roles.

### TD-28 — SSO role selection
- **Evidence:** `SsoRequestDto.roleId` is optional and client-supplied; its name is forwarded to Newton (`sso.service.ts:88-106`).
- **Severity:** Medium if Newton does not restrict roles. **Confidence:** Low (Q4).

### TD-29 — Cohort metadata type
- **Evidence:** `Cohort.metadata` declared `@Column({ nullable: true })` string; the cron skips batches where `typeof metadata !== 'object'` (`cron.service.ts:236-241`).
- **Severity:** Medium if the DB column is text (Navapatham assignment would never assign). **Confidence:** Low (schema needed).
