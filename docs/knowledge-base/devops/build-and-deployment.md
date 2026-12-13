# Build and deployment

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Documents how the user-microservice is built and deployed, based only on CI/CD and infrastructure files in the repository.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Pipelines in the repository

| Pipeline | Trigger | What it does | File |
|---|---|---|---|
| **Dev deploy** | Push to `sdbv_rbac_changes` | SSH to the dev/QA EC2 host (`appleboy/ssh-action`), `cd` into the target dir, rewrite `.env` from secret `DEV_ENV`, run `./deploy.sh` | `.github/workflows/dev-deployment.yaml` **[Confirmed]** |
| **Image build** | Git tag `v*`, or manual (`environment`: qa/prod, `tag`) | Build the Docker image, push to AWS ECR (`secrets.ECR_REPOSITORY:<tag>`) | `.github/workflows/build.yaml` **[Confirmed]** |
| **EKS deploy** | Manual (`environment`, `tag`) | Decode secret `ENV_FILE_CONTENT_BACKEND` into `manifest/configmap.yaml`, `envsubst` image tag into `manifest/backend.yaml`, `kubectl apply` to namespace `microservices` (prod) or `microservices-qa`, `rollout restart`, `rollout status` | `.github/workflows/qa-prod-deployment.yaml` **[Confirmed]** |
| Jenkins | — | Builds `tekdi/shiksha-backend` branch `Shiksha-2.0` and runs `docker-compose up` | `Jenkinsfile` — **references a different repository; probably stale** **[Inferred]** |

```mermaid
flowchart LR
    D[Push to sdbv_rbac_changes] --> DEV["SSH → dev host\n.env from DEV_ENV\n./deploy.sh"]
    T[Tag v* / manual] --> B[Docker build] --> ECR[(AWS ECR)]
    M["Manual: env + tag"] --> CM["configmap from\nENV_FILE_CONTENT_BACKEND"] --> K["kubectl apply\nmicroservices / microservices-qa"]
    ECR --> K
```

## Observations [Confirmed unless marked]

- **No CI quality gate:** no workflow runs `npm test`, `npm run lint` or `npm run build` before deploying. The dev deploy runs on every push.
- `deploy.sh` is **not in the repository**; what it does on the dev host is **[Needs confirmation]**.
- The EKS deploy writes secret material to `manifest/configmap.yaml` and applies it as a resource. The workflow file name says "ConfigMap", while the Deployment reads `secretRef: backend-service-config`. Whether the decoded file is a `Secret` or a `ConfigMap` is **[Needs confirmation]**. A ConfigMap would store secrets unencrypted and be readable more broadly.
- The dev deploy writes `echo '${{ secrets.DEV_ENV }}"' > .env`. Note the stray `"` after the closing quote, which appends a double-quote character to the file **[Confirmed]**. Effect **[Inferred]**: the last variable's value ends with `"`.
- `build.yaml` uses `actions/checkout@v2` (old); the deploy uses `@v4`.
- There is no image vulnerability scan, SBOM or tests in the pipelines.

## Docker image

`Dockerfile` (single stage, `node:20`): `npm install --legacy-peer-deps` → copy the source → `npm run build` → `EXPOSE 3000` → `CMD ["npm","start"]` **[Confirmed]**.

- `npm start` is `nest start`, which compiles and runs through the Nest CLI, instead of `npm run start:prod` (`node dist/main`). The build output is produced but the CLI is still used at runtime **[Inferred]**.
- The image includes devDependencies and the full source (single stage, no `npm prune`). It runs as root (no `USER`) **[Confirmed]**.
- There is no `.dockerignore` in the repository, so a local `node_modules` or `.env` could be copied into the image if present when building locally **[Confirmed absence]**.

## Kubernetes runtime

See [docker-and-local-infrastructure.md](docker-and-local-infrastructure.md).

## Release and versioning

The image tag equals the Git tag (`v*`) or the manually entered tag. `package.json` version is `0.0.1` and is not used. No changelog **[Confirmed]**.
