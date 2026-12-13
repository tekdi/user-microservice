# Data dictionary — user-microservice

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Tables and columns as declared by the TypeORM entities in this repository. The real database schema is not in Git, so actual types, NOT NULL constraints, defaults, foreign keys and indexes must be verified against a schema dump.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

**Important [Inferred]:** entity declarations and the live schema may differ. Evidence: `Users.enrollmentId` is declared `nullable: false` with no default, yet `createUserInDatabase()` never sets it ([`src/user/user.service.ts:2324`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/user.service.ts#L2324)); and `Users.mobile` is a TypeScript `number` with no explicit column type, which TypeORM maps to `integer` — too small for 10-digit mobile numbers. Both would fail at runtime if the entity matched the database exactly. Treat every column below as "as declared in code".

Column "Nullable" shows the entity declaration: **Yes** when `nullable: true`, **No** when `nullable: false` or unspecified (TypeORM default), **—** for primary keys.

## `AcademicYears` (entity `AcademicYear`)

Source: [`src/academicyears/entities/academicyears-entity.ts:9`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/academicyears/entities/academicyears-entity.ts#L9)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `id` | `uuid` | — | Primary key, generated |
| `startDate` | `date` | No |  |
| `endDate` | `date` | No |  |
| `session` | `varchar(15)` | No |  |
| `createdAt` | `timestamp` | No | default "CURRENT_TIMESTAMP"; set on insert |
| `updatedAt` | `timestamp` | No | default "CURRENT_TIMESTAMP"; set on update |
| `createdBy` | `uuid` | Yes |  |
| `updatedBy` | `uuid` | Yes |  |
| `isActive` | `boolean` | No | default true |
| `tenantId` | `uuid` | No |  |

## `CohortAcademicYear` (entity `CohortAcademicYear`)

Source: [`src/cohortAcademicYear/entities/cohortAcademicYear.entity.ts:9`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortAcademicYear/entities/cohortAcademicYear.entity.ts#L9)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `cohortAcademicYearId` | `uuid` | — | Primary key, generated |
| `cohortId` | `uuid` | No |  |
| `academicYearId` | `uuid` | No |  |
| `createdBy` | `uuid` | No |  |
| `updatedBy` | `uuid` | No |  |
| `createdAt` | `date` | No | default "CURRENT_DATE"; set on insert |
| `updatedAt` | `date` | No | default "CURRENT_DATE"; set on update |

## `CohortMembers` (entity `CohortMembers`)

Source: [`src/cohortMembers/entities/cohort-member.entity.ts:22`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohortMembers/entities/cohort-member.entity.ts#L22)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `cohortMembershipId` | `uuid` | — | Primary key, generated |
| `cohortId` | `uuid` | No |  |
| `cohortAcademicYearId` | `uuid` | No |  |
| `userId` | `uuid` | No |  |
| `cohortMemberRole` | `varchar` | Yes |  |
| `createdAt` | `date` | No | default "CURRENT_DATE"; set on insert |
| `updatedAt` | `date` | No | default "CURRENT_DATE"; set on update |
| `createdBy` | `uuid` | Yes |  |
| `updatedBy` | `uuid` | Yes |  |
| `statusReason` | `varchar` | No |  |
| `status` | `enum` | No | default MemberStatus.ACTIVE; values: active, inactive, dropout, archived, reassigned, pending, in_training, course_completed, placed, retention_complete |

## `FieldValues` (entity `FieldValues`)

Source: [`src/fields/entities/fields-values.entity.ts:13`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/entities/fields-values.entity.ts#L13)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `fieldValuesId` | `uuid` | — | Primary key, generated |
| `value` | `varchar(255)` | No |  |
| `itemId` | `uuid` | No |  |
| `fieldId` | `uuid` | No |  |
| `tenantId` | `uuid` | Yes |  |
| `contextType` | `varchar` | Yes |  |
| `createdAt` | `timestamptz` | No | default "now()"; set on insert |
| `updatedAt` | `timestamptz` | No | default "now()"; set on update |
| `createdBy` | `uuid` | Yes |  |
| `updatedBy` | `uuid` | Yes |  |

ORM relations declared: `field` → ManyToOne(() => Fields, (field) => field.fieldValues) JoinColumn({ name: "fieldId" }). These are application-level relations; a matching database foreign key is **[Needs confirmation]**.

## `Tenants` (entity `Tenant`)

Source: [`src/tenant/entities/tenent.entity.ts:16`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/tenant/entities/tenent.entity.ts#L16)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `tenantId` | `uuid` | — | Primary key, generated |
| `name` | `text` | No |  |
| `type` | `text` | Yes |  |
| `domain` | `text` | Yes |  |
| `createdAt` | `timestamptz` | No | default "CURRENT_TIMESTAMP"; set on insert |
| `updatedAt` | `timestamptz` | No | default "CURRENT_TIMESTAMP"; set on update |
| `params` | `jsonb` | Yes |  |
| `programImages` | `json` | Yes |  |
| `description` | `text` | No |  |
| `status` | `enum` | No | default TenantStatus.ACTIVE; values: active, inactive, archived |
| `ordering` | `int4` | No |  |
| `programHead` | `text` | Yes |  |
| `templateId` | `varchar(255)` | Yes |  |
| `contentFramework` | `text` | No |  |
| `channelId` | `text` | No |  |
| `collectionFramework` | `text` | No |  |
| `createdBy` | `uuid` | Yes |  |
| `updatedBy` | `uuid` | Yes |  |
| `contentFilter` | `json` | Yes |  |
| `parentId` | `uuid` | Yes |  |

## `AutomaticMember` (entity `AutomaticMember`)

Source: [`src/automatic-member/entity/automatic-member.entity.ts:3`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/automatic-member/entity/automatic-member.entity.ts#L3)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `id` | `uuid` | — | Primary key, generated |
| `userId` | `uuid` | No |  |
| `rules` | `jsonb` | No |  |
| `tenantId` | `uuid` | No |  |
| `isActive` | _not declared_ (TS `boolean`) | No | default true |
| `createdAt` | `timestamp` | No | set on insert |

## `Cohort` (entity `Cohort`)

Source: [`src/cohort/entities/cohort.entity.ts:11`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/entities/cohort.entity.ts#L11)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `cohortId` | `uuid` | — | Primary key, generated |
| `parentId` | _not declared_ (TS `string`) | Yes |  |
| `name` | _not declared_ (TS `string`) | Yes |  |
| `type` | _not declared_ (TS `string`) | Yes |  |
| `status` | _not declared_ (TS `string`) | No |  |
| `image` | `json` | Yes |  |
| `referenceId` | _not declared_ (TS `string`) | Yes |  |
| `metadata` | _not declared_ (TS `string`) | Yes |  |
| `tenantId` | _not declared_ (TS `string`) | Yes |  |
| `programId` | _not declared_ (TS `string`) | Yes |  |
| `attendanceCaptureImage` | _not declared_ (TS `boolean`) | No |  |
| `createdAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on insert |
| `updatedAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on update |
| `createdBy` | _not declared_ (TS `string`) | No |  |
| `updatedBy` | _not declared_ (TS `string`) | No |  |

## `Fields` (entity `Fields`)

Source: [`src/fields/entities/fields.entity.ts:22`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/fields/entities/fields.entity.ts#L22)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `fieldId` | `uuid` | — | Primary key, generated |
| `assetId` | `varchar` | Yes |  |
| `context` | `varchar` | No |  |
| `groupId` | `varchar` | Yes |  |
| `name` | `varchar` | No |  |
| `label` | `varchar` | No |  |
| `defaultValue` | `varchar` | Yes |  |
| `type` | `enum` | No | default FieldType.TEXT; values: text, numeric, radio, drop_down, checkbox, json |
| `note` | `varchar` | Yes |  |
| `description` | `text` | Yes |  |
| `state` | `text` | No |  |
| `required` | `bool` | No |  |
| `ordering` | `int4` | No |  |
| `metadata` | `varchar` | Yes |  |
| `access` | `varchar` | Yes |  |
| `onlyUseInSubform` | `bool` | No |  |
| `tenantId` | `uuid` | No |  |
| `createdAt` | `timestamptz` | No | default "now()"; set on insert |
| `updatedAt` | `timestamptz` | No | default "now()"; set on update |
| `createdBy` | `varchar` | Yes |  |
| `updatedBy` | `varchar` | Yes |  |
| `contextId` | `uuid` | Yes |  |
| `render` | `varchar` | Yes |  |
| `contextType` | `varchar` | Yes |  |
| `fieldParams` | `jsonb` | Yes |  |
| `fieldAttributes` | `json` | Yes |  |
| `sourceDetails` | `jsonb` | Yes |  |
| `dependsOn` | `varchar` | No |  |

ORM relations declared: `fieldValues` → OneToMany(() => FieldValues, (fieldValues) => fieldValues.field) JoinColumn({ name: "fieldValuesId" }). These are application-level relations; a matching database foreign key is **[Needs confirmation]**.

## `forms` (entity `Form`)

Source: [`src/forms/entities/form.entity.ts:9`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/forms/entities/form.entity.ts#L9)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `formid` | `uuid` | — | Primary key, generated |
| `createdat` | `timestamptz` | No | set on insert |
| `updatedat` | `timestamptz` | No | set on update |
| `title` | `varchar(255)` | No |  |
| `tenantId` | `uuid` | No |  |
| `context` | `varchar(255)` | Yes |  |
| `contextType` | `varchar(50)` | Yes |  |
| `fields` | `jsonb` | Yes |  |
| `createdBy` | `uuid` | No |  |
| `updatedBy` | `uuid` | No |  |

## `location` (entity `Location`)

Source: [`src/location/entities/location.entity.ts:3`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/location/entities/location.entity.ts#L3)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `id` | `varchar` | — | Primary key, supplied by application |
| `code` | `varchar` | No |  |
| `name` | `varchar` | No |  |
| `parentid` | `varchar` | No |  |
| `type` | `varchar` | No |  |

## `Privileges` (entity `Privilege`)

Source: [`src/rbac/privilege/entities/privilege.entity.ts:10`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/privilege/entities/privilege.entity.ts#L10)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `privilegeId` | `uuid` | — | Primary key, generated |
| `title` | _not declared_ (TS `string`) | No | DB column name `name` |
| `code` | _not declared_ (TS `string`) | No |  |
| `createdAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on insert |
| `updatedAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on update |
| `createdBy` | _not declared_ (TS `string`) | No |  |
| `updatedBy` | _not declared_ (TS `string`) | No |  |

## `RolePermission` (entity `RolePermission`)

Source: [`src/permissionRbac/rolePermissionMapping/entities/rolePermissionMapping.ts:9`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/permissionRbac/rolePermissionMapping/entities/rolePermissionMapping.ts#L9)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `rolePermissionId` | `uuid` | — | Primary key, generated |
| `roleTitle` | _not declared_ (TS `string`) | No |  |
| `module` | _not declared_ (TS `string`) | No |  |
| `requestType` | _not declared_ (TS `string`) | No |  |
| `apiPath` | _not declared_ (TS `string`) | No |  |
| `createdBy` | `uuid` | No |  |
| `updatedBy` | `uuid` | No |  |
| `createdAt` | `timestamptz` | No | default "now()"; set on insert |
| `updatedAt` | `timestamptz` | No | default "now()"; set on update |

## `RolePrivilegesMapping` (entity `RolePrivilegeMapping`)

Source: [`src/rbac/assign-privilege/entities/assign-privilege.entity.ts:10`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-privilege/entities/assign-privilege.entity.ts#L10)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `rolePrivilegesId` | `uuid` | — | Primary key, generated |
| `roleId` | `uuid` | No |  |
| `tenantId` | `uuid` | No |  |
| `createdBy` | `uuid` | Yes |  |
| `updatedBy` | `uuid` | Yes |  |
| `createdAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on insert |
| `updatedAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on update |
| `privilegeId` | `uuid` | Yes |  |

## `Roles` (entity `Role`)

Source: [`src/rbac/role/entities/role.entity.ts:10`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/role/entities/role.entity.ts#L10)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `roleId` | `uuid` | — | Primary key, generated |
| `title` | _not declared_ (TS `string`) | No | DB column name `name` |
| `code` | _not declared_ (TS `string`) | No |  |
| `tenantId` | `uuid` | No |  |
| `createdAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on insert |
| `updatedAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on update |
| `createdBy` | _not declared_ (TS `string`) | No |  |
| `updatedBy` | _not declared_ (TS `string`) | No |  |

## `states` (entity `State`)

Source: [`src/cohort/entities/state.entity.ts:3`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/cohort/entities/state.entity.ts#L3)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `value` | `uuid` | — | Primary key, generated |
| `name` | _not declared_ (TS `string`) | Yes |  |

## `Tenants` (entity `Tenants`)

Source: [`src/userTenantMapping/entities/tenant.entity.ts:15`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/userTenantMapping/entities/tenant.entity.ts#L15)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `tenantId` | `uuid` | — | Primary key, generated |
| `name` | _not declared_ (TS `string`) | No |  |
| `domain` | _not declared_ (TS `string`) | No |  |
| `status` | `enum` | No | default TenantStatus.ACTIVE; values: active, inactive, archived |
| `parentId` | `uuid` | Yes |  |
| `createdBy` | `uuid` | Yes |  |
| `updatedBy` | `uuid` | Yes |  |
| `createdAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on insert |
| `updatedAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on update |

## `UserRolesMapping` (entity `UserRoleMapping`)

Source: [`src/rbac/assign-role/entities/assign-role.entity.ts:20`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/rbac/assign-role/entities/assign-role.entity.ts#L20)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `userRolesId` | `uuid` | — | Primary key, generated |
| `userId` | `uuid` | No |  |
| `tenantId` | `uuid` | No |  |
| `roleId` | `uuid` | No |  |
| `createdAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on insert |
| `updatedAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on update |
| `createdBy` | _not declared_ (TS `string`) | No |  |
| `updatedBy` | _not declared_ (TS `string`) | No |  |
| `status` | `enum` | No | default UserRoleMappingStatus.ACTIVE; values: active, archived |

## `Users` (entity `User`)

Source: [`src/user/entities/user-entity.ts:17`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/user/entities/user-entity.ts#L17)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `userId` | `uuid` | — | Primary key, supplied by application |
| `username` | _not declared_ (TS `string`) | No | unique (declared) |
| `firstName` | `varchar(50)` | No |  |
| `middleName` | `varchar(50)` | Yes |  |
| `lastName` | `varchar(50)` | No |  |
| `name` | `varchar(100)` | Yes |  |
| `gender` | `enum` | No | values: male, female, transgender |
| `enrollmentId` | `varchar(50)` | No |  |
| `dob` | `date` | Yes |  |
| `email` | _not declared_ (TS `string`) | Yes |  |
| `address` | _not declared_ (TS `string`) | Yes |  |
| `pincode` | _not declared_ (TS `string`) | Yes |  |
| `createdAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on insert |
| `updatedAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on update |
| `mobile` | _not declared_ (TS `number`) | Yes |  |
| `deviceId` | `text` array | Yes |  |
| `temporaryPassword` | _not declared_ (TS `boolean`) | No | default true |
| `createdBy` | _not declared_ (TS `string`) | Yes |  |
| `updatedBy` | _not declared_ (TS `string`) | Yes |  |
| `status` | `enum` | No | default UserStatus.ACTIVE; values: active, inactive, archived |
| `reason` | _not declared_ (TS `string`) | Yes |  |
| `lastLogin` | `timestamptz` | Yes |  |

ORM relations declared: `userTenantMapping` → OneToMany(() => UserTenantMapping, (userTenantMapping) => userTenantMapping.user). These are application-level relations; a matching database foreign key is **[Needs confirmation]**.

## `UserTenantMapping` (entity `UserTenantMapping`)

Source: [`src/userTenantMapping/entities/user-tenant-mapping.entity.ts:19`](https://github.com/tekdi/user-microservice/blob/fb726eb/src/userTenantMapping/entities/user-tenant-mapping.entity.ts#L19)

| Column | Declared type | Nullable | Default / notes |
|---|---|---|---|
| `Id` | `uuid` | — | Primary key, generated |
| `userId` | `uuid` | No |  |
| `tenantId` | `uuid` | No |  |
| `status` | `enum` | No | default UserTenantMappingStatus.ACTIVE; values: active, inactive, archived, pending |
| `reason` | `text` | Yes |  |
| `createdAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on insert |
| `updatedAt` | `timestamp with time zone` | No | default "CURRENT_TIMESTAMP"; set on update |
| `createdBy` | _not declared_ (TS `string`) | No |  |
| `updatedBy` | _not declared_ (TS `string`) | No |  |

ORM relations declared: `user` → ManyToOne(() => User, (user) => user.userTenantMapping) JoinColumn({ name: "userId" }). These are application-level relations; a matching database foreign key is **[Needs confirmation]**.

