# API reference — location

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `location` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `LocationController` ([`src/location/location.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/location/location.controller.ts#L1))

## `POST /user/v1/locations`

- **Handler:** `LocationController.create()` — [`src/location/location.controller.ts:19`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/location/location.controller.ts#L19)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `locationService.create()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`CreateLocationDto`** — [`src/location/dto/location-create.dto.ts:3`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/location/dto/location-create.dto.ts#L3)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `code` | `string` | Yes | `IsNotEmpty` |
| `name` | `string` | Yes | `IsNotEmpty` |
| `parentid` | `string` | No | _none_ |
| `type` | `string` | Yes | `IsNotEmpty` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `GET /user/v1/locations/:id`

- **Handler:** `LocationController.findOne()` — [`src/location/location.controller.ts:27`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/location/location.controller.ts#L27)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Path parameters:** `id`
- **Delegates to:** `locationService.findLocation()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `PATCH /user/v1/locations/update/:id`

- **Handler:** `LocationController.update()` — [`src/location/location.controller.ts:35`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/location/location.controller.ts#L35)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Path parameters:** `id`
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `locationService.update()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

Body typed as `any` — no DTO class, so no validation rules are declared.

## `DELETE /user/v1/locations/delete/:id`

- **Handler:** `LocationController.remove()` — [`src/location/location.controller.ts:44`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/location/location.controller.ts#L44)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Path parameters:** `id`
- **Delegates to:** `locationService.remove()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `POST /user/v1/locations/search`

- **Handler:** `LocationController.search()` — [`src/location/location.controller.ts:52`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/location/location.controller.ts#L52)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `locationService.filter()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

Body typed as `any` — no DTO class, so no validation rules are declared.

