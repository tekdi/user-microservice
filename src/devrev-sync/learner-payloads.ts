import { createHash } from "crypto";
import { enrollmentKeys, pathwayKeys } from "./devrev-keys";

/**
 * Pure builders from our rows to DevRev field maps. No I/O here, so every
 * mapping rule is unit-tested in learner-payloads.spec.ts, and
 * schema-conformance.spec.ts checks every field against
 * docs/devrev/schemas/*.schema.json.
 *
 * Builders return names without the tnt__ prefix; toCustomFields() adds it.
 * They return only fields this service owns; fields owned by the LMS or the
 * assessment service are never sent, not even empty.
 */

/** revu fields that DEVREV_PROFILE_FIELD_MAP may target (application form answers). */
export const MAPPABLE_PROFILE_FIELDS: ReadonlySet<string> = new Set([
  "university",
  "study_major",
  "education_level",
  "first_generation",
  "limited_income",
]);
const BOOLEAN_PROFILE_FIELDS: ReadonlySet<string> = new Set([
  "first_generation",
  "limited_income",
]);

export interface LearnerSource {
  userId: string;
  firstName: string | null;
  middleName: string | null;
  lastName: string | null;
  gender: string | null;
  dob: Date | string | null;
  currentCountry: string | null;
  createdAt: Date | string | null;
  temporaryPassword: boolean | null;
  /** Users.auto_tags, e.g. completed_alumni. */
  autoTags: string[] | null;
  /** Country name resolved from the latest membership's user_cohort_country_id. */
  applicationCountry: string | null;
  /** revu field name -> raw FieldValues.value (DEVREV_PROFILE_FIELD_MAP). */
  customFields: Record<string, string | null>;
}

export interface EnrollmentSource {
  /** Cohort.cohortId: part of the DevRev key (D1). */
  cohortId: string;
  /** Cohort.name, for the record title only. */
  cohortName: string;
  /** CohortMembers.status */
  status: string;
  /**
   * CohortMembers.cohortCoursesCompleted: set when a certificate for this
   * cohort's course added the completed_alumni tag.
   */
  coursesCompleted: boolean | null;
  createdAt: Date | string | null;
}

export interface PathwaySource {
  /** pathways.id (UUID): part of the DevRev key. */
  pathwayId: string;
  /** pathways.key: sent as pathway_code, for display only. */
  pathwayKey: string;
  pathwayName: string;
  /** user_pathways.status: ACTIVE, COMPLETED, WITHDRAWN or INACTIVE. */
  status: string;
  isActive: boolean | null;
  activatedAt: Date | string | null;
}

export type FieldMap = Record<
  string,
  string | number | boolean | string[] | null | undefined
>;

/** Reports a source value that has no DevRev equivalent; it is left out. */
export type OnUnknown = (field: string, value: string) => void;
const ignore: OnUnknown = () => undefined;

// ---------- enum mapping ----------

/**
 * user_pathways.status -> elp_pathway.status. DevRev has no "Withdrawn"
 * value for pathways, so a withdrawn pathway is Inactive (and not current).
 */
export function pathwayStatus(status: string): string | undefined {
  switch ((status ?? "").toUpperCase()) {
    case "ACTIVE":
      return "Active";
    case "COMPLETED":
      return "Completed";
    case "INACTIVE":
    case "WITHDRAWN":
      return "Inactive";
    default:
      return undefined;
  }
}

/**
 * lifecycle_stage values a "Shortlisted" from this service may replace (D5).
 * "Applied" was renamed "Application Submitted"; it stays here so records
 * written before the rename can still move on to Shortlisted.
 */
export const SHORTLIST_REPLACES: readonly string[] = [
  "Application Started",
  "Application Submitted",
  "Applied",
];

export interface EnrollmentStatusFields {
  application_status?: string;
  lifecycle_stage?: string;
  /**
   * lifecycle_stage is Shortlisted, which may only be written on create or
   * over one of SHORTLIST_REPLACES: the LMS moves the stage on from there.
   */
  guardLifecycle: boolean;
}

/**
 * CohortMembers.status -> application_status and lifecycle_stage (D5).
 * "applied" is the started-but-not-submitted state (the referral report
 * counts it as started). "active" is treated as shortlisted, as decided on
 * 2026-10-28. inactive, archived and anything else have no DevRev value:
 * both fields are left out and reported through onUnknown.
 */
export function enrollmentStatusFields(
  status: string,
  onUnknown: OnUnknown = ignore
): EnrollmentStatusFields {
  switch ((status ?? "").trim().toLowerCase()) {
    case "applied":
      return {
        application_status: "Started",
        lifecycle_stage: "Application Started",
        guardLifecycle: false,
      };
    case "submitted":
      return {
        application_status: "Submitted",
        lifecycle_stage: "Application Submitted",
        guardLifecycle: false,
      };
    case "shortlisted":
    case "active":
      return {
        application_status: "Shortlisted",
        lifecycle_stage: "Shortlisted",
        guardLifecycle: true,
      };
    case "rejected":
      return {
        application_status: "Rejected",
        lifecycle_stage: "Rejected",
        guardLifecycle: false,
      };
    case "dropout":
      // withdrawal_date is not sent: CohortMembers keeps no status history.
      return {
        application_status: "Dropout",
        lifecycle_stage: "Dropout",
        guardLifecycle: false,
      };
    default:
      onUnknown("status", status ?? "");
      return { guardLifecycle: false };
  }
}

// ---------- value helpers ----------

/** YYYY-MM-DD for DevRev date fields; undefined for empty or invalid input. */
export function toDate(
  value: Date | string | null | undefined
): string | undefined {
  if (!value) return undefined;
  // A date-only string (e.g. a DATE column read as text) is already right;
  // parsing it would risk shifting the day with the server's time zone.
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value))
    return value;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime())
    ? undefined
    : date.toISOString().slice(0, 10);
}

/** ISO 8601 for DevRev timestamp fields; undefined for empty or invalid input. */
export function toTimestamp(
  value: Date | string | null | undefined
): string | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** Parses yes/no style custom-field answers; undefined when unclear. */
export function toBool(value: string | null | undefined): boolean | undefined {
  const v = (value ?? "").trim().toLowerCase();
  if (["true", "yes", "y", "1"].includes(v)) return true;
  if (["false", "no", "n", "0"].includes(v)) return false;
  return undefined;
}

/**
 * Fields.name compared without case or punctuation, so "iAmFirst-Generation…"
 * and "iamfirstgeneration…" match.
 */
export function normalizeFieldName(name: string | null | undefined): string {
  return (name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * The revu field a custom field feeds, by Fields.name prefix (longest match
 * wins), or undefined.
 */
export function profileFieldFor(
  fieldName: string,
  map: Record<string, string[]>
): string | undefined {
  const name = normalizeFieldName(fieldName);
  let best: { target: string; length: number } | undefined;
  for (const [target, prefixes] of Object.entries(map)) {
    for (const prefix of prefixes) {
      if (name.startsWith(prefix) && prefix.length > (best?.length ?? 0)) {
        best = { target, length: prefix.length };
      }
    }
  }
  return best?.target;
}

export function fullName(
  src: Pick<LearnerSource, "firstName" | "middleName" | "lastName">
): string {
  return [src.firstName, src.middleName, src.lastName]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" ");
}

/** Adds the tnt__ prefix and drops empty values so DevRev only gets what we have. */
export function toCustomFields(fields: FieldMap): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null || value === "") continue;
    out[`tnt__${key}`] = value;
  }
  return out;
}

/**
 * The custom fields in `desired` whose value differs from `current` (what
 * DevRev holds now). Fields we have no value for are not in `desired`, so
 * nothing is ever cleared. Dates are compared by day, since DevRev may
 * return them with a time part.
 */
export function changedFields(
  desired: Record<string, any>,
  current: Record<string, any> | null | undefined
): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(desired)) {
    if (!sameValue(value, current?.[key])) out[key] = value;
  }
  return out;
}

function sameValue(wanted: any, current: any): boolean {
  if (current === undefined || current === null) return false;
  if (
    typeof wanted === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(wanted) &&
    typeof current === "string"
  ) {
    return current.slice(0, 10) === wanted;
  }
  return stableStringify(wanted) === stableStringify(current);
}

/** Stable sha256 of a payload, to skip API calls when nothing changed. */
export function payloadHash(payload: unknown): string {
  return createHash("sha256").update(stableStringify(payload)).digest("hex");
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify((value as any)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

// ---------- builders ----------

/**
 * The revu (Rev User) profile fields this service owns and has a source for.
 * activation_date is left out: there is no activation timestamp. The ALP and
 * ELP summary fields belong to other services. `onUnknown` hears about
 * answers that can't be mapped; they are left out, never sent as a guess.
 */
export function buildRevUserProfile(
  src: LearnerSource,
  onUnknown: OnUnknown = ignore
): FieldMap {
  const fields: FieldMap = {
    aspire_user_id: src.userId,
    full_name: fullName(src) || undefined,
    gender: src.gender ?? undefined,
    // date_of_birth is deliberately not sent to DevRev.
    application_country: src.applicationCountry ?? undefined,
    current_country: src.currentCountry ?? undefined,
    registration_date: toDate(src.createdAt),
    is_activated:
      src.temporaryPassword === null ? undefined : !src.temporaryPassword,
    auto_tags: autoTags(src.autoTags),
  };

  for (const [name, raw] of Object.entries(src.customFields ?? {})) {
    if (!MAPPABLE_PROFILE_FIELDS.has(name)) continue;
    const text = (raw ?? "").trim();
    if (!text) continue;
    if (!BOOLEAN_PROFILE_FIELDS.has(name)) {
      fields[name] = text;
      continue;
    }
    const value = toBool(text);
    if (value === undefined) onUnknown(name, "(not yes/no)");
    fields[name] = value;
  }
  return fields;
}

/** Users.auto_tags trimmed, de-duplicated and sorted, so order never counts as a change. */
function autoTags(tags: string[] | null | undefined): string[] | undefined {
  const clean = [
    ...new Set(
      (Array.isArray(tags) ? tags : [])
        .filter((t): t is string => typeof t === "string")
        .map((t) => t.trim())
        .filter(Boolean)
    ),
  ].sort();
  return clean.length > 0 ? clean : undefined;
}

/**
 * rev-users.create body. display_name is the userId: no name, email or
 * rev_org is put on the Rev User.
 */
export function buildRevUserCreate(
  userId: string,
  customFields: Record<string, any>
): Record<string, any> {
  return {
    display_name: userId,
    external_ref: userId,
    custom_schema_spec: { tenant_fragment: true },
    custom_fields: customFields,
  };
}

export interface ParentRefs {
  /** DevRev ID of the learner's Rev User. */
  revUserId: string;
  /** DevRev ID of the cohort's aspire_cohort record. */
  cohortId?: string;
}

/**
 * The alp_enrollment fields this service owns, including
 * cohort_courses_completed (set by the certificate flow). Not sent: is_enrolled (needs
 * orientation progress, owned by the LMS), withdrawal_date (no record of when
 * the status changed), and every progress, completion and assessment field.
 */
export function buildAlpEnrollment(
  src: Pick<LearnerSource, "userId">,
  enrollment: EnrollmentSource,
  refs: ParentRefs,
  onUnknown: OnUnknown = ignore
): FieldMap {
  const { guardLifecycle, ...status } = enrollmentStatusFields(
    enrollment.status,
    onUnknown
  );
  return {
    rev_user: refs.revUserId,
    aspire_cohort: refs.cohortId,
    external_id: enrollmentKeys(src.userId, enrollment.cohortId).externalId,
    aspire_user_id: src.userId,
    application_date: toDate(enrollment.createdAt),
    application_status: status.application_status,
    lifecycle_stage: status.lifecycle_stage,
    cohort_courses_completed: enrollment.coursesCompleted === true,
  };
}

/** The elp_pathway fields this service owns; the LMS sends progress and last_activity_at. */
export function buildElpPathway(
  src: Pick<LearnerSource, "userId">,
  pathway: PathwaySource,
  refs: Pick<ParentRefs, "revUserId">,
  onUnknown: OnUnknown = ignore
): FieldMap {
  const status = pathwayStatus(pathway.status);
  if (status === undefined && pathway.status)
    onUnknown("status", pathway.status);
  return {
    rev_user: refs.revUserId,
    external_id: pathwayKeys(src.userId, pathway.pathwayId).externalId,
    aspire_user_id: src.userId,
    pathway_id: pathway.pathwayId,
    pathway_code: pathway.pathwayKey,
    pathway_name: pathway.pathwayName?.trim() || undefined,
    activated_at: toDate(pathway.activatedAt),
    status,
    // Only an ACTIVE row can be current, whatever is_active says.
    is_current:
      (pathway.status ?? "").toUpperCase() === "ACTIVE" &&
      pathway.isActive === true,
  };
}

/** Titles carry the userId, not the learner's name. */
export function enrollmentTitle(
  userId: string,
  enrollment: Pick<EnrollmentSource, "cohortName">
): string {
  return `${userId} · ${enrollment.cohortName}`;
}

export function pathwayTitle(
  userId: string,
  pathway: Pick<PathwaySource, "pathwayName">
): string {
  return `${userId} · ${(pathway.pathwayName ?? "").trim()}`;
}
