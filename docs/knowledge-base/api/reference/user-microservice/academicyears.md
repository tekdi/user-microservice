# API reference — academicyears

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `academicyears` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `AcademicyearsController` ([`src/academicyears/academicyears.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/academicyears/academicyears.controller.ts#L1))

## `POST /user/v1/academicyears/create`

- **Handler:** `AcademicyearsController.createAcademicYears()` — [`src/academicyears/academicyears.controller.ts:42`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/academicyears/academicyears.controller.ts#L42)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger)
- **Validation pipes:** `new ValidationPipe({ transform: true })`, `new DateValidationPipe()`
- **Delegates to:** `academicYearService.createAcademicYear()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`AcademicYearDto`** — [`src/academicyears/dto/academicyears-create.dto.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/academicyears/dto/academicyears-create.dto.ts#L4)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `startDate` | `string` | Yes | `IsNotEmpty`, `IsDateString({}, { message: "startDate must be in ISO 8601 format (e.g., YYYY-MM-DD)" })` |
| `endDate` | `string` | Yes | `IsDateString({}, { message: "endDate must be in ISO 8601 format (e.g., YYYY-MM-DD)" })` |
| `isActive` | `boolean` | No | _none_ |
| `session` | `string` | Not validated | _none_ |
| `tenantId` | `string` | Not validated | _none_ |
| `createdBy` | `string` | Yes | `IsUUID("4", { message: "createdBy must be a valid UUID" })` |
| `updatedBy` | `string` | Yes | `IsUUID("4", { message: "updatedBy must be a valid UUID" })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/academicyears/list`

- **Handler:** `AcademicyearsController.getAcademicYearList()` — [`src/academicyears/academicyears.controller.ts:63`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/academicyears/academicyears.controller.ts#L63)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger)
- **Validation pipes:** `new ValidationPipe({ transform: true })`
- **Delegates to:** `academicYearService.getAcademicYearList()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`AcademicYearSearchDto`** — [`src/academicyears/dto/academicyears-search.dto.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/academicyears/dto/academicyears-search.dto.ts#L4)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `isActive` | `boolean` | No | `IsBoolean` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `GET /user/v1/academicyears/:id`

- **Handler:** `AcademicyearsController.getAcademicYearById()` — [`src/academicyears/academicyears.controller.ts:84`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/academicyears/academicyears.controller.ts#L84)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Path parameters:** `id` (new ParseUUIDPipe())
- **Delegates to:** `academicYearService.getAcademicYearById()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

