# Workflow: user registration (create user)

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Reverse-engineered flow of POST /user/v1/create — how a user is created in Keycloak and the database and mapped to tenants, roles and cohorts.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Trigger and actors

- **Entry point:** `POST /user/v1/create` → `UserController.createUser()` (`src/user/user.controller.ts:122`) → `UserService.createUser()` (`src/user/user.service.ts:1781`) **[Confirmed]**
- **Actors:** learner self-registration (no token), or an authenticated staff/admin creating a non-learner user (token required) **[Confirmed — `user.service.ts:1859-1912`]**
- **Headers:** `academicyearid` (optional, needed when `cohortIds` are supplied); `authorization` (required only for non-learner roles)

## Sequence

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant U as UserService
    participant F as FieldsService
    participant KC as Keycloak Admin API
    participant DB as PostgreSQL
    participant K as Kafka
    C->>U: POST /create (UserCreateDto, academicyearid?)
    U->>F: validateCustomField (if customFields)
    U->>U: validateRequestBody (email, mobile, dob, tenants, roles, cohorts in academic year)
    alt any role code != "learner"
        U->>U: verify Bearer token with KEYCLOAK_REALM_RSA_PUBLIC_KEY (else 401)
    end
    U->>U: decrypt password if RSA-encrypted
    U->>KC: get admin token (username/password grant)
    U->>KC: create user (role title attached)
    KC-->>U: 201 + Location header (new user id) / 409 conflict
    U->>DB: INSERT Users (userId = Keycloak id)
    loop each tenantCohortRoleMapping
        U->>DB: SELECT CohortAcademicYear (per cohortId)
        U->>DB: INSERT CohortMembers
        U->>DB: INSERT/UPDATE UserRolesMapping, UserTenantMapping
    end
    U->>F: updateUserCustomFields → FieldValues
    U->>U: audit event + cache invalidation
    U-->>C: 201 success envelope
    U-)K: USER_CREATED (fire-and-forget)
```

## Main steps with evidence

| # | Step | Evidence |
|---|---|---|
| 1 | Custom-field validation against field definitions | `user.service.ts:1812-1831`, `validateCustomField` at `:3008` |
| 2 | Body validation: email format, 10-digit mobile, DOB, tenant exists, role exists **for that tenant**, cohorts exist in the given academic year; an academic year is required when `cohortIds` are present | `validateRequestBody` `:2173-2277` |
| 3 | **Role gate:** if any requested role code is not `learner`, a valid Keycloak access token is required (401 otherwise); `createdBy`/`updatedBy` are taken from the token's `sub` | `:1859-1912` |
| 4 | Automatic-member pre-check (when `automaticMember.value === true` and `cohortIds` are supplied → rejected) | `:1916-1932` |
| 5 | Password: accepts an RSA-OAEP-encrypted value (client fetches `GET /auth/public-key`) **or plaintext** "during rollout" | `:1933-1938`, `password-encryption.service.ts` |
| 6 | Create the user in Keycloak with an admin token; 409 → "username exists" error | `:1939-2000`, `keycloak.adapter.util.ts:100-125` |
| 7 | `Users.userId` = the ID Keycloak returns (parsed from the `Location` header) | `user.service.ts:2018`, `keycloak.adapter.util.ts:119` |
| 8 | Insert `Users`; then per tenant mapping: cohort membership, role mapping, tenant mapping (`automaticMemberMapping` instead, if automatic membership is on) | `createUserInDatabase` `:2324-2355`, `tenantCohortRollMapping` `:2357` |
| 9 | Save custom-field values (`FieldValues`), invalidate `ufields:{userId}` and `userfilter` | `:2041-2093` |
| 10 | Audit log, success response (201), then publish `USER_CREATED` asynchronously | `:2105-2140` |

## Business rules found in code

- **Learner self-registration is public; other roles need a token** **[Confirmed]**. The token is only verified, not authorised: any valid realm token can register a user with any role, including admin roles **[Inferred]**. **[Needs confirmation]**: whether this is intended.
- **Root tenant replacement:** when a mapping is created through `POST /user-tenant` (`userType = true`), a user whose existing tenant and role mapping points to a *root* tenant (`parentId IS NULL`) has that row **moved** to the new tenant instead of a new row being added (`handleTenantMappingForUser` / `handleRoleMappingForUser`, `user.service.ts:2480-2572`) **[Confirmed]**. User creation itself calls without this flag, so new rows are always inserted.
- Duplicate active tenant mappings are skipped; non-active ones are updated with the provided status (`:2549-2565`) **[Confirmed]**.

## Failure paths

- Keycloak error strings or non-201 responses → error envelope; nothing is written to the database **[Confirmed]**.
- **The database steps are not in a transaction.** If a step after the Keycloak create fails (for example cohort membership), the Keycloak user and a partial set of database rows remain. There is no compensation or rollback **[Inferred from code]**. Re-trying with the same username then fails with 409 from Keycloak **[Inferred]**.
- `tenantCohortRollMapping` reads `getCohortAcademicYearId[0]["cohortAcademicYearId"]`. If no row is found this throws a `TypeError`, which surfaces as a 500 **[Inferred]**.
- Kafka publish failures are logged only.

## Tables

Writes: `Users`, `CohortMembers`, `UserRolesMapping`, `UserTenantMapping`, `FieldValues`, `AutomaticMember` (automatic mode). Reads: `Tenants`, `Roles`, `Cohort`, `CohortAcademicYear`, `AcademicYears`, `Fields`.

## Questions for the project team

1. Should any valid realm token be allowed to create users with privileged roles? **[Needs confirmation]**
2. When will plaintext password acceptance be removed (the "rollout" mentioned in code)? **[Needs confirmation]**
3. How are orphaned Keycloak users (created when a database step fails) detected and cleaned up today? **[Needs confirmation]**
