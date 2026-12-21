import { DevRevApiError } from "./devrev.client";
import { ParentMissingError } from "./devrev-record.service";
import { DevRevSyncConfig } from "./devrev-sync.config";
import { DevRevLeafType } from "./entities/devrev-sync.entity";
import { LearnerSnapshot } from "./learner-source.loader";
import { LearnerSyncError, LearnerSyncService } from "./learner-sync.service";

const USER_ID = "6f1c2a3b-0000-4000-8000-000000000001";
const PATHWAY_ID = "a0000000-0000-4000-8000-000000000003";

function config(env: Record<string, string> = {}): DevRevSyncConfig {
  const values: Record<string, string> = {
    DEVREV_SYNC_ENABLED: "true",
    DEVREV_TOKEN: "t",
    ...env,
  };
  return new DevRevSyncConfig({ get: (key: string) => values[key] } as any);
}

function snapshot(overrides: Partial<LearnerSnapshot> = {}): LearnerSnapshot {
  return {
    isStudent: true,
    learner: {
      userId: USER_ID,
      firstName: "Amina",
      middleName: null,
      lastName: "Okafor",
      gender: "female",
      dob: "2001-04-09",
      currentCountry: "Kenya",
      createdAt: new Date("2026-01-02T08:30:00Z"),
      temporaryPassword: false,
      autoTags: ["completed_alumni"],
      applicationCountry: "Nigeria",
      customFields: {},
    },
    enrollments: [
      {
        cohortId: "c2",
        cohortName: "ALP-2026-C4",
        status: "shortlisted",
        coursesCompleted: true,
        createdAt: null,
      },
      {
        cohortId: "c1",
        cohortName: "ALP-2026-C1",
        status: "dropout",
        coursesCompleted: false,
        createdAt: null,
      },
    ],
    pathways: [],
    ...overrides,
  };
}

describe("LearnerSyncService", () => {
  let loader: { load: jest.Mock };
  let records: {
    upsertRevUser: jest.Mock;
    resolveRevUser: jest.Mock;
    resolveCohort: jest.Mock;
    upsertCustomObject: jest.Mock;
    markWaiting: jest.Mock;
  };

  const service = (env: Record<string, string> = {}) =>
    new LearnerSyncService(config(env), loader as any, records as any);
  const writes = () =>
    records.upsertCustomObject.mock.calls.map(([input]) => input);

  beforeEach(() => {
    loader = { load: jest.fn().mockResolvedValue(snapshot()) };
    records = {
      upsertRevUser: jest
        .fn()
        .mockResolvedValue({ row: {}, devrevId: "don:revu/1" }),
      resolveRevUser: jest.fn().mockResolvedValue("don:revu/found"),
      resolveCohort: jest.fn(async (cohortId) => `don:coht/${cohortId}`),
      upsertCustomObject: jest.fn(async (input) => ({
        row: {},
        devrevId: `don:${input.leafType}/${input.externalId}`,
      })),
      markWaiting: jest.fn().mockResolvedValue(undefined),
    };
  });

  it("syncs the Rev User first, then each enrollment with its parent references", async () => {
    const result = await service().syncLearner(USER_ID);

    expect(result).toEqual({
      userId: USER_ID,
      outcome: "synced",
      enrollments: 2,
      pathways: 0,
    });
    expect(records.upsertRevUser).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({ aspire_user_id: USER_ID, full_name: "Amina Okafor" })
    );
    expect(records.resolveCohort).toHaveBeenCalledWith("c2", "ALP-2026-C4");

    const [shortlisted, dropout] = writes();
    expect(shortlisted).toMatchObject({
      leafType: DevRevLeafType.ALP_ENROLLMENT,
      uniqueKey: `ALPE:${USER_ID}:c2`,
      externalId: `${USER_ID}:c2`,
      title: `${USER_ID} · ALP-2026-C4`,
      cohortId: "c2",
      guarded: {
        field: "lifecycle_stage",
        replaces: ["Application Started", "Application Submitted", "Applied"],
      },
    });
    expect(shortlisted.fields).toMatchObject({
      rev_user: "don:revu/1",
      aspire_cohort: "don:coht/c2",
      application_status: "Shortlisted",
      lifecycle_stage: "Shortlisted",
    });
    expect(shortlisted.fields).not.toHaveProperty("cohort");
    expect(shortlisted.fields).not.toHaveProperty("learner_profile");
    expect(shortlisted.fields).not.toHaveProperty("is_enrolled");
    expect(dropout.guarded).toBeUndefined();
    expect(dropout.fields).toMatchObject({
      application_status: "Dropout",
      lifecycle_stage: "Dropout",
    });
  });

  it("writes no learner_profile and creates no links", async () => {
    await service().syncLearner(USER_ID);

    expect(writes().map((w) => w.leafType)).not.toContain("learner_profile");
    expect(records).not.toHaveProperty("ensureLink");
  });

  it("syncs pathways with rev_user", async () => {
    loader.load.mockResolvedValue(
      snapshot({
        enrollments: [],
        pathways: [
          {
            pathwayId: PATHWAY_ID,
            pathwayKey: "career_launch",
            pathwayName: "Career Launch",
            status: "WITHDRAWN",
            isActive: false,
            activatedAt: "2026-03-01T09:00:00Z",
          },
        ],
      })
    );

    const result = await service().syncLearner(USER_ID);

    expect(result.pathways).toBe(1);
    expect(writes()[0]).toMatchObject({
      leafType: DevRevLeafType.ELP_PATHWAY,
      uniqueKey: `ELPP:${USER_ID}:${PATHWAY_ID}`,
      title: `${USER_ID} · Career Launch`,
    });
    expect(writes()[0].fields).toMatchObject({
      rev_user: "don:revu/1",
      status: "Inactive",
      is_current: false,
    });
  });

  it.each([
    ["sync disabled", { DEVREV_SYNC_ENABLED: "false" }, snapshot()],
    ["user not found", {}, null],
    ["not a student", {}, snapshot({ isStudent: false })],
    [
      "no membership in an allowed cohort",
      { DEVREV_SYNC_COHORT_ALLOWLIST: "c9" },
      snapshot({ enrollments: [] }),
    ],
  ])("skips when %s", async (reason, env, loaded) => {
    loader.load.mockResolvedValue(loaded);

    const result = await service(env as Record<string, string>).syncLearner(
      USER_ID
    );

    expect(result).toMatchObject({ outcome: "skipped", reason });
    expect(records.upsertRevUser).not.toHaveBeenCalled();
    expect(records.upsertCustomObject).not.toHaveBeenCalled();
  });

  it("only resolves the Rev User when its own sync is switched off", async () => {
    await service({ DEVREV_SYNC_REV_USERS: "false" }).syncLearner(USER_ID);

    expect(records.upsertRevUser).not.toHaveBeenCalled();
    expect(records.resolveRevUser).toHaveBeenCalledWith(USER_ID);
    expect(writes()[0].fields.rev_user).toBe("don:revu/found");
  });

  it("writes no child when the Rev User fails", async () => {
    records.upsertRevUser.mockRejectedValue(
      new DevRevApiError("down", "x", 503, true, null, null, null)
    );

    const error = await service()
      .syncLearner(USER_ID)
      .catch((e) => e);

    expect(error).toBeInstanceOf(LearnerSyncError);
    expect(error.retryable).toBe(true);
    expect(records.upsertCustomObject).not.toHaveBeenCalled();
  });

  it("never writes an enrollment without its cohort, and notes that it is waiting", async () => {
    records.resolveCohort.mockRejectedValueOnce(
      new ParentMissingError(DevRevLeafType.ASPIRE_COHORT, "c2")
    );

    const error = await service()
      .syncLearner(USER_ID)
      .catch((e) => e);

    expect(writes().map((w) => w.cohortId)).toEqual(["c1"]);
    expect(records.markWaiting).toHaveBeenCalledWith(
      DevRevLeafType.ALP_ENROLLMENT,
      `${USER_ID}:c2`,
      USER_ID,
      "c2",
      expect.stringContaining("waiting for parent")
    );
    expect(error.retryable).toBe(true);
  });

  it("reports an unmapped member status and sends no status fields", async () => {
    loader.load.mockResolvedValue(
      snapshot({
        enrollments: [
          { cohortId: "c3", cohortName: "x", status: "archived", coursesCompleted: false, createdAt: null },
        ],
      })
    );

    await service().syncLearner(USER_ID);

    expect(writes()[0].fields.application_status).toBeUndefined();
    expect(writes()[0].fields.lifecycle_stage).toBeUndefined();
  });

  it("keeps going after one record fails, then fails the job", async () => {
    records.upsertCustomObject
      .mockRejectedValueOnce(
        new DevRevApiError("bad enum", "x", 400, false, null, null, null)
      )
      .mockImplementationOnce(async () => ({ row: {}, devrevId: "don:enr" }));

    const error = await service()
      .syncLearner(USER_ID)
      .catch((e) => e);

    expect(records.upsertCustomObject).toHaveBeenCalledTimes(2);
    expect(error).toBeInstanceOf(LearnerSyncError);
    expect(error.retryable).toBe(false);
    expect(error.rateLimitedMs).toBeNull();
  });

  it("reports a rate limit so the job can wait without using an attempt", async () => {
    records.upsertCustomObject.mockRejectedValueOnce(
      new DevRevApiError("slow down", "x", 429, true, 20000, null, null)
    );

    const error = await service()
      .syncLearner(USER_ID)
      .catch((e) => e);

    expect(error.retryable).toBe(true);
    expect(error.rateLimitedMs).toBe(20000);
  });

  it("respects the per-type switches", async () => {
    loader.load.mockResolvedValue(
      snapshot({
        pathways: [
          {
            pathwayId: PATHWAY_ID,
            pathwayKey: "p",
            pathwayName: "P",
            status: "ACTIVE",
            isActive: true,
            activatedAt: null,
          },
        ],
      })
    );

    const result = await service({
      DEVREV_SYNC_ALP_ENROLLMENT: "false",
      DEVREV_SYNC_ELP_PATHWAY: "false",
    }).syncLearner(USER_ID);

    expect(records.upsertCustomObject).not.toHaveBeenCalled();
    expect(result).toMatchObject({ enrollments: 0, pathways: 0 });
  });
});
