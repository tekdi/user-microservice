import { DelayedError, UnrecoverableError } from "bullmq";
import { DevRevApiError } from "./devrev.client";
import { DevRevSyncConfig } from "./devrev-sync.config";
import { COHORT_JOB, DevRevSyncQueue, LEARNER_JOB } from "./devrev-sync.queue";
import { LearnerSyncError } from "./learner-sync.service";

function config(): DevRevSyncConfig {
  const values: Record<string, string> = { DEVREV_SYNC_ENABLED: "false" };
  return new DevRevSyncConfig({ get: (key: string) => values[key] } as any);
}

/** The worker's job handler, driven directly (no Redis). */
describe("DevRevSyncQueue job handling", () => {
  let learnerSync: { syncLearner: jest.Mock };
  let cohortSync: { syncCohort: jest.Mock };
  let queue: DevRevSyncQueue;
  const job = (name: string, data: any) => ({
    id: "1",
    name,
    data,
    moveToDelayed: jest.fn().mockResolvedValue(undefined),
  });
  const run = (j: any) => (queue as any).process(j, "token");

  beforeEach(() => {
    learnerSync = { syncLearner: jest.fn().mockResolvedValue({ outcome: "synced" }) };
    cohortSync = { syncCohort: jest.fn().mockResolvedValue({ outcome: "synced" }) };
    queue = new DevRevSyncQueue(
      config(),
      {} as any,
      learnerSync as any,
      cohortSync as any,
      {} as any
    );
  });

  it("routes learner and cohort jobs", async () => {
    await run(job(LEARNER_JOB, { userId: "u1" }));
    await run(job(COHORT_JOB, { cohortId: "c1" }));

    expect(learnerSync.syncLearner).toHaveBeenCalledWith("u1");
    expect(cohortSync.syncCohort).toHaveBeenCalledWith("c1");
  });

  it("delays a rate-limited job without using up an attempt", async () => {
    const j = job(LEARNER_JOB, { userId: "u1" });
    learnerSync.syncLearner.mockRejectedValue(
      new LearnerSyncError("429", true, 20000, 20000)
    );
    const before = Date.now();

    await expect(run(j)).rejects.toBeInstanceOf(DelayedError);
    const [until, token] = j.moveToDelayed.mock.calls[0];
    expect(until).toBeGreaterThanOrEqual(before + 20000);
    expect(token).toBe("token");
  });

  it("delays a rate-limited cohort job too", async () => {
    const j = job(COHORT_JOB, { cohortId: "c1" });
    cohortSync.syncCohort.mockRejectedValue(
      new DevRevApiError("429", "x", 429, true, 5000, null, null)
    );

    await expect(run(j)).rejects.toBeInstanceOf(DelayedError);
    expect(j.moveToDelayed).toHaveBeenCalled();
  });

  it("stops retrying an error retrying can't fix", async () => {
    cohortSync.syncCohort.mockRejectedValue(
      new DevRevApiError("schema", "x", 400, false, null, null, null, "field_not_in_schema")
    );

    await expect(run(job(COHORT_JOB, { cohortId: "c1" }))).rejects.toBeInstanceOf(
      UnrecoverableError
    );
  });

  it("lets BullMQ retry other failures", async () => {
    const error = new Error("database down");
    learnerSync.syncLearner.mockRejectedValue(error);

    await expect(run(job(LEARNER_JOB, { userId: "u1" }))).rejects.toBe(error);
  });
});
