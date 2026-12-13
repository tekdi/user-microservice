# Workflow: user update and deletion

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** What happens when a user profile is updated or a user is deleted, including Keycloak synchronisation.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Update — `PATCH /user/v1/update/:userid` (`user.service.ts:1364`)

- **Guard:** Keycloak JWT. The caller ID (`loginUserId`) comes from `@GetUserId` and is stored as `updatedBy` **[Confirmed]**.
- **No ownership or role check:** any authenticated user can update any `userid` **[Confirmed — no comparison of `loginUserId` with `userid` or role check in `user.controller.ts:160-186` / `updateUser`]**. Whether the gateway restricts this is **[Needs confirmation]**.

Steps **[Confirmed]**:
1. Load the user (400 if missing).
2. If username, first/last name or email changed → update Keycloak first; `exists` → 409 (`:1401-1440`).
3. Handle the `deviceId` add/remove action (`ActionType.ADD/REMOVE`, `:1387-1395`).
4. Update the `Users` row; if `status` changed → **asynchronously** enable or disable the user in Keycloak (`syncUserStatusWithKeycloak`, `:1455-1468`, `:1703`).
5. Update editable custom fields for the tenant, then invalidate `ufields`, `user`, `userlist` caches.
6. Automatic-member switching if the governing field changed (`:1540-1570`).
7. Respond, then publish `USER_UPDATED`.

The Keycloak status sync is fire-and-forget. If it fails, the database says `inactive` but the user can still log in to Keycloak **[Inferred]**.

## Delete — `DELETE /user/v1/delete/:userId` (`user.service.ts:3121`)

```mermaid
sequenceDiagram
    autonumber
    participant C as Caller (any valid JWT)
    participant U as UserService
    participant DB as PostgreSQL
    participant KC as Keycloak
    participant K as Kafka
    C->>U: DELETE /delete/:userId
    U->>DB: find user (404 if missing)
    U->>DB: DELETE CohortMembers, UserTenantMapping, UserRolesMapping, FieldValues (userId)
    U->>DB: DELETE Users
    U->>U: invalidate caches
    U->>KC: admin token, DELETE /users/{id}
    U-->>C: 200
    U-)K: USER_DELETED
```

- **Hard delete** across five tables, **without a transaction**, then Keycloak (`:3159-3200`) **[Confirmed]**.
- If the Keycloak delete fails after the database rows are gone, the identity remains in Keycloak with no profile **[Inferred]**.
- Deletion is global (all tenants), not scoped to the caller's tenant **[Confirmed]**.
- No ownership or role check (same as update) **[Confirmed]**.
- History (memberships, field values) is lost. Downstream services must rely on the `USER_DELETED` event **[Inferred]**.

## Questions for the project team

1. Who is allowed to update or delete users, and where is that enforced? **[Needs confirmation]**
2. Is hard deletion required (for example for data-protection requests), or should users be archived (`UserStatus.ARCHIVED` exists)? **[Needs confirmation]**
