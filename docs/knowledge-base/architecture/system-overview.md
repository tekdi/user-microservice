# System overview

> **Repository:** `tekdi/user-microservice` · **Branch:** `sdbv_rbac_changes` · **Commit:** `fb726eb` · **Documented:** 2026-11-30
>
> **Purpose:** High-level picture of where the user-microservice sits in the Pratham / Shiksha platform, based only on what this repository shows.
>
> **Evidence labels:** **[Confirmed]** confirmed in code · **[Inferred]** inferred from code (evidence given) · **[Needs confirmation]** must be validated by the project team

## What the system is

The user-microservice is the **identity and organisation backbone** of the platform **[Confirmed]**. Other parts of the platform (frontends, a gateway, other microservices) rely on it to answer three kinds of questions:

1. **Who is this person?** Users, profiles, custom fields, login and tokens (via Keycloak).
2. **Where do they belong?** Tenants (programs), cohorts (centres → batches), academic years and memberships.
3. **What may they do?** Roles and privileges per tenant.

The `README.md` gives an LMS example: tenants are programs, cohorts are classes or groups, roles are Admin/Teacher/Student. The code also contains program-specific logic for **Navapatham** (Telangana remote learners), **Pragyanpath** (`@pratham.org` staff) and **Newton/ERP** SSO **[Confirmed]**.

## System context diagram

```mermaid
flowchart TB
    L(["Learner / staff\n(browser or app)"])
    A(["Program admin"])
    subgraph Platform["Pratham / Shiksha platform"]
        FE["Frontend apps"]
        GW["Gateway / interface layer\n[Inferred]"]
        UMS["user-microservice"]
        OTH["Other microservices\n(consumers of user events)\n[Needs confirmation]"]
    end
    KC["Keycloak"]
    ERP["ERP via Keycloak 'Newton'\n[Needs confirmation]"]
    NS["Notification service"]
    AWS[("S3")]
    DB[("PostgreSQL")]
    K[["Kafka"]]

    L --> FE
    A --> FE
    FE --> GW --> UMS
    UMS --> DB
    UMS --> KC
    UMS --> ERP
    UMS --> NS
    UMS --> AWS
    UMS --> K --> OTH
```

## Key facts

| Topic | Fact | Evidence |
|---|---|---|
| Deployment target | AWS EKS (QA namespace `microservices-qa`, prod namespace `microservices`), plus a Docker-based dev server reached over SSH | `.github/workflows/qa-prod-deployment.yaml`, `dev-deployment.yaml` **[Confirmed]** |
| Instances | 1 replica in the Kubernetes manifest | `manifest/backend.yaml` **[Confirmed]** |
| Multi-tenancy | Logical: `tenantId` columns plus a `tenantid` request header; there are no separate schemas or databases per tenant | entities, controllers **[Confirmed]** |
| Identity provider | Keycloak; users are created in Keycloak first and the same UUID is used as `Users.userId` | `user.service.ts:1781-2172` **[Inferred]** — see [user-registration](../business-logic/user-registration.md) |
| Events | Kafka producer only | `src/kafka/kafka.service.ts` **[Confirmed]** |

## What cannot be established from this repository

- The real gateway in front of the service, and whether it enforces authentication or authorization **[Needs confirmation]**
- Which services consume the Kafka events **[Needs confirmation]**
- The complete database schema (foreign keys, constraints) **[Needs confirmation]**
- What the Keycloak "Newton" extension validates **[Needs confirmation]**
- Frontend applications and their flows
