import {
  cohortKeys,
  devrevKeys,
  enrollmentKeys,
  pathwayKeys,
  revUserKeys,
} from "./devrev-keys";
import { DevRevLeafType } from "./entities/devrev-sync.entity";

const USER_ID = "6f1c2a3b-0000-4000-8000-000000000001";
const COHORT_ID = "c0000000-0000-4000-8000-000000000002";
const PATHWAY_ID = "a0000000-0000-4000-8000-000000000003";

describe("devrevKeys", () => {
  it("builds every record's keys from IDs", () => {
    expect(revUserKeys(USER_ID)).toEqual({ externalId: USER_ID, uniqueKey: null });
    expect(cohortKeys(COHORT_ID)).toEqual({
      externalId: COHORT_ID,
      uniqueKey: `COHT:${COHORT_ID}`,
    });
    expect(enrollmentKeys(USER_ID, COHORT_ID)).toEqual({
      externalId: `${USER_ID}:${COHORT_ID}`,
      uniqueKey: `ALPE:${USER_ID}:${COHORT_ID}`,
    });
    expect(pathwayKeys(USER_ID, PATHWAY_ID)).toEqual({
      externalId: `${USER_ID}:${PATHWAY_ID}`,
      uniqueKey: `ELPP:${USER_ID}:${PATHWAY_ID}`,
    });
  });

  it("is the single builder the helpers use", () => {
    expect(enrollmentKeys(USER_ID, COHORT_ID)).toEqual(
      devrevKeys(DevRevLeafType.ALP_ENROLLMENT, USER_ID, COHORT_ID)
    );
  });
});
