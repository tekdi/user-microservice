# API reference — cohortAcademicYear

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `cohortAcademicYear` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `CohortAcademicYearController` ([`src/cohortAcademicYear/cohortAcademicYear.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortAcademicYear/cohortAcademicYear.controller.ts#L1))

## `POST /user/v1/cohort-academic-year/create`

- **Handler:** `CohortAcademicYearController.createCohortAcademicYear()` — [`src/cohortAcademicYear/cohortAcademicYear.controller.ts:24`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortAcademicYear/cohortAcademicYear.controller.ts#L24)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Caller identity:** taken from the `Authorization` header via `@GetUserId`, which decodes the JWT **without verifying its signature** ([`src/common/decorators/getUserId.decorator.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/common/decorators/getUserId.decorator.ts#L4)). A Bearer token is therefore required even where no guard is applied. **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger)
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `cohortAcademicYearService.createCohortAcademicYear()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`CohortAcademicYearDto`** — [`src/cohortAcademicYear/dto/cohort-academicyear.dto.ts:8`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortAcademicYear/dto/cohort-academicyear.dto.ts#L8)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `cohortId` | `string` | Yes | `IsNotEmpty`, `IsUUID(undefined, { message: "Cohort Id must be a valid UUID" })` |
| `academicYearId` | `string` | Yes | `IsNotEmpty`, `IsUUID(undefined, { message: "Academic Year Id must be a valid UUID" })` |
| `createdBy` | `string` | Not validated | _none_ |
| `updatedBy` | `string` | Not validated | _none_ |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

