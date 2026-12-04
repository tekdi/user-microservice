# Migrations

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Documents the migration files in the repository and how (or whether) they are run.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Migration files

| File | Timestamp | What it does | Transaction |
|---|---|---|---|
| `migrations/1749513600000-AddTrgmIndexOnUsersNameAndUsername.ts` | 1749513600000 (≈ June 2025) | `CREATE EXTENSION IF NOT EXISTS pg_trgm`; GIN trigram indexes on `Users.name` and `Users.username`; `down()` drops both indexes (not the extension) | Default (transactional) |
| `migrations/1761600000000-AddLowerUsernameIndexOnUsers.ts` | 1761600000000 (≈ Oct 2025) | `CREATE INDEX CONCURRENTLY idx_users_username_lower_prefix ON "Users"(LOWER(username) text_pattern_ops)` | `transaction = false` (required for `CONCURRENTLY`) |

The dates are derived from the timestamp prefix in the class name **[Inferred]**.

## How migrations are run

**Not established in this repository [Confirmed by absence]:**
- No TypeORM `DataSource` / `ormconfig` file for the CLI
- No `migration:run` or `typeorm` script in `package.json`
- `migrations` is not passed to `TypeOrmModule.forRootAsync` (`src/common/database.module.ts`), so the app does not run them at startup
- No CI/CD step runs migrations (`.github/workflows/*`)

So these files are applied by some manual or external process **[Needs confirmation]**. Both are idempotent (`IF NOT EXISTS`), so re-running them is safe.

## Base schema history

The creation of all 18 tables is **not** captured in Git. Schema changes before (or outside) these two migrations, such as new enum values in `MemberStatus` or new columns like `Users.lastLogin`, are only visible as entity changes in `git log -p src/**/entities`. **[Needs confirmation]**: where the authoritative DDL lives, and how new columns are deployed to QA and production.

> Do not run migrations as part of documentation work (brief §2.7).
