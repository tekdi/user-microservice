# API reference — forms

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `forms` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `FormsController` ([`src/forms/forms.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/forms/forms.controller.ts#L1))

## `GET /user/v1/form/read`

- **Handler:** `FormsController.getFormData()` — [`src/forms/forms.controller.ts:34`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/forms/forms.controller.ts#L34)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Headers:** `tenantid` (read in handler; declared in Swagger)
- **Query parameters:** `(whole query object)`: `Record<string, any>`
- **Validation pipes:** `new ValidationPipe({ transform: true })`
- **Delegates to:** `formsService.getForm()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `POST /user/v1/form/create`

- **Handler:** `FormsController.createCohort()` — [`src/forms/forms.controller.ts:60`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/forms/forms.controller.ts#L60)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Caller identity:** taken from the `Authorization` header via `@GetUserId`, which decodes the JWT **without verifying its signature** ([`src/common/decorators/getUserId.decorator.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/common/decorators/getUserId.decorator.ts#L4)). A Bearer token is therefore required even where no guard is applied. **[Confirmed]**
- **Headers:** `tenantid` (read in handler; declared in Swagger)
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `formsService.createForm()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`FormCreateDto`** — [`src/forms/dto/form-create.dto.ts:10`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/forms/dto/form-create.dto.ts#L10)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `tenantId` | `string` | Not validated | _none_ |
| `title` | `string` | Yes | `IsString`, `IsNotEmpty` |
| `context` | `string` | Yes | `IsString`, `IsNotEmpty` |
| `contextType` | `string` | Yes | `IsString`, `IsNotEmpty` |
| `fields` | `any` | No | `IsObject`, `IsNotEmptyObject` |
| `createdBy` | `string` | Not validated | _none_ |
| `updatedBy` | `string` | Not validated | _none_ |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

