# Application architecture

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Explains how the user-microservice code is organised internally: modules, request lifecycle, and cross-cutting concerns.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Layering

The service follows standard NestJS layering **[Confirmed]**:

```mermaid
flowchart LR
    R["HTTP request"] --> MW["RequestContextMiddleware\n(AsyncLocalStorage)"]
    MW --> G["Guards\nJwtAuthGuard / LoginThrottlerGuard"]
    G --> P["Pipes\nper-handler ValidationPipe"]
    P --> C["Controller\n*.controller.ts"]
    C --> S["Service\n*.service.ts"]
    S --> TO["TypeORM repositories\n+ raw SQL"]
    S --> EXT["External clients\nKeycloak, notification, S3, Kafka"]
    S --> CA["CacheService"]
    S --> RESP["APIResponse.success / error\n(writes res directly)"]
```

Notes:
- **Controllers inject `@Res()`** and services write the response themselves through `APIResponse` (`src/common/responses/response.ts`). Nest's interceptors and serialisation therefore do not shape most responses **[Confirmed]**.
- **No global `ValidationPipe`.** It is commented out in `src/main.ts:55-61`. Each handler adds its own `@UsePipes(new ValidationPipe(...))`. Handlers without one do not validate their DTOs. See the per-module API references **[Confirmed]**.
- **Request context.** `RequestContextMiddleware` stores the Express request in `AsyncLocalStorage` (`src/common/utils/request-context.ts`), so services can read headers and `req.user` without receiving them as parameters (for example `requestContext.getStore()` in `user.service.ts:1786`) **[Confirmed]**.
- **Global exception filter.** `AllExceptionsFilter` turns thrown exceptions into the standard envelope. It does nothing if the response was already sent (`src/common/filters/exception.filter.ts:21`) **[Confirmed]**.

## Module map

| Module | Folder | Main service (lines) | Depends on (imports) |
|---|---|---|---|
| User | `src/user` | `user.service.ts` (5,433) | fields, role, academicyears, cohortAcademicYear, kafka, automatic-member, cache, S3, notification, JWT |
| Fields | `src/fields` | `fields.service.ts` (2,472) | cache |
| Cohort | `src/cohort` | `cohort.service.ts` (1,958) | fields, academicyears, cohortAcademicYear, cohortMembers, kafka, cache |
| Cohort members | `src/cohortMembers` | `cohortMembers.service.ts` (1,506) | academicyears, fields, user, kafka, cache |
| User–tenant mapping | `src/userTenantMapping` | 658 | user, fields, kafka, cache |
| Tenant | `src/tenant` | 558 | S3/file upload, cache |
| SSO | `src/sso` | 677 | user, role, fields, userTenantMapping, cache, HTTP |
| Cron | `src/cron` | 591 | `@nestjs/schedule`, kafka, userTenantMapping, cache |
| Kafka | `src/kafka` | 541 | kafkajs |
| Role / privilege / assign-role | `src/rbac/*` | 468 / 340 / 443 | cache |
| Assign-privilege | `src/rbac/assign-privilege` | — | **No service: both endpoints throw "Service not yet implemented"** (`assign-privilege.controller.ts:38-70`) **[Confirmed]** |
| Auth | `src/auth` | 196 | Keycloak, captcha, password encryption, user, throttler |
| AuthRbac | `src/authRbac` | 113 | user, role, `@nestjs/jwt` |
| Role-permission | `src/permissionRbac/rolePermissionMapping` | 185 | audit logger |
| Others | academicyears, cohortAcademicYear, forms, location, automatic-member | < 410 each | — |
| Cache | `src/cache` | 358 | cache-manager, Keyv, Redis |

The exact imports are listed in each `*.module.ts`.

## Cross-cutting concerns

### Response envelope
Every response built through `APIResponse` has the shape `{ id, ver: "1.0", ts, params: { resmsgid, status, err, errmsg, successmessage? }, responseCode, result }` **[Confirmed]**. Details are in [api/error-handling.md](../api/error-handling.md).

### Caching
`CacheService` provides read-through caching with namespaces such as `userlist:{tenantId}`, `user:{userId}`, `cohort:{tenantId}`, `fields:{tenantId}` and `tenant`. Writes invalidate namespaces. It is **disabled by default** (`CACHE_ENABLED` defaults to `false`, `src/cache/cache.config.ts:32`). The provider is `memory` or `redis`. Each cache operation has a 150 ms timeout, and a circuit breaker opens after 5 failures and cools down for 30 s **[Confirmed]**. A Redis outage falls back to database reads and does not fail `/health` (`src/health.controller.ts:15-16`).

| Namespace | TTL | Source |
|---|---|---|
| `tenant` | 1 h | `tenant.service.ts:16` |
| `userlist:{tenantId}` | 3 min | `user.service.ts:74` |
| `user:{userId}` (user core row) | 15 min | `user.service.ts:75` |
| `cohort:{tenantId}` | 5 min | `cohort.service.ts:33` |
| `cohortmember:{tenantId}` | 3 min | `cohortMembers.service.ts:31` |
| `ufields:{userId}` | 1 h | `fields.service.ts:34` |
| `userfilter` | 5 min | `fields.service.ts:35` |
| `fields:{tenantId}` / `fields:global` | 1 h | `fields.service.ts:36` |
| `form:{tenantId}` | 1 h | `forms.service.ts:15` |
| `usertenant:{userId}`, `userroles:{userId}` | 10 min | `user-tenant-mapping.service.ts:343`, `assign-role.service.ts:194` |

### Logging and audit
- **Application logs:** Winston writing to the console in a custom JSON format (`src/common/logger/LoggerUtil.ts`), alongside Nest's `Logger` in some services (`sso`, `kafka`, `cron`). In Kubernetes, a Fluent Bit sidecar ships logs to CloudWatch (`manifest/backend.yaml`) **[Confirmed]**.
- **Audit events:** `@tekdi/audit-logger` is configured with topic `audit.events` (`app.module.ts:46-49`). It is used only in `user.service.ts` and `role-permission-mapping.service.ts` **[Confirmed]**.

### Events
Domain events are published to Kafka **after** the HTTP response in most flows (fire-and-forget with `.catch` logging). A publish failure does not fail the request **[Confirmed]**, but the event is lost; there is no outbox or retry beyond kafkajs's own 8 retries. See [integration-overview.md](integration-overview.md).

### Transactions
No TypeORM transaction or `QueryRunner` usage was found in `src/` **[Confirmed by search]**. Multi-step writes (user creation, user deletion, cron assignment) run as separate statements. See the [technical debt register](../technical-debt/technical-debt-register.md) (TD-05).

### Dead or unused code (for reviewers)
- `src/middleware/permission.middleware.ts`: imported in `app.module.ts:28` but never applied **[Confirmed]**
- `src/adapters/postgres/user-adapter.ts`: empty file (0 lines) **[Confirmed]**
- `src/constants/routeconfig.js`: not imported anywhere **[Confirmed]**
- `src/utils/response.ts` and `src/utils/response-interface.ts`: not imported anywhere, so dead code **[Confirmed by search]**
- `src/success-response.ts`, `src/error-response.ts`, `src/error-response-typeorm.ts`: older response helpers, still imported by `user`, `fields`, `userTenantMapping`, `privilege` and `assign-role` services alongside the newer `src/common/responses/response.ts` — two response styles coexist **[Confirmed]**
- `src/location/dto/location-search.dto.ts`: empty file **[Confirmed]**
