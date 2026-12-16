import { CohortSyncService } from "./cohort-sync.service";
import { CohortSource } from "./cohort-payloads";
import { DevRevSyncConfig } from "./devrev-sync.config";
import { DevRevLeafType, NO_USER_ID } from "./entities/devrev-sync.entity";

const COHORT_ID = "c0000000-0000-4000-8000-000000000002";

function config(env: Record<string, string> = {}): DevRevSyncConfig {
  const values: Record<string, string> = {
    DEVREV_SYNC_ENABLED: "true",
    DEVREV_TOKEN: "t",
    ...env,
  };
  return new DevRevSyncConfig({ get: (key: string) => values[key] } as any);
}

function cohort(overrides: Partial<CohortSource> = {}): CohortSource {
  return {
    cohortId: COHORT_ID,
    name: "ALP-2026-C2",
    status: "active",
    parentId: null,
    startDate: null,
    endDate: null,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

describe("CohortSyncService", () => {
  let loader: { loadCohort: jest.Mock };
  let records: { upsertCustomObject: jest.Mock };

  const service = (env: Record<string, string> = {}) =>
    new CohortSyncService(config(env), loader as any, records as any);

  beforeEach(() => {
    loader = { loadCohort: jest.fn().mockResolvedValue(cohort()) };
    records = {
      upsertCustomObject: jest
        .fn()
        .mockResolvedValue({ row: {}, devrevId: "don:coht/1" }),
    };
  });

  it("writes the aspire_cohort record keyed by cohort ID", async () => {
    await expect(service().syncCohort(COHORT_ID)).resolves.toEqual({
      cohortId: COHORT_ID,
      outcome: "synced",
    });
    expect(records.upsertCustomObject).toHaveBeenCalledWith({
      leafType: DevRevLeafType.ASPIRE_COHORT,
      uniqueKey: `COHT:${COHORT_ID}`,
      externalId: COHORT_ID,
      title: "ALP-2026-C2",
      fields: expect.objectContaining({
        external_id: COHORT_ID,
        cohort_id: COHORT_ID,
        cohort_name: "ALP-2026-C2",
        program: "ALP",
        status: "Active",
      }),
      userId: NO_USER_ID,
      cohortId: COHORT_ID,
    });
  });

  it.each([
    ["sync disabled", { DEVREV_SYNC_ENABLED: "false" }, cohort()],
    ["aspire_cohort sync is off", { DEVREV_SYNC_ASPIRE_COHORT: "false" }, cohort()],
    ["cohort not in the allowlist", { DEVREV_SYNC_COHORT_ALLOWLIST: "other" }, cohort()],
    ["cohort not found", {}, null],
    ["not a top-level cohort", {}, cohort({ parentId: "parent" })],
  ])("skips when %s", async (reason, env, loaded) => {
    loader.loadCohort.mockResolvedValue(loaded);

    await expect(
      service(env as Record<string, string>).syncCohort(COHORT_ID)
    ).resolves.toMatchObject({ outcome: "skipped", reason });
    expect(records.upsertCustomObject).not.toHaveBeenCalled();
  });
});
