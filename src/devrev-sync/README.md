# DevRev sync (user service)

Keeps DevRev in step with the learner, cohort and pathway data this service owns. The
final schemas are in [docs/devrev/schemas](../../docs/devrev/schemas):
`revu`, `aspire_cohort`, `alp_enrollment` and `elp_pathway`. Fields owned by the LMS or
the assessment service are never sent, not even empty. This service never changes DevRev
schemas.

Off unless `DEVREV_SYNC_ENABLED=true`. Nothing connects to Redis while it is off.

## How it works

Hooks on the write paths add a job to a BullMQ queue (`devrev-sync-user-service`). A
hook never throws into the request and is never awaited.

**Hooks**

| Job | Where |
| --- | --- |
| `learner` (`learner:{userId}`) | `user-adapter`: `saveUserToDatabase` (signup, SSO, bulk create), `updateBasicUserDetails` (profile edits, bulk update), password-reset activation. `cohortMembers-adapter`: create, update, move, bulk create, batch status. `pathways.service`: assign, volunteer, course completion, history status |
| `cohort` (`cohort:{cohortId}`) | `cohort-adapter`: `createCohort`, `updateCohort`, `updateCohortStatus` |

Changes inside the debounce window collapse into one job. A change while that job runs
schedules exactly one follow-up job, so nothing is lost. Jobs carry only an ID and
re-read the database when they run.

**Records**

| Record | Key ([devrev-keys.ts](devrev-keys.ts), the one key builder) | Fields sent |
| --- | --- | --- |
| Rev User (the learner) | `external_ref` = userId | `display_name` = userId, plus the `revu` profile fields: `aspire_user_id`, `full_name`, `gender`, `application_country`, `current_country`, `registration_date`, `is_activated`, `auto_tags` (from `Users.auto_tags`, sorted; left out when empty), and from the application form `university`, `study_major`, `education_level`, `first_generation`, `limited_income`. **No email, no date of birth, no rev_org** |
| `aspire_cohort` | `COHT:{cohortId}`, `external_id` = `cohort_id` = cohortId | `cohort_name`, `program` = `ALP`, `status`, `start_date`, `end_date`, `source_created_at`, `source_updated_at` |
| `alp_enrollment` | `ALPE:{userId}:{cohortId}` | `rev_user`, `aspire_cohort`, `external_id`, `aspire_user_id`, `application_date`, `application_status`, `lifecycle_stage`, `cohort_courses_completed` (from `CohortMembers.cohortCoursesCompleted`, always sent) |
| `elp_pathway` | `ELPP:{userId}:{pathways.id}` | `rev_user`, `external_id`, `aspire_user_id`, `pathway_id` (= `pathways.id`), `pathway_code` (= `pathways.key`, display only), `pathway_name`, `activated_at`, `status`, `is_current` |

Keys use IDs, never names, so a renamed cohort keeps its records. The LMS and
assessment services must build the same keys.

**Scope.** Every top-level cohort is an ALP cohort; ELP is pathways. Child cohorts
(batches) get no `aspire_cohort` record and no enrollment. Only learners with the
student role are synced.

**Write pattern** ([devrev-record.service.ts](devrev-record.service.ts))

1. **Rev User first**, because every other record references it. It is found by
   `rev-users.list {external_ref}`, or created with `rev-users.create`. An update reads
   the Rev User (`rev-users.get`) and sends only the custom fields whose value changed.
2. **Parents next.** Before an enrollment is built, its cohort's DevRev ID is resolved:
   first from the stored `DevRevSync` row, then by `custom-objects.list` on
   `tnt__external_id`. If it is missing and `DEVREV_SYNC_CREATE_PARENTS=true`, the
   cohort is created with key fields only and a full cohort sync is queued. Otherwise
   the enrollment waits (row `FAILED`, "waiting for parent") and is retried. A child is
   never written without its references.
3. **Each custom object** is written with `custom-objects.create` and a `unique_key`.
   A 409 means it already exists: it is found by `tnt__external_id` and updated with
   `custom-objects.update`. The DevRev ID and a payload hash are stored in `DevRevSync`,
   and an unchanged payload makes no call.

There are no links: the `rev_user` and `aspire_cohort` reference fields replace them.

**Mappings**

| `CohortMembers.status` | `application_status` | `lifecycle_stage` |
| --- | --- | --- |
| `applied` (started, not submitted) | Started | Application Started |
| `submitted` | Submitted | Application Submitted |
| `shortlisted`, `active` | Shortlisted | Shortlisted, but only on create or over Application Started or Application Submitted (or the old Applied) (read from DevRev first). Otherwise left out, because the LMS moves the stage on |
| `rejected` | Rejected | Rejected |
| `dropout` | Dropout | Dropout |
| anything else (`inactive`, `archived`, …) | left out, warning logged | left out |

| `Cohort.status` | `aspire_cohort.status` |
| --- | --- |
| `active` | Active |
| `archived` | Archived |
| `inactive` and anything else | left out, warning logged (the schema has no Inactive) |

`user_pathways.status`: ACTIVE → Active, COMPLETED → Completed, INACTIVE and WITHDRAWN →
Inactive. `is_current` is true only for an ACTIVE row with `is_active`.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DEVREV_SYNC_ENABLED` | `false` | Master switch |
| `DEVREV_SYNC_DRY_RUN` | `false` | Log request bodies instead of calling DevRev, with every personal field masked. Rows get status `DRY_RUN`; no DevRev IDs are stored |
| `DEVREV_SYNC_DEBUG_HTTP` | `false` | Testing only: log every real DevRev call in full (URL, headers with the token masked, unmasked body, response status/headers/body) plus a curl line to replay it. Bodies contain personal data, so keep it off in production |
| `DEVREV_SYNC_REV_USERS` | `true` | Switch for Rev User writes. When off, children still look up (or create) the Rev User for `rev_user` |
| `DEVREV_SYNC_ASPIRE_COHORT` | `true` | Switch for `aspire_cohort` |
| `DEVREV_SYNC_ALP_ENROLLMENT` | `true` | Switch for `alp_enrollment` |
| `DEVREV_SYNC_ELP_PATHWAY` | `true` | Switch for `elp_pathway` |
| `DEVREV_SYNC_CREATE_PARENTS` | `true` | Create a missing parent with key fields only. When false, the child waits and is retried |
| `DEVREV_BASE_URL` | `https://api.devrev.ai` | Public API only, never `/internal` |
| `DEVREV_API_TOKEN` | — | DevRev token (`DEVREV_TOKEN` is read as a fallback). Required unless dry-run. Only ever sent in the Authorization header |
| `DEVREV_PROFILE_FIELD_MAP` | `{}` | JSON: `revu` field → `Fields.name` prefix or list of prefixes (see below) |
| `DEVREV_SYNC_COHORT_ALLOWLIST` | empty | Comma-separated cohort IDs, for a phased rollout. Empty = all |
| `DEVREV_SYNC_CONCURRENCY` | `2` | Worker concurrency (never two jobs for the same learner or cohort at once) |
| `DEVREV_SYNC_RATE_PER_SEC` | `5` | Jobs per second. DevRev's limit is shared with the LMS and assessment services |
| `DEVREV_SYNC_MAX_ATTEMPTS` | `5` | Job attempts; backoff 5s, 10s, 20s, 40s |
| `DEVREV_SYNC_DEBOUNCE_MS` | `30000` | Delay that collapses bursts of changes |
| `DEVREV_SYNC_TIMEOUT_MS` | `15000` | Per-request timeout |

`DEVREV_REV_ORG_ID`, `DEVREV_LINK_TYPE_PROFILE_ID`, `DEVREV_LINK_TYPE_RECORD_ID` and
`DEVREV_SYNC_LEARNER_PROFILE` are no longer read.

**Profile custom fields.** Each cohort's application form has its own copy of a field,
and some field names carry the help text, so fields are matched by **name prefix**,
ignoring case and punctuation, never by `fieldId`. The newest non-empty answer across the
user and all their memberships wins. A yes/no answer that can't be read is left out and
logged by field name only. QA example:

```
DEVREV_PROFILE_FIELD_MAP={"university":["nameOfYourCurrentOrMostRecentUniversity"],"study_major":["fieldOfStudy"],"education_level":["whatStageOfYourUniversityEducationAreYouCurrentlyIn"],"first_generation":["iAmFirstGenerationToGoToUniversity","iAmTheFirstGenerationToGoToUniversity"],"limited_income":["iComeFromALimitedIncomeBackground"]}
```

Redis comes from the existing `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` and `REDIS_DB`.

**Staging example:**

```
DEVREV_SYNC_ENABLED=true
DEVREV_SYNC_DRY_RUN=true
DEVREV_SYNC_COHORT_ALLOWLIST=<one test cohort id>
```

## Database

`synchronize` is off, so the table is created by hand; the DDL is in the doc comment of
[entities/devrev-sync.entity.ts](entities/devrev-sync.entity.ts). This version needs no
DDL change: `aspire_cohort` rows use the nil UUID as `userId`, and the `linked` column is
no longer used.

## Failures

- **5xx and network errors** are retried twice in place, then by the queue with backoff.
- **429:** the job is put back until DevRev's `Retry-After` (30s if absent) **without
  using up an attempt**.
- **Schema errors** fail at once with no retries, whatever the HTTP status:
  `field_not_in_schema`, an invalid enum value, `unexpected_id_type`, "No tenant fragment
  found". These are matched on DevRev's error type and message, because DevRev doesn't
  document a type for each. Other 4xx also fail at once. The row is `REJECTED`: fix the
  cause, then call `POST /resync`.
- **409 on create** is not an error: the record is found and updated.
- **Error text:** errors and logs carry the endpoint, HTTP status, error type, the field
  name for schema errors, and DevRev's request ID. DevRev's own message is never stored
  or logged, because it can quote the values sent.
- **Retries:** `cron/retry-failed` re-queues `FAILED` cohorts and learners (never
  `REJECTED`), for up to 3 more rounds after the job's own attempts.

## Endpoints (prefix `/user/v1/devrev-sync`, all JWT)

| Endpoint | Purpose |
| --- | --- |
| `POST /resync` with `{ "userId" }` or `{ "cohortId" }` | Re-send a learner, or a cohort record and all its learners, in full, ignoring the "unchanged" check. Use after fixing a schema or data problem |
| `POST /backfill` with `{ "cohortId"?, "userIds"?, "autoTags"?, "status"?, "dryRun"? }` | Queue learners, keeping payload hashes, so a repeat only sends what changed. At least one of `cohortId` and `userIds` is needed. **With `cohortId`:** the cohort record plus its members, narrowed by `status` (any `CohortMembers.status` values, e.g. `["shortlisted"]`), `autoTags` (users with any of these `Users.auto_tags`, e.g. `["completed_alumni"]`) and `userIds`. **Without it:** the listed users (up to 1,000), narrowed by `autoTags`; no cohort record is queued, and `status` is refused. `autoTags` alone is refused, so a call never selects every user. Each queued learner still syncs in full: Rev User, all enrollments and pathways. `dryRun: true` only counts. Run cohort by cohort, oldest first |
| `GET /status?cohortId=` | Counts by record type and status, queue counts, the latest 50 `FAILED` or `REJECTED` records |
| `POST /cron/retry-failed` | Re-queue cohorts and learners with a `FAILED` record. The external scheduler must send a JWT, e.g. every 15 minutes |

## Tests

`npx jest src/devrev-sync`. [schema-conformance.spec.ts](schema-conformance.spec.ts)
checks every field each builder can send against `docs/devrev/schemas/*.schema.json`:
names, `deleted_fields`, types and dropdown values. It needs those files in the repo.

## Not covered yet

- **Owned fields with no source:**
  - `revu.activation_date`: `Users` stores no activation time.
  - `aspire_cohort`: `year`, `cohort_number`, `application_start_date` and
    `application_end_date` have no column, and are never parsed from the name.
  - `alp_enrollment.withdrawal_date`: `CohortMembers` keeps no status history.
- **Deletions:** `deleteUserById`, `deleteCohortMemberById` and anonymize don't touch
  DevRev. `updateCohortStatus` archives a cohort and deletes its memberships; the
  cohort's status is synced, but its enrollments stay in DevRev as last synced.
- **Clearing a field:** empty values are never sent, so a value that becomes empty stays
  in DevRev.
