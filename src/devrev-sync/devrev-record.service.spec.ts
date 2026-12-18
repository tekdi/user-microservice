import { DevRevApiError } from "./devrev.client";
import {
  CustomObjectUpsert,
  DevRevRecordService,
  ParentMissingError,
} from "./devrev-record.service";
import { DevRevSyncConfig } from "./devrev-sync.config";
import {
  DevRevLeafType,
  DevRevSync,
  DevRevSyncStatus,
  NO_USER_ID,
} from "./entities/devrev-sync.entity";

const USER_ID = "6f1c2a3b-0000-4000-8000-000000000001";
const COHORT_ID = "c0000000-0000-4000-8000-000000000002";

function config(env: Record<string, string> = {}): DevRevSyncConfig {
  const values: Record<string, string> = {
    DEVREV_SYNC_ENABLED: "true",
    DEVREV_TOKEN: "t",
    ...env,
  };
  return new DevRevSyncConfig({ get: (key: string) => values[key] } as any);
}

function apiError(
  status: number,
  message = "x",
  options: { retryable?: boolean; schemaError?: string; retryAfterMs?: number } = {}
) {
  return new DevRevApiError(
    message,
    "x",
    status,
    options.retryable ?? false,
    options.retryAfterMs ?? null,
    null,
    { message },
    options.schemaError ?? null
  );
}

/** In-memory stand-in for the DevRevSync repository. */
function memoryRepository() {
  const rows = new Map<string, DevRevSync>();
  const key = (r: Partial<DevRevSync>) => `${r.leafType}|${r.externalId}`;
  return {
    rows,
    findOne: jest.fn(async ({ where }) => {
      const row = rows.get(key(where));
      return row ? { ...row } : null;
    }),
    create: jest.fn((data) => ({ ...data } as DevRevSync)),
    save: jest.fn(async (row: DevRevSync) => {
      rows.set(key(row), { ...row });
      return row;
    }),
    update: jest.fn(async () => ({ affected: 1 })),
    find: jest.fn(async (_options: any) => [] as Partial<DevRevSync>[]),
  };
}

const enrollment = (
  overrides: Partial<CustomObjectUpsert> = {}
): CustomObjectUpsert => ({
  leafType: DevRevLeafType.ALP_ENROLLMENT,
  uniqueKey: `ALPE:${USER_ID}:${COHORT_ID}`,
  externalId: `${USER_ID}:${COHORT_ID}`,
  title: `${USER_ID} · ALP-2026-C2`,
  fields: {
    application_status: "Submitted",
    lifecycle_stage: "Application Submitted",
  },
  userId: USER_ID,
  cohortId: COHORT_ID,
  ...overrides,
});

describe("DevRevRecordService", () => {
  let client: { post: jest.Mock };
  let repository: ReturnType<typeof memoryRepository>;
  let service: DevRevRecordService;

  const calls = () => client.post.mock.calls.map(([endpoint]) => endpoint);
  const body = (endpoint: string) =>
    client.post.mock.calls.find(([e]) => e === endpoint)?.[1];
  const make = (env: Record<string, string> = {}) =>
    new DevRevRecordService(client as any, config(env), repository as any);

  beforeEach(() => {
    client = { post: jest.fn() };
    repository = memoryRepository();
    service = make();
  });

  describe("upsertCustomObject", () => {
    it("creates a new record with unique_key, tnt__ fields and the tenant fragment", async () => {
      client.post.mockResolvedValueOnce({ custom_object: { id: "don:enr/1" } });

      const result = await service.upsertCustomObject(enrollment());

      expect(client.post).toHaveBeenCalledWith("custom-objects.create", {
        leaf_type: "alp_enrollment",
        unique_key: `ALPE:${USER_ID}:${COHORT_ID}`,
        title: `${USER_ID} · ALP-2026-C2`,
        custom_schema_spec: { tenant_fragment: true },
        custom_fields: {
          tnt__application_status: "Submitted",
          tnt__lifecycle_stage: "Application Submitted",
        },
      });
      expect(result.devrevId).toBe("don:enr/1");
      expect(result.row).toMatchObject({
        devrevId: "don:enr/1",
        status: DevRevSyncStatus.SYNCED,
        uniqueKey: `ALPE:${USER_ID}:${COHORT_ID}`,
      });
    });

    it("skips the call when the payload hasn't changed", async () => {
      client.post.mockResolvedValue({ custom_object: { id: "don:enr/1" } });
      await service.upsertCustomObject(enrollment());
      client.post.mockClear();

      const result = await service.upsertCustomObject(enrollment());

      expect(client.post).not.toHaveBeenCalled();
      expect(result.devrevId).toBe("don:enr/1");
    });

    it("updates by the stored DevRev ID once the record exists", async () => {
      client.post.mockResolvedValue({ custom_object: { id: "don:enr/1" } });
      await service.upsertCustomObject(enrollment());
      client.post.mockClear();

      await service.upsertCustomObject(
        enrollment({ fields: { application_status: "Rejected" } })
      );

      expect(calls()).toEqual(["custom-objects.update"]);
      expect(body("custom-objects.update")).toMatchObject({
        id: "don:enr/1",
        custom_fields: { tnt__application_status: "Rejected" },
      });
    });

    it("finds the record by tnt__external_id after a unique_key conflict, then updates it", async () => {
      client.post
        .mockRejectedValueOnce(apiError(409))
        .mockResolvedValueOnce({ result: [{ id: "don:enr/9" }] })
        .mockResolvedValueOnce({});

      const result = await service.upsertCustomObject(enrollment());

      expect(calls()).toEqual([
        "custom-objects.create",
        "custom-objects.list",
        "custom-objects.update",
      ]);
      expect(body("custom-objects.list")).toEqual({
        leaf_type: "alp_enrollment",
        filter: ["eq", "$custom_fields.tnt__external_id", `${USER_ID}:${COHORT_ID}`],
      });
      expect(result.devrevId).toBe("don:enr/9");
    });

    it("creates the record again when it was deleted in DevRev", async () => {
      client.post.mockResolvedValue({ custom_object: { id: "don:enr/1" } });
      await service.upsertCustomObject(enrollment());
      client.post
        .mockReset()
        .mockRejectedValueOnce(apiError(404))
        .mockResolvedValueOnce({ custom_object: { id: "don:enr/2" } });

      const result = await service.upsertCustomObject(
        enrollment({ fields: { application_status: "Rejected" } })
      );

      expect(calls()).toEqual(["custom-objects.update", "custom-objects.create"]);
      expect(result.devrevId).toBe("don:enr/2");
    });

    it("does not re-create on a 404 that is a schema error", async () => {
      client.post.mockResolvedValue({ custom_object: { id: "don:enr/1" } });
      await service.upsertCustomObject(enrollment());
      client.post
        .mockReset()
        .mockRejectedValueOnce(
          apiError(404, "x", { schemaError: "tenant_fragment_not_found" })
        );

      await expect(
        service.upsertCustomObject(
          enrollment({ fields: { application_status: "Rejected" } })
        )
      ).rejects.toBeInstanceOf(DevRevApiError);
      expect(calls()).toEqual(["custom-objects.update"]);
      expect(
        repository.rows.get(`alp_enrollment|${USER_ID}:${COHORT_ID}`)?.status
      ).toBe(DevRevSyncStatus.REJECTED);
    });

    it("marks a retryable failure FAILED and counts the attempt", async () => {
      client.post.mockRejectedValueOnce(apiError(503, "x", { retryable: true }));

      await expect(service.upsertCustomObject(enrollment())).rejects.toThrow();

      expect(
        repository.rows.get(`alp_enrollment|${USER_ID}:${COHORT_ID}`)
      ).toMatchObject({ status: DevRevSyncStatus.FAILED, attempts: 1 });
    });

    it("does not count a rate limit as an attempt", async () => {
      client.post.mockRejectedValueOnce(
        apiError(429, "x", { retryable: true, retryAfterMs: 1000 })
      );

      await expect(service.upsertCustomObject(enrollment())).rejects.toThrow();

      expect(
        repository.rows.get(`alp_enrollment|${USER_ID}:${COHORT_ID}`)
      ).toMatchObject({ status: DevRevSyncStatus.FAILED, attempts: 0 });
    });

    describe("guarded lifecycle_stage", () => {
      const shortlisted = () =>
        enrollment({
          fields: {
            application_status: "Shortlisted",
            lifecycle_stage: "Shortlisted",
          },
          guarded: {
            field: "lifecycle_stage",
            replaces: ["Application Started", "Application Submitted", "Applied"],
          },
        });

      it("sends it on create without reading DevRev", async () => {
        client.post.mockResolvedValueOnce({ custom_object: { id: "don:enr/1" } });

        await service.upsertCustomObject(shortlisted());

        expect(calls()).toEqual(["custom-objects.create"]);
        expect(body("custom-objects.create").custom_fields).toMatchObject({
          tnt__lifecycle_stage: "Shortlisted",
        });
      });

      it.each([
        ["Application Submitted", true],
        ["Applied", true],
        ["Dropout", false],
        ["Application Started", true],
        ["In Progress", false],
        ["Passed", false],
        [undefined, false],
      ])("over a current value of %s: sent = %s", async (current, sent) => {
        client.post.mockResolvedValue({ custom_object: { id: "don:enr/1" } });
        await service.upsertCustomObject(enrollment());
        client.post.mockReset().mockImplementation(async (endpoint: string) =>
          endpoint === "custom-objects.get"
            ? {
                custom_object: {
                  id: "don:enr/1",
                  custom_fields: current ? { tnt__lifecycle_stage: current } : {},
                },
              }
            : {}
        );

        await service.upsertCustomObject(shortlisted());

        expect(calls()).toEqual(["custom-objects.get", "custom-objects.update"]);
        expect(body("custom-objects.get")).toEqual({ id: "don:enr/1" });
        const fields = body("custom-objects.update").custom_fields;
        expect(fields.tnt__application_status).toBe("Shortlisted");
        expect("tnt__lifecycle_stage" in fields).toBe(sent);
      });
    });
  });

  describe("upsertRevUser", () => {
    const profile = { aspire_user_id: USER_ID, current_country: "Kenya" };

    it("creates the Rev User with display_name = userId, the tenant fragment, and no email or rev_org", async () => {
      client.post
        .mockResolvedValueOnce({ rev_users: [] })
        .mockResolvedValueOnce({ rev_user: { id: "don:revu/1" } });

      const result = await service.upsertRevUser(USER_ID, profile);

      expect(calls()).toEqual(["rev-users.list", "rev-users.create"]);
      expect(body("rev-users.list")).toEqual({ external_ref: [USER_ID] });
      expect(body("rev-users.create")).toEqual({
        display_name: USER_ID,
        external_ref: USER_ID,
        custom_schema_spec: { tenant_fragment: true },
        custom_fields: {
          tnt__aspire_user_id: USER_ID,
          tnt__current_country: "Kenya",
        },
      });
      expect(result.devrevId).toBe("don:revu/1");
    });

    it("updates only the custom fields that changed", async () => {
      client.post
        .mockResolvedValueOnce({ rev_users: [{ id: "don:revu/1" }] })
        .mockResolvedValueOnce({
          rev_user: {
            id: "don:revu/1",
            custom_fields: {
              tnt__aspire_user_id: USER_ID,
              tnt__current_country: "Ghana",
              tnt__latest_alp_status: "In Progress",
            },
          },
        })
        .mockResolvedValueOnce({});

      await service.upsertRevUser(USER_ID, profile);

      expect(calls()).toEqual([
        "rev-users.list",
        "rev-users.get",
        "rev-users.update",
      ]);
      expect(body("rev-users.update")).toEqual({
        id: "don:revu/1",
        custom_schema_spec: { tenant_fragment: true },
        custom_fields: { tnt__current_country: "Kenya" },
      });
    });

    it("sends no update when DevRev already has every value", async () => {
      client.post
        .mockResolvedValueOnce({ rev_users: [{ id: "don:revu/1" }] })
        .mockResolvedValueOnce({
          rev_user: {
            id: "don:revu/1",
            custom_fields: {
              tnt__aspire_user_id: USER_ID,
              tnt__current_country: "Kenya",
            },
          },
        });

      await service.upsertRevUser(USER_ID, profile);

      expect(calls()).toEqual(["rev-users.list", "rev-users.get"]);
    });

    it("creates the Rev User again when the stored one was deleted", async () => {
      repository.rows.set(`rev_user|${USER_ID}`, {
        leafType: DevRevLeafType.REV_USER,
        externalId: USER_ID,
        userId: USER_ID,
        devrevId: "don:revu/old",
        status: DevRevSyncStatus.SYNCED,
        payloadHash: "old",
      } as DevRevSync);
      client.post
        .mockRejectedValueOnce(apiError(404))
        .mockResolvedValueOnce({ rev_user: { id: "don:revu/2" } });

      const result = await service.upsertRevUser(USER_ID, profile);

      expect(calls()).toEqual(["rev-users.get", "rev-users.create"]);
      expect(result.devrevId).toBe("don:revu/2");
    });
  });

  describe("parent resolution", () => {
    it("uses the stored Rev User ID without calling DevRev", async () => {
      repository.rows.set(`rev_user|${USER_ID}`, {
        leafType: DevRevLeafType.REV_USER,
        externalId: USER_ID,
        devrevId: "don:revu/1",
      } as DevRevSync);

      await expect(service.resolveRevUser(USER_ID)).resolves.toBe("don:revu/1");
      expect(client.post).not.toHaveBeenCalled();
    });

    it("finds the Rev User by external_ref and remembers it", async () => {
      client.post.mockResolvedValueOnce({ rev_users: [{ id: "don:revu/3" }] });

      await expect(service.resolveRevUser(USER_ID)).resolves.toBe("don:revu/3");
      expect(repository.rows.get(`rev_user|${USER_ID}`)?.devrevId).toBe(
        "don:revu/3"
      );
    });

    it("creates a missing Rev User with key fields only", async () => {
      client.post
        .mockResolvedValueOnce({ rev_users: [] })
        .mockResolvedValueOnce({ rev_user: { id: "don:revu/4" } });

      await expect(service.resolveRevUser(USER_ID)).resolves.toBe("don:revu/4");
      expect(body("rev-users.create")).toEqual({
        display_name: USER_ID,
        external_ref: USER_ID,
      });
    });

    it("waits instead when DEVREV_SYNC_CREATE_PARENTS=false", async () => {
      service = make({ DEVREV_SYNC_CREATE_PARENTS: "false" });
      client.post.mockResolvedValueOnce({ rev_users: [] });

      await expect(service.resolveRevUser(USER_ID)).rejects.toBeInstanceOf(
        ParentMissingError
      );
      expect(calls()).toEqual(["rev-users.list"]);
    });

    it("finds the cohort by tnt__external_id", async () => {
      client.post.mockResolvedValueOnce({ result: [{ id: "don:coht/1" }] });

      await expect(
        service.resolveCohort(COHORT_ID, "ALP-2026-C2")
      ).resolves.toBe("don:coht/1");
      expect(body("custom-objects.list")).toEqual({
        leaf_type: "aspire_cohort",
        filter: ["eq", "$custom_fields.tnt__external_id", COHORT_ID],
      });
      expect(repository.rows.get(`aspire_cohort|${COHORT_ID}`)).toMatchObject({
        devrevId: "don:coht/1",
        userId: NO_USER_ID,
        cohortId: COHORT_ID,
      });
    });

    it("creates a missing cohort with key fields only, then asks for a full sync", async () => {
      const stubbed: string[] = [];
      service.onCohortStubCreated = (id) => stubbed.push(id);
      client.post
        .mockResolvedValueOnce({ result: [] })
        .mockResolvedValueOnce({ custom_object: { id: "don:coht/2" } });

      await expect(
        service.resolveCohort(COHORT_ID, "ALP-2026-C2")
      ).resolves.toBe("don:coht/2");
      expect(body("custom-objects.create")).toEqual({
        leaf_type: "aspire_cohort",
        unique_key: `COHT:${COHORT_ID}`,
        title: "ALP-2026-C2",
        custom_schema_spec: { tenant_fragment: true },
        custom_fields: {
          tnt__external_id: COHORT_ID,
          tnt__cohort_id: COHORT_ID,
        },
      });
      expect(stubbed).toEqual([COHORT_ID]);
    });

    it("waits for a missing cohort when DEVREV_SYNC_CREATE_PARENTS=false", async () => {
      service = make({ DEVREV_SYNC_CREATE_PARENTS: "false" });
      client.post.mockResolvedValueOnce({ result: [] });

      await expect(
        service.resolveCohort(COHORT_ID, "ALP-2026-C2")
      ).rejects.toBeInstanceOf(ParentMissingError);
    });
  });

  describe("dry-run", () => {
    it("returns the placeholder ID but stores no DevRev ID", async () => {
      service = make({ DEVREV_SYNC_DRY_RUN: "true" });
      client.post.mockResolvedValueOnce({ id: "don:dry-run:custom-objects:1" });

      const result = await service.upsertCustomObject(enrollment());

      expect(result.devrevId).toBe("don:dry-run:custom-objects:1");
      expect(result.row).toMatchObject({
        status: DevRevSyncStatus.DRY_RUN,
      });
      expect(result.row.devrevId).toBeUndefined();
    });
  });

  describe("retry selection", () => {
    it("asks only for learners' FAILED records within the auto-retry limit", async () => {
      repository.find.mockResolvedValueOnce([
        { userId: "u1" },
        { userId: "u1" },
        { userId: "u2" },
      ]);

      await expect(service.userIdsToRetry()).resolves.toEqual(["u1", "u2"]);
      const where = repository.find.mock.calls[0][0].where;
      expect(where.status).toBe(DevRevSyncStatus.FAILED);
      expect(where.userId).toMatchObject({ _type: "not", _value: NO_USER_ID });
      expect(where.attempts).toMatchObject({ _type: "lessThan", _value: 20 });
    });

    it("lists cohorts whose aspire_cohort record failed", async () => {
      repository.find.mockResolvedValueOnce([
        { cohortId: "c1" },
        { cohortId: "c1" },
      ]);

      await expect(service.cohortIdsToRetry()).resolves.toEqual(["c1"]);
      expect(repository.find.mock.calls[0][0].where.leafType).toBe(
        "aspire_cohort"
      );
    });
  });
});
