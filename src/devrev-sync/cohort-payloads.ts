import { cohortKeys } from "./devrev-keys";
import { FieldMap, OnUnknown, toDate, toTimestamp } from "./learner-payloads";

export interface CohortSource {
  cohortId: string;
  name: string;
  /** Cohort.status: active, inactive or archived. */
  status: string | null;
  /** Set for child cohorts (batches), which are not synced. */
  parentId: string | null;
  startDate: Date | string | null;
  endDate: Date | string | null;
  createdAt: Date | string | null;
  updatedAt: Date | string | null;
}

/**
 * Cohort.status -> aspire_cohort.status, mirroring the source (D2).
 * Upcoming, Open for Applications and Completed are never derived. The
 * schema has no Inactive, so an inactive cohort's status is left out and
 * reported, as is any other value.
 */
export function cohortStatus(
  status: string | null,
  onUnknown: (value: string) => void = () => undefined
): string | undefined {
  switch ((status ?? "").trim().toLowerCase()) {
    case "active":
      return "Active";
    case "archived":
      return "Archived";
    default:
      if (status) onUnknown(status);
      return undefined;
  }
}

/**
 * The aspire_cohort fields this service owns. Every top-level cohort is an
 * ALP cohort (ELP is pathways). year, cohort_number and the application
 * dates have no source column, so they are not sent; they are never parsed
 * from the name.
 */
export function buildAspireCohort(
  src: CohortSource,
  onUnknown: OnUnknown = () => undefined
): FieldMap {
  return {
    ...cohortKeyFields(src.cohortId),
    cohort_name: src.name,
    program: "ALP",
    status: cohortStatus(src.status, (value) => onUnknown("status", value)),
    start_date: toDate(src.startDate),
    end_date: toDate(src.endDate),
    source_created_at: toTimestamp(src.createdAt),
    source_updated_at: toTimestamp(src.updatedAt),
  };
}

/** Key fields only: used when a cohort must be created as a parent. */
export function cohortKeyFields(cohortId: string): FieldMap {
  return {
    external_id: cohortKeys(cohortId).externalId,
    cohort_id: cohortId,
  };
}

export function cohortTitle(src: Pick<CohortSource, "name" | "cohortId">): string {
  return src.name || src.cohortId;
}
