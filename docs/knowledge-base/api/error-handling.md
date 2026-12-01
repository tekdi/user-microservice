# Error handling and response format

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Describes the response envelope, how errors are produced, and status-code conventions that API consumers must know.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Response envelope [Confirmed]

Built by `APIResponse` (`src/common/responses/response.ts`):

```json
{
  "id": "api.user.create",
  "ver": "1.0",
  "ts": "2026-11-30T10:00:00.000Z",
  "params": {
    "resmsgid": "<uuid>",
    "status": "successful | failed",
    "err": null,
    "errmsg": null,
    "successmessage": "…"
  },
  "responseCode": 200,
  "result": {}
}
```

- `id` is an API identifier from `src/common/utils/api-id.config.ts` (about 70 IDs such as `api.user.get`, `api.user.create`).
- On error: `params.status = "failed"`, `params.err` = a short code or exception name, `params.errmsg` = a message, `result = {}`.
- The values shown above illustrate the structure only; they are not a captured response.

`GET /health` uses its own shape (`id: "api.content.health"`, `ver: "3.0"`, `result.checks[]`, `result.healthy`) (`src/health.controller.ts`) **[Confirmed]**.

## How errors are produced [Confirmed]

1. **Services return `APIResponse.error(...)`** directly with an explicit status (the most common path).
2. **Thrown exceptions** (for example `BadRequestException` from `@GetTenantId`, ValidationPipe failures, `NotFoundException` on bad login) are caught by `AllExceptionsFilter`:
   - The global instance has **no API id**, so `id` is empty in those responses (`main.ts:75`).
   - 54 handlers add `@UseFilters(new AllExceptionsFilter(APIID.X))` to get a proper `id` (for example 14 in `user.controller.ts`).
   - Non-HTTP exceptions become 500 "Internal server error".
   - Validation errors: `errmsg` contains class-validator's message list.
3. If a response was already sent, the filter does nothing (prevents `ERR_HTTP_HEADERS_SENT`).

## Status-code conventions and quirks

| Situation | Status | Evidence |
|---|---|---|
| Wrong username/password at login | **404** | `auth.service.ts:79-80` |
| CAPTCHA failed | 400 | `auth.service.ts:45-48` |
| Missing/invalid token on guarded route | 401 (Passport) | `JwtAuthGuard` |
| Non-learner registration without a valid token | 401 | `user.service.ts:1874-1904` |
| Duplicate (cohort member, tenant name, Keycloak user) | 409 | services |
| Domain mismatch in hierarchy view | 403 | `user.service.ts:506-517` |
| SSO users who already have a password calling `set-password` | 403 | `user.service.ts:2790-2797` |
| Notification service unreachable | 503 | `notification.axios.ts:33-37` |
| Unexpected errors | 500, often with the raw error message in `params.err` (for example `Error : <message>`) | many services |

Some services put the numeric status as a **string** in `params.err` (for example `HttpStatus.NOT_FOUND.toLocaleString()` → `"404"`, `cohortMembers.service.ts:593`) **[Confirmed]**. Clients should rely on the HTTP status, not `params.err`.

## Two response helper styles

Newer code uses `src/common/responses/response.ts`. Older helpers (`src/success-response.ts`, `src/error-response.ts`, `src/error-response-typeorm.ts`) are still imported by some services, so a few responses may differ in shape **[Confirmed — imports exist; exact responses need verification]**.

## Logging of errors

Errors are logged through `LoggerUtil.error(message, error, apiId)` to the console in JSON. `LoggerUtil` sanitises values (`sanitizeLogValue`, `LoggerUtil.ts:6-24`). Some log lines include user context such as username and email (for example `user.service.ts:1790-1803`) **[Confirmed]**. See TD-14.
