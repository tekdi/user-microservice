# Docker and runtime infrastructure

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** Runtime configuration visible in Dockerfile, docker-compose.yml and the Kubernetes manifest.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## Kubernetes (`manifest/backend.yaml`) [Confirmed]

| Item | Value |
|---|---|
| Deployment name / label | `backend` / `app: backend` |
| Replicas | 1 |
| Container | `backend-pratham`, image `${ECR_REPOSITORY}:${IMAGE_TAG}`, `imagePullPolicy: Always`, port 3000 |
| Configuration | `envFrom.secretRef: backend-service-config` |
| Sidecar | `cloudwatch-logs-agent` (`amazon/aws-for-fluent-bit:latest`) with `REGION` and `LOG_GROUP` env |
| Service | `ClusterIP` `backend` port 3000 |
| Probes | **None** (no liveness or readiness probe, although `/health` exists) |
| Resources | **None** (`resources: {}` — no requests or limits) |
| Termination | `terminationGracePeriodSeconds: 0` (pods are killed immediately; in-flight requests and fire-and-forget Kafka publishes can be lost **[Inferred]**) |
| Sidecar image tag | `latest` (not pinned) |

Ingress, TLS, HPA and network policies are not in the repository **[Needs confirmation]**.

## Docker Compose (`docker-compose.yml`) [Confirmed]

Single service `backend`, image `shiksha-backend-2.0`, `restart: always`, port 3000, `env_file: /home/ubuntu-backend-shiksha2.0/.env`. This is a server-specific file (absolute path) used with the Jenkins/dev-host style of deployment, not local development.

## Local infrastructure

There is no compose file for PostgreSQL, Keycloak, Redis or Kafka. See [developer-guide/local-development.md](../developer-guide/local-development.md).

## Background work inside the process

| Work | Mechanism | Note |
|---|---|---|
| Pragyanpath job | `@nestjs/schedule` daily at midnight | Runs in every replica (no lock) |
| Kafka publishing | In-process producer, fire-and-forget | Lost on crash or immediate kill |
| Keycloak status sync after user update | Fire-and-forget promise | Lost on crash |
| SSO existing-user update | Fire-and-forget promise | Lost on crash |
