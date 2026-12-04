# Setup — user-microservice

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Step-by-step local setup based on the repository's package.json, Dockerfile and configuration code. Steps that were not executed are marked.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

> **Verification status:** these steps are derived from repository files. They were **not executed** during this documentation pass (no database, Keycloak or credentials were available), so every step is **[Inferred — unverified]** until a developer follows it. The brief requires a second developer to validate this guide.

## Prerequisites

| Tool | Version | Evidence |
|---|---|---|
| Node.js | ≥ 20 | `package.json` `engines.node`, Dockerfile `node:20` |
| npm | 10.8.2 (pinned in `engines`) | `package.json` |
| PostgreSQL | Version not specified; needs the `pg_trgm` extension for the migrations | `migrations/` |
| Keycloak | Version not specified; needs a realm, a client with a secret, admin credentials and the realm RSA public key | `configuration.md` |
| Git access | `@tekdi/audit-logger` is installed from GitHub (`github:tekdi/audit-logs#product-release1.0.0`) — `npm install` needs network access to GitHub | `package.json` |
| Optional | Redis (cache), Kafka (events), AWS S3 bucket, notification service | — |

## Steps

1. **Clone**
   ```bash
   git clone https://github.com/tekdi/user-microservice.git
   cd user-microservice
   git checkout sdbv_rbac_changes
   ```
2. **Install dependencies.** The Dockerfile uses `--legacy-peer-deps`, which indicates peer-dependency conflicts without it:
   ```bash
   npm install --legacy-peer-deps
   ```
3. **Create `.env`** in the repository root (git-ignored). Use the variable list in [configuration.md](configuration.md). `@nestjs/config` loads `.env` automatically (`ConfigModule.forRoot` in `app.module.ts`). Minimum for startup: the `POSTGRES_*` variables, `IMAGEPATH`, `KEYCLOAK_REALM_RSA_PUBLIC_KEY` and `RBAC_JWT_SECRET` (both Passport strategies read their key at startup) **[Inferred]**.
4. **Database schema.** The base schema is **not** in the repository. Obtain a schema-only dump from the team for a non-production environment and load it locally **[Needs confirmation: official procedure]**. Then apply the two index migrations manually if needed (there is no migration script — see [migrations.md](../../database/migrations.md)).
5. **Run**
   ```bash
   npm run start:dev      # watch mode
   # or
   npm run build && npm run start:prod
   ```
6. **Check**
   ```bash
   curl http://localhost:3000/health
   # Swagger: http://localhost:3000/swagger-docs
   ```

## Commands

| Command | What it does |
|---|---|
| `npm run build` | `rimraf dist` then `nest build` |
| `npm run start:dev` / `start:debug` | Watch mode / with inspector |
| `npm run start:prod` | `node dist/main` |
| `npm test` / `test:cov` | Jest unit tests (`src/**/*.spec.ts`) |
| `npm run test:e2e` | **Broken** — `test/jest-e2e.json` does not exist |
| `npm run lint` | ESLint **with `--fix`** — it modifies files |
| `npm run format` | Prettier write on `src` and `test` |

## Docker

```bash
docker build -t user-microservice .
docker run --env-file .env -p 3000:3000 user-microservice
```

The provided `docker-compose.yml` references an image `shiksha-backend-2.0` and an absolute server path for `env_file`. It is a server deployment file and **not usable for local development as-is** **[Confirmed]**.
