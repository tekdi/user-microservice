# Test coverage and gaps

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** What automated tests exist, what they cover, and the highest-value gaps.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Existing tests [Confirmed]

| File | Tests | What they check |
|---|---|---|
| `src/app.controller.spec.ts` | 1 | Controller defined |
| `src/health.controller.spec.ts` | 3 | Defined; healthy when the DB query succeeds; unhealthy when it fails |
| `src/forms/forms.service.spec.ts` | 4 | Missing context/contextType error; no form found; successful read; internal error |
| `src/forms/forms.controller.spec.ts` | 1 | Defined |
| `src/user/user.controller.spec.ts` | 1 | Defined |
| `src/cohort/cohort.controller.spec.ts` | 1 | Defined |
| `src/cohortMembers/cohortMembers.controller.spec.ts` | 1 | Defined |
| `src/fields/fields.controller.spec.ts` | 1 | Defined |
| `src/tenant/tenant.controller.spec.ts`, `tenant.service.spec.ts` | 1 + 1 | Defined |
| `src/userTenantMapping/user-tenant-mapping.controller.spec.ts` | 1 | Defined |
| `src/automatic-member/*.spec.ts` | 1 + 1 | Defined |

**Total: 13 files, 18 test cases**, of which 6 test behaviour. Coverage was not measured (tests were not run during documentation). Whether the "defined" tests pass with the current dependency injection setup is **[Needs confirmation]**.

## Configuration issues

- `npm run test:e2e` → `./test/jest-e2e.json` is missing; no `test/` folder exists.
- `npm run format` targets `test/**/*.ts`, which doesn't exist (harmless).
- Jest 27 with TypeScript 4.9; `moduleNameMapper` forces CJS builds of axios, keyv and cache-manager (`package.json` jest config).
- No CI job runs tests (see [build-and-deployment](../devops/build-and-deployment.md)).

## Highest-value gaps (recommended order)

| Priority | Area | Why | Suggested tests |
|---|---|---|---|
| 1 | Authorization behaviour | TD-01/04/27 | e2e: unauthenticated and low-privilege calls to write endpoints are rejected (after the fix) |
| 2 | `createUser` flow | Most complex flow; no transaction | Unit tests with mocked Keycloak: learner vs non-learner, 409, mid-way failure |
| 3 | OTP and password reset | Security-sensitive | Expiry, wrong OTP, replay, fallback key absent |
| 4 | Raw SQL builders | Injection risk | Unit tests for `getUsers` filter handling with hostile input |
| 5 | Fields option delete | Data-loss path | Test that a missing `option` is rejected (after the fix) |
| 6 | Cron jobs | Date logic, capacity rule | Time-frozen tests for `mapPrathaUsersToTenant`, capacity 100 |
| 7 | Cache invalidation | Stale reads | Write → read consistency per namespace |
| 8 | Kafka payloads | Consumer contracts | Snapshot tests of event payloads per `eventType` |
