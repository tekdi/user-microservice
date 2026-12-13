# Dependency inventory

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Direct dependencies of the user-microservice, their use in code, and known advisories from npm audit run against the committed lock file.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Method

- Versions come from `package.json` (ranges) **[Confirmed]**.
- "Used in code" = number of files in `src/` or `scripts/` that import the package (search) **[Confirmed]**.
- Advisories: `npm audit --package-lock-only --omit=dev` run on 2026-11-30 against `package-lock.json` at commit `fb726eb`. **Advisories are not proof of exploitability**; many are transitive and in code paths this service may not use **[Confirmed run / Inferred relevance]**.

## Runtime dependencies

| Package | Declared | Role | Notes |
|---|---|---|---|
| `@nestjs/common`, `core`, `platform-express` | ^11.1.9 | Framework | `@nestjs/core` moderate advisory |
| `@nestjs/config` | ^4.0.2 | Env config | |
| `@nestjs/typeorm`, `typeorm` | ^11.0.0, ^0.3.27 | ORM | typeorm: 2 moderate advisories (one in `migration:generate` tooling, one in Update/SoftDelete query builders) |
| `pg` | ^8.16.3 | PostgreSQL driver | |
| `@nestjs/passport`, `passport`, `passport-jwt` | ^11.0.5, ^0.7.0, ^4.0.1 | JWT guards | `jws` (transitive) high advisory: HMAC verification |
| `@nestjs/jwt` | ^11.0.1 | RBAC and reset tokens | |
| `jwt-decode` | ^3.1.2 | Decodes tokens without verification (5 files) | Old major (v4 exists); see TD-04 |
| `@nestjs/throttler` | ^6.7.0 | Login rate limit | |
| `@nestjs/schedule` | ^6.0.1 | Cron | |
| `@nestjs/swagger` | ^11.2.3 | OpenAPI UI | |
| `@nestjs/axios`, `axios` | ^4.0.1, ^1.13.2 | HTTP clients (13 files use `@nestjs/axios`; `axios` directly in Keycloak, captcha, notification code) | **axios: many high/moderate advisories** in the resolved version |
| `@nestjs/cache-manager`, `cache-manager`, `keyv`, `@keyv/redis` | ^3.1.3, ^6.4.3, ^5.6.0, ^5.1.6 | Cache | |
| `kafkajs` | ^2.2.4 | Kafka producer | Upstream project is in maintenance-only status **[Needs confirmation]** |
| `@aws-sdk/client-s3`, `@aws-sdk/s3-presigned-post` | ^3.940.0 | S3 | transitive `fast-xml-parser` **critical** advisory |
| `multer`, `@types/multer` | ^2.0.2 | Uploads | multer: several high DoS advisories |
| `express` | ^4.21.2 | HTTP server | transitive `proxy-addr` **critical** (IP spoofing with trust subnets — the app uses `trust proxy 1` (hop count), so relevance is likely limited **[Inferred]**), `path-to-regexp`, `body-parser`, `qs` advisories |
| `class-validator`, `class-transformer` | ^0.14.3, ^0.5.1 | DTO validation | |
| `date-fns` | ^3.6.0 | Dates (2 files) | |
| `uuid` | ^11.1.0 | IDs | moderate advisory |
| `winston` | ^3.18.3 | Logging | |
| `@tekdi/audit-logger` | `github:tekdi/audit-logs#product-release1.0.0` | Audit events | Installed from a Git branch (not a pinned version or tag) — builds are not reproducible if the branch moves **[Inferred]** |
| `rxjs`, `reflect-metadata`, `dotenv`, `rimraf` | | Framework support | |

## Declared but not imported anywhere (candidates for removal) [Confirmed by search]

`node-cron`, `node-schedule`, `csv`, `csvtojson`, `graphql-tag`, `templates.js`, `in-memory-faceted-search`, `object-resolve-path`, `moment`, `form-data`, `swagger-ui-express`. (`moment`, `form-data`, `csv` and `node-cron` also appear in the audit's direct-dependency list, so removing them reduces the advisory count.) Verify that no dynamic `require` exists before removing.

## Dev dependencies of note

| Package | Declared | Note |
|---|---|---|
| `typescript` | ^4.9.5 | Old major (5.x current) |
| `jest`, `ts-jest`, `@types/jest` | ^27 | Old majors (29/30 current) |
| `eslint` | ^9.39.1 with `.eslintrc.js` | ESLint 9 defaults to flat config; whether `npm run lint` works with the legacy file is **[Needs confirmation]** |
| `@nestjs/schematics` | ^10.1.4 | Nest 11 project |

## Audit summary (production dependencies)

| Severity | Count |
|---|---|
| Critical | 2 (`proxy-addr`, `fast-xml-parser` — both transitive) |
| High | 35 |
| Moderate | 14 |
| Low | 0 |
| **Total** | **51** |

Direct dependencies flagged: `@aws-sdk/client-s3`, `@aws-sdk/s3-presigned-post`, `@nestjs/common`, `@nestjs/config`, `@nestjs/core`, `@nestjs/platform-express`, `@nestjs/swagger`, `@tekdi/audit-logger`, `axios`, `csv`, `express`, `form-data`, `moment`, `multer`, `node-cron`, `rimraf`, `typeorm`, `uuid`.

Re-run `npm audit` before acting; results change daily.
