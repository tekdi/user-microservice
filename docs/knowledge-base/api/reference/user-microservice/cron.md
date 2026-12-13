# API reference — cron

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `cron` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `CronController` ([`src/cron/cron.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cron/cron.controller.ts#L1))

## `POST /user/v1/cron/navapatham/assign-students`

- **Handler:** `CronController.triggerAssignStudents()` — [`src/cron/cron.controller.ts:24`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cron/cron.controller.ts#L24)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Delegates to:** `cronService.assignStudentsToBatches()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `POST /user/v1/cron/pragyanpath/map-users`

- **Handler:** `CronController.triggerMapPrathaUsers()` — [`src/cron/cron.controller.ts:51`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cron/cron.controller.ts#L51)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Delegates to:** `cronService.mapPrathaUsersToTenant()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

