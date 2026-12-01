# API reference — automatic-member

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `automatic-member` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `AutomaticMemberController` ([`src/automatic-member/automatic-member.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/automatic-member.controller.ts#L1))

## `POST /user/v1/automaticMember`

- **Handler:** `AutomaticMemberController.create()` — [`src/automatic-member/automatic-member.controller.ts:10`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/automatic-member.controller.ts#L10)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `automaticMemberService.create()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`CreateAutomaticMemberDto`** — [`src/automatic-member/dto/create-automatic-member.dto.ts:56`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/dto/create-automatic-member.dto.ts#L56)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `userId` | `string` | Yes | `IsUUID(undefined, { message: "User ID must be a valid UUID" })` |
| `rules` | `RulesDto` | Yes | `IsObject` |
| `tenantId` | `string` | Yes | `IsUUID(undefined, { message: "Tenant ID must be a valid UUID" })` |
| `isActive` | `boolean` | Yes | `IsBoolean` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`RulesDto`** — [`src/automatic-member/dto/create-automatic-member.dto.ts:37`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/dto/create-automatic-member.dto.ts#L37)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `condition` | `ConditionDto` | Yes | `IsObject` |
| `cohortField` | `string` | Yes | `IsString` |
| `allowedActions` | `AllowedActionsDto` | No | `IsObject` |

**`ConditionDto`** — [`src/automatic-member/dto/create-automatic-member.dto.ts:8`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/dto/create-automatic-member.dto.ts#L8)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `value` | `string` | Yes | `IsString` |
| `fieldId` | `string` | Yes | `IsUUID(undefined, { message: "Field ID must be a valid UUID" })` |
| `operator` | `string` | No | `IsString` |

**`AllowedActionsDto`** — [`src/automatic-member/dto/create-automatic-member.dto.ts:25`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/dto/create-automatic-member.dto.ts#L25)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `user` | `string[]` | No | `IsArray` |
| `cohort` | `string[]` | No | `IsArray` |

## `GET /user/v1/automaticMember`

- **Handler:** `AutomaticMemberController.findAll()` — [`src/automatic-member/automatic-member.controller.ts:16`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/automatic-member.controller.ts#L16)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Delegates to:** `automaticMemberService.findAll()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `GET /user/v1/automaticMember/:id`

- **Handler:** `AutomaticMemberController.findOne()` — [`src/automatic-member/automatic-member.controller.ts:21`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/automatic-member.controller.ts#L21)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Path parameters:** `id`
- **Delegates to:** `automaticMemberService.findOne()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `PATCH /user/v1/automaticMember/:id`

- **Handler:** `AutomaticMemberController.update()` — [`src/automatic-member/automatic-member.controller.ts:26`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/automatic-member.controller.ts#L26)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Path parameters:** `id`
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `automaticMemberService.update()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`UpdateAutomaticMemberDto`** — [`src/automatic-member/dto/update-automatic-member.dto.ts:4`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/dto/update-automatic-member.dto.ts#L4) (extends PartialType(CreateAutomaticMemberDto))

_No own properties; inherits from the parent DTO above._

## `DELETE /user/v1/automaticMember/:id`

- **Handler:** `AutomaticMemberController.remove()` — [`src/automatic-member/automatic-member.controller.ts:31`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/automatic-member.controller.ts#L31)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Path parameters:** `id`
- **Delegates to:** `automaticMemberService.remove()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

