import { DevRevLeafType } from "./entities/devrev-sync.entity";

export interface DevRevKeys {
  /** Our key, stored in DevRevSync.externalId and sent as tnt__external_id. */
  externalId: string;
  /** DevRev unique_key; null for the Rev User, which is found by external_ref. */
  uniqueKey: string | null;
}

const UNIQUE_KEY_PREFIX: Record<DevRevLeafType, string | null> = {
  [DevRevLeafType.REV_USER]: null,
  [DevRevLeafType.ASPIRE_COHORT]: "COHT",
  [DevRevLeafType.ALP_ENROLLMENT]: "ALPE",
  [DevRevLeafType.ELP_PATHWAY]: "ELPP",
};

/**
 * The one place DevRev keys are built. Parts are IDs, never names (D1):
 * cohorts are keyed by cohortId, so renaming a cohort can't split a record
 * and two cohorts with the same name can't share one. The LMS and assessment
 * services must build the same keys. Keys can't change once records exist.
 */
export function devrevKeys(
  leafType: DevRevLeafType,
  ...parts: string[]
): DevRevKeys {
  const externalId = parts.join(":");
  const prefix = UNIQUE_KEY_PREFIX[leafType];
  return { externalId, uniqueKey: prefix ? `${prefix}:${externalId}` : null };
}

/** Keys of a custom object, which always has a unique_key. */
export interface CustomObjectKeys {
  externalId: string;
  uniqueKey: string;
}

const customObjectKeys = (
  leafType: DevRevLeafType,
  ...parts: string[]
): CustomObjectKeys => devrevKeys(leafType, ...parts) as CustomObjectKeys;

/** Rev User: external_ref = userId. */
export const revUserKeys = (userId: string) =>
  devrevKeys(DevRevLeafType.REV_USER, userId);

/** COHT:{cohortId}; external_id = cohort_id = cohortId. */
export const cohortKeys = (cohortId: string) =>
  customObjectKeys(DevRevLeafType.ASPIRE_COHORT, cohortId);

/** ALPE:{userId}:{cohortId} */
export const enrollmentKeys = (userId: string, cohortId: string) =>
  customObjectKeys(DevRevLeafType.ALP_ENROLLMENT, userId, cohortId);

/** ELPP:{userId}:{pathways.id}; pathways.key is only sent as pathway_code. */
export const pathwayKeys = (userId: string, pathwayId: string) =>
  customObjectKeys(DevRevLeafType.ELP_PATHWAY, userId, pathwayId);
