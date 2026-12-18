import { GUARDS_METADATA } from "@nestjs/common/constants";
import { JwtAuthGuard } from "../common/guards/keycloak.guard";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { MemberStatus } from "../cohortMembers/entities/cohort-member.entity";
import {
  BACKFILL_MAX_USER_IDS,
  DevRevBackfillDto,
  DevRevSyncController,
} from "./devrev-sync.controller";

const USER_ID = "6f1c2a3b-0000-4000-8000-000000000001";
const COHORT_ID = "c0000000-0000-4000-8000-000000000002";

/** Minimal Express response that records what the handler sent. */
function response() {
  const res: any = {};
  res.status = jest.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json = jest.fn((body: any) => {
    res.body = body;
    return res;
  });
  return res;
}

describe("DevRevSyncController", () => {
  let queue: {
    isRunning: boolean;
    enqueueLearners: jest.Mock;
    enqueueCohorts: jest.Mock;
    jobCounts: jest.Mock;
  };
  let records: {
    markForResync: jest.Mock;
    markCohortForResync: jest.Mock;
    userIdsToRetry: jest.Mock;
    cohortIdsToRetry: jest.Mock;
  };
  let loader: { userIdsInCohort: jest.Mock; userIdsForBackfill: jest.Mock };
  let controller: DevRevSyncController;

  beforeEach(() => {
    queue = {
      isRunning: true,
      enqueueLearners: jest.fn(async (ids: string[]) => ids.length),
      enqueueCohorts: jest.fn(async (ids: string[]) => ids.length),
      jobCounts: jest.fn(async () => ({})),
    };
    records = {
      markForResync: jest.fn(async () => 1),
      markCohortForResync: jest.fn(async () => undefined),
      userIdsToRetry: jest.fn(async () => ["u1", "u2"]),
      cohortIdsToRetry: jest.fn(async () => ["c1"]),
    };
    loader = {
      userIdsInCohort: jest.fn(async () => ["u1", "u2", "u3"]),
      userIdsForBackfill: jest.fn(async () => ["u1", "u2", "u3"]),
    };
    controller = new DevRevSyncController(
      queue as any,
      records as any,
      loader as any,
      {} as any
    );
  });

  describe("resync", () => {
    it("re-sends one learner in full", async () => {
      const res = response();

      await controller.resync({ userId: USER_ID }, res);

      expect(records.markForResync).toHaveBeenCalledWith([USER_ID]);
      expect(queue.enqueueLearners).toHaveBeenCalledWith([USER_ID]);
      expect(queue.enqueueCohorts).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(200);
      expect(res.body.result).toEqual({ queued: 1 });
    });

    it("re-sends a whole cohort in full, its own record first", async () => {
      const res = response();

      await controller.resync({ cohortId: COHORT_ID }, res);

      expect(records.markCohortForResync).toHaveBeenCalledWith(COHORT_ID);
      expect(queue.enqueueCohorts).toHaveBeenCalledWith([COHORT_ID]);
      expect(queue.enqueueCohorts.mock.invocationCallOrder[0]).toBeLessThan(
        queue.enqueueLearners.mock.invocationCallOrder[0]
      );
      expect(loader.userIdsInCohort).toHaveBeenCalledWith(COHORT_ID);
      expect(records.markForResync).toHaveBeenCalledWith(["u1", "u2", "u3"]);
      expect(res.body.result).toEqual({ queued: 3 });
    });

    it("needs a userId or a cohortId", async () => {
      const res = response();

      await controller.resync({}, res);

      expect(res.statusCode).toBe(400);
      expect(queue.enqueueLearners).not.toHaveBeenCalled();
    });
  });

  describe("backfill", () => {
    it("queues the cohort without clearing payload hashes", async () => {
      const res = response();

      await controller.backfill({ cohortId: COHORT_ID }, res);

      expect(records.markForResync).not.toHaveBeenCalled();
      expect(queue.enqueueCohorts).toHaveBeenCalledWith([COHORT_ID]);
      expect(loader.userIdsForBackfill).toHaveBeenCalledWith({
        cohortId: COHORT_ID,
        statuses: undefined,
        autoTags: undefined,
        userIds: undefined,
      });
      expect(queue.enqueueLearners).toHaveBeenCalledWith(["u1", "u2", "u3"]);
      expect(res.body.result).toEqual({
        learners: 3,
        queued: 3,
        dryRun: false,
      });
    });

    it("queues only members with the given statuses", async () => {
      const res = response();
      loader.userIdsForBackfill.mockResolvedValueOnce(["u2"]);

      await controller.backfill(
        { cohortId: COHORT_ID, status: [MemberStatus.SHORTLISTED] },
        res
      );

      expect(loader.userIdsForBackfill).toHaveBeenCalledWith(
        expect.objectContaining({
          cohortId: COHORT_ID,
          statuses: [MemberStatus.SHORTLISTED],
        })
      );
      expect(queue.enqueueCohorts).toHaveBeenCalledWith([COHORT_ID]);
      expect(queue.enqueueLearners).toHaveBeenCalledWith(["u2"]);
      expect(res.body.result).toEqual({
        learners: 1,
        queued: 1,
        dryRun: false,
        status: ["shortlisted"],
      });
    });

    it("narrows a cohort by auto tags and userIds", async () => {
      const res = response();
      loader.userIdsForBackfill.mockResolvedValueOnce(["u1"]);

      await controller.backfill(
        {
          cohortId: COHORT_ID,
          status: [MemberStatus.SHORTLISTED],
          autoTags: ["completed_alumni"],
          userIds: [USER_ID],
        },
        res
      );

      expect(loader.userIdsForBackfill).toHaveBeenCalledWith({
        cohortId: COHORT_ID,
        statuses: [MemberStatus.SHORTLISTED],
        autoTags: ["completed_alumni"],
        userIds: [USER_ID],
      });
      expect(queue.enqueueCohorts).toHaveBeenCalledWith([COHORT_ID]);
      expect(queue.enqueueLearners).toHaveBeenCalledWith(["u1"]);
      expect(res.body.result).toEqual({
        learners: 1,
        queued: 1,
        dryRun: false,
        status: ["shortlisted"],
        autoTags: ["completed_alumni"],
        userIdsGiven: 1,
      });
    });

    it("queues a list of users without any cohort record", async () => {
      const res = response();
      loader.userIdsForBackfill.mockResolvedValueOnce([USER_ID]);

      await controller.backfill(
        { userIds: [USER_ID], autoTags: ["completed_alumni"] },
        res
      );

      expect(loader.userIdsForBackfill).toHaveBeenCalledWith({
        cohortId: undefined,
        statuses: undefined,
        autoTags: ["completed_alumni"],
        userIds: [USER_ID],
      });
      expect(queue.enqueueCohorts).not.toHaveBeenCalled();
      expect(queue.enqueueLearners).toHaveBeenCalledWith([USER_ID]);
      expect(res.body.result).toMatchObject({ learners: 1, queued: 1 });
    });

    it.each([
      ["nothing to select", {}],
      ["only auto tags", { autoTags: ["completed_alumni"] }],
      [
        "status without a cohort",
        { userIds: [USER_ID], status: [MemberStatus.SHORTLISTED] },
      ],
    ])("answers 400 for %s", async (_name, body) => {
      const res = response();

      await controller.backfill(body as any, res);

      expect(res.statusCode).toBe(400);
      expect(loader.userIdsForBackfill).not.toHaveBeenCalled();
      expect(queue.enqueueLearners).not.toHaveBeenCalled();
    });

    it("only counts in dry-run", async () => {
      const res = response();

      await controller.backfill({ cohortId: COHORT_ID, dryRun: true }, res);

      expect(queue.enqueueLearners).not.toHaveBeenCalled();
      expect(queue.enqueueCohorts).not.toHaveBeenCalled();
      expect(res.body.result).toEqual({
        learners: 3,
        queued: 0,
        dryRun: true,
      });
    });
  });

  it("retry-failed queues only the cohorts and learners worth retrying", async () => {
    const res = response();

    await controller.retryFailed(res);

    expect(queue.enqueueCohorts).toHaveBeenCalledWith(["c1"]);
    expect(queue.enqueueLearners).toHaveBeenCalledWith(["u1", "u2"]);
    expect(res.body.result).toEqual({ queued: 2, cohorts: 1 });
  });

  it.each(["resync", "backfill", "status", "retryFailed"])(
    "%s requires a JWT",
    (handler) => {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        (DevRevSyncController.prototype as any)[handler]
      );
      expect(guards).toContain(JwtAuthGuard);
    }
  );

  it.each([
    [
      "resync",
      (c: DevRevSyncController, res: any) => c.resync({ userId: USER_ID }, res),
    ],
    [
      "backfill",
      (c: DevRevSyncController, res: any) =>
        c.backfill({ cohortId: COHORT_ID }, res),
    ],
    ["retry-failed", (c: DevRevSyncController, res: any) => c.retryFailed(res)],
  ])("%s answers 409 while sync is off", async (_name, call) => {
    queue.isRunning = false;
    const res = response();

    await call(controller, res);

    expect(res.statusCode).toBe(409);
    expect(queue.enqueueLearners).not.toHaveBeenCalled();
  });

  describe("DevRevBackfillDto", () => {
    const errors = async (body: object) =>
      (await validate(plainToInstance(DevRevBackfillDto, body))).map(
        (e) => e.property
      );
    const cohortId = "11111111-1111-4111-8111-111111111111";

    it("accepts known CohortMembers statuses or no status", async () => {
      expect(await errors({ cohortId })).toEqual([]);
      expect(
        await errors({ cohortId, status: ["shortlisted", "submitted"] })
      ).toEqual([]);
    });

    it("rejects unknown statuses, an empty list, or a plain string", async () => {
      expect(await errors({ cohortId, status: ["Shortlisted"] })).toEqual([
        "status",
      ]);
      expect(await errors({ cohortId, status: [] })).toEqual(["status"]);
      expect(await errors({ cohortId, status: "shortlisted" })).toEqual([
        "status",
      ]);
    });

    it("accepts userIds and autoTags, with or without a cohortId", async () => {
      expect(
        await errors({ userIds: [cohortId], autoTags: ["completed_alumni"] })
      ).toEqual([]);
      expect(
        await errors({ cohortId, userIds: [cohortId], autoTags: ["a", "b"] })
      ).toEqual([]);
    });

    it("rejects bad userIds and autoTags", async () => {
      expect(await errors({ userIds: ["not-a-uuid"] })).toEqual(["userIds"]);
      expect(await errors({ userIds: [] })).toEqual(["userIds"]);
      expect(
        await errors({
          userIds: Array(BACKFILL_MAX_USER_IDS + 1).fill(cohortId),
        })
      ).toEqual(["userIds"]);
      expect(await errors({ cohortId, autoTags: [] })).toEqual(["autoTags"]);
      expect(await errors({ cohortId, autoTags: [""] })).toEqual(["autoTags"]);
      expect(await errors({ cohortId, autoTags: "completed_alumni" })).toEqual([
        "autoTags",
      ]);
    });
  });
});
