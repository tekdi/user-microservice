# API reference — fields

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Endpoint-level reference for the `fields` module, generated from controller and DTO source code. Response bodies are not listed unless confirmed in code; all responses use the envelope described in [error-handling.md](../../error-handling.md).
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

Controllers in this module: `FieldsController` ([`src/fields/fields.controller.ts:1`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L1))

## `POST /user/v1/fields/create`

- **Handler:** `FieldsController.createFields()` — [`src/fields/fields.controller.ts:53`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L53)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `fieldsService.createFields()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`FieldsDto`** — [`src/fields/dto/fields.dto.ts:12`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/dto/fields.dto.ts#L12)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `fieldId` | `string` | Not validated | _none_ |
| `name` | `string` | Not validated | _none_ |
| `label` | `string` | Not validated | _none_ |
| `context` | `string` | Not validated | _none_ |
| `contextType` | `string` | Not validated | _none_ |
| `type` | `string` | Yes | `IsEnum(FieldType)` |
| `ordering` | `number` | Not validated | _none_ |
| `tenantId` | `string` | Not validated | _none_ |
| `fieldParams` | `object` | Not validated | _none_ |
| `fieldAttributes` | `object` | Not validated | _none_ |
| `sourceDetails` | `object` | Not validated | _none_ |
| `dependsOn` | `string` | Not validated | _none_ |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `PATCH /user/v1/fields/update/:fieldId`

- **Handler:** `FieldsController.updateFields()` — [`src/fields/fields.controller.ts:71`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L71)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Path parameters:** `fieldId`
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `fieldsService.updateFields()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`FieldsUpdateDto`** — [`src/fields/dto/fields-update.dto.ts:40`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/dto/fields-update.dto.ts#L40)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `fieldId` | `string` | Not validated | _none_ |
| `name` | `string` | Not validated | _none_ |
| `label` | `string` | Not validated | _none_ |
| `context` | `string` | Not validated | _none_ |
| `contextType` | `string` | Not validated | _none_ |
| `type` | `string` | Yes | `IsEnum(FieldType, { message: 'type must be a valid enum value' })`, `ValidateIf((o) => o.type !== undefined)` |
| `ordering` | `number` | Not validated | _none_ |
| `required` | `boolean` | Not validated | _none_ |
| `tenantId` | `string` | Not validated | _none_ |
| `fieldParams` | `FieldParams` | Unclear (only `@ValidateNested`) | `ValidateNested`, `ValidateIf((o) => o.fieldParams !== undefined)` |
| `fieldAttributes` | `object` | Not validated | _none_ |
| `sourceDetails` | `object` | Not validated | _none_ |
| `dependsOn` | `string` | Not validated | _none_ |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`FieldParams`** — [`src/fields/dto/fields-update.dto.ts:20`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/dto/fields-update.dto.ts#L20)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `isCreate` | `boolean` | Yes | `IsBoolean`, `IsDefined` |
| `options` | `{ name: string; value: string }[]` | No | `IsObject({ each: true })` |

## `POST /user/v1/fields/search`

- **Handler:** `FieldsController.searchFields()` — [`src/fields/fields.controller.ts:89`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L89)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Headers:** `tenantid` (read in handler; declared in Swagger)
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `fieldsService.searchFields()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`FieldsSearchDto`** — [`src/fields/dto/fields-search.dto.ts:47`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/dto/fields-search.dto.ts#L47)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `limit` | `number` | No | `IsNotEmpty`, `IsNumber({}, { message: "Limit must be a number" })` |
| `offset` | `number` | Not validated | _none_ |
| `filters` | `FieldsFilterDto` | Unclear (only `@ValidateNested`) | `ValidateNested({ each: true })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`FieldsFilterDto`** — [`src/fields/dto/fields-search.dto.ts:17`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/dto/fields-search.dto.ts#L17)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `context` | `string` | No | `IsString` |
| `contextType` | `string` | No | `IsString` |
| `fieldId` | `string` | No | `IsUUID` |
| `name` | `string` | No | `IsString` |
| `type` | `string[]` | No | _none_ |
| `tenantId` | `string` | No | `IsUUID` |

## `POST /user/v1/fields/values/create`

- **Handler:** `FieldsController.createFieldValues()` — [`src/fields/fields.controller.ts:114`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L114)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `fieldsService.createFieldValues()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`FieldValuesDto`** — [`src/fields/dto/field-values.dto.ts:11`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/dto/field-values.dto.ts#L11)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `createdAt` | `Date` | Not validated | _none_ |
| `updatedAt` | `Date` | Not validated | _none_ |
| `fieldId` | `string` | Not validated | _none_ |
| `value` | `string` | Not validated | _none_ |
| `itemId` | `string` | Not validated | _none_ |
| `createdBy` | `string` | Not validated | _none_ |
| `updatedBy` | `string` | Not validated | _none_ |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/fields/values/search`

- **Handler:** `FieldsController.searchFieldValues()` — [`src/fields/fields.controller.ts:134`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L134)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Validation pipes:** none on this handler, and the global `ValidationPipe` is disabled in `src/main.ts` (lines 55–61). DTO decorators are therefore **not enforced** for this request body. **[Inferred]**
- **Delegates to:** `fieldsService.searchFieldValues()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`FieldValuesSearchDto`** — [`src/fields/dto/field-values-search.dto.ts:5`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/dto/field-values-search.dto.ts#L5)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `limit` | `string` | Not validated | _none_ |
| `page` | `number` | Not validated | _none_ |
| `filters` | `object` | Not validated | _none_ |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `POST /user/v1/fields/options/read`

- **Handler:** `FieldsController.getFieldOptions()` — [`src/fields/fields.controller.ts:154`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L154)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Validation pipes:** `new ValidationPipe()`
- **Delegates to:** `fieldsService.getFieldOptions()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`FieldsOptionsSearchDto`** — [`src/fields/dto/fields-search.dto.ts:82`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/dto/fields-search.dto.ts#L82)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `limit` | `number` | No | `IsNumber({}, { message: "Limit must be a number" })` |
| `offset` | `number` | No | `IsNumber({}, { message: "Offset must be a number" })` |
| `fieldName` | `string` | Yes | `IsNotEmpty` |
| `controllingfieldfk` | `string[]` | No | `IsNotEmpty`, `IsArray`, `IsNotEmpty({ each: true })` |
| `context` | `string` | No | `IsNotEmpty` |
| `contextType` | `string` | No | `IsNotEmpty` |
| `optionName` | `string` | No | `IsNotEmpty` |
| `sort` | `[string, string]` | No | `IsArray`, `ArrayMinSize(2, { message: "Sort array must contain exactly two elements" })`, `ArrayMaxSize(2, { message: "Sort array must contain exactly two elements" })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

## `DELETE /user/v1/fields/options/delete/:fieldName`

- **Handler:** `FieldsController.deleteFieldOptions()` — [`src/fields/fields.controller.ts:174`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L174)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Path parameters:** `fieldName`
- **Query parameters:** `option`: `string \| null`, `context`: `string \| null`, `contextType`: `string \| null`
- **Delegates to:** `fieldsService.deleteFieldOptions()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `GET /user/v1/fields/formFields`

- **Handler:** `FieldsController.getFormData()` — [`src/fields/fields.controller.ts:204`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L204)
- **Authentication:** None in this service **[Confirmed]**
- **Note:** No authentication guard is applied in this service. Whether an upstream gateway enforces authentication is **[Needs confirmation]**.
- **Query parameters:** `context`: `string \| null`, `contextType`: `string \| null`
- **Delegates to:** `fieldsService.getFormCustomField()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

## `DELETE /user/v1/fields/values/delete`

- **Handler:** `FieldsController.deleteFieldValues()` — [`src/fields/fields.controller.ts:227`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/fields.controller.ts#L227)
- **Authentication:** Keycloak JWT (Bearer) — guards: `JwtAuthGuard` **[Confirmed]**
- **Validation pipes:** `ValidationPipe`
- **Delegates to:** `fieldsService.deleteFieldValues()`
- **Response body:** envelope only confirmed; payload shape needs verification against a running environment.

**Request body**

**`FieldValuesDeleteDto`** — [`src/fields/dto/field-values-delete.dto.ts:32`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/dto/field-values-delete.dto.ts#L32)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `fieldValues` | `FieldValueDto[]` | Yes | `IsArray`, `ArrayNotEmpty`, `ValidateNested({ each: true })`, `ValidateNested({ each: true })` |

\* **Required** is derived from class-validator decorators: **Yes** = a validator rejects a missing value; **No** = `@IsOptional` or `?`; **Not validated** = no decorators, so the value is accepted or omitted freely; enforcement also depends on a `ValidationPipe` being applied to the handler.

**`FieldValueDto`** — [`src/fields/dto/field-values-delete.dto.ts:11`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/dto/field-values-delete.dto.ts#L11)

| Field | Type | Required* | Validation decorators |
|---|---|---|---|
| `fieldId` | `string` | Yes | `IsNotEmpty`, `IsString` |
| `itemId` | `string` | Yes | `IsNotEmpty`, `IsString` |

