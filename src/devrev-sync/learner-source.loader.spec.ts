import { LearnerSourceLoader } from "./learner-source.loader";

const COHORT_ID = "c0000000-0000-4000-8000-000000000002";
const USER_ID = "6f1c2a3b-0000-4000-8000-000000000001";

describe("LearnerSourceLoader.userIdsForBackfill", () => {
  let query: jest.Mock;
  let loader: LearnerSourceLoader;
  const sql = () => (query.mock.calls[0][0] as string).replace(/\s+/g, " ");
  const params = () => query.mock.calls[0][1];

  beforeEach(() => {
    query = jest.fn(async () => [{ userId: USER_ID }]);
    loader = new LearnerSourceLoader({ query } as any, {} as any);
  });

  it("selects a cohort's members", async () => {
    expect(await loader.userIdsForBackfill({ cohortId: COHORT_ID })).toEqual([
      USER_ID,
    ]);
    expect(sql()).toContain(`FROM public."CohortMembers" CM`);
    expect(sql()).toContain(`WHERE CM."cohortId" = $1`);
    expect(params()).toEqual([COHORT_ID]);
  });

  it("narrows a cohort by status, auto tags and userIds", async () => {
    await loader.userIdsForBackfill({
      cohortId: COHORT_ID,
      statuses: ["shortlisted"],
      autoTags: ["completed_alumni"],
      userIds: [USER_ID],
    });
    expect(sql()).toContain(
      `WHERE CM."cohortId" = $1 AND CM."status"::text = ANY($2::text[]) ` +
        `AND U."userId" = ANY($3::uuid[]) AND U."auto_tags" && $4::text[]`
    );
    expect(params()).toEqual([
      COHORT_ID,
      ["shortlisted"],
      [USER_ID],
      ["completed_alumni"],
    ]);
  });

  it("selects listed users from Users without a cohort", async () => {
    await loader.userIdsForBackfill({
      userIds: [USER_ID],
      autoTags: ["completed_alumni"],
    });
    expect(sql()).toContain(`FROM public."Users" U WHERE`);
    expect(sql()).not.toContain("CohortMembers");
    expect(sql()).toContain(
      `U."userId" = ANY($1::uuid[]) AND U."auto_tags" && $2::text[]`
    );
    expect(params()).toEqual([[USER_ID], ["completed_alumni"]]);
  });

  it("never selects every user", async () => {
    expect(
      await loader.userIdsForBackfill({ autoTags: ["completed_alumni"] })
    ).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });
});
