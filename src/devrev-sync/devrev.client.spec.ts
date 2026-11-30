import { Logger } from "@nestjs/common";
import axios from "axios";
import {
  DEFAULT_RATE_LIMIT_WAIT_MS,
  DevRevApiError,
  DevRevClient,
  customFieldsOf,
  firstArray,
  idOf,
  recordOf,
} from "./devrev.client";
import { DevRevSyncConfig } from "./devrev-sync.config";

const TOKEN = "secret-pat-value";

function config(env: Record<string, string> = {}): DevRevSyncConfig {
  const values: Record<string, string> = {
    DEVREV_SYNC_ENABLED: "true",
    DEVREV_TOKEN: TOKEN,
    DEVREV_BASE_URL: "https://api.devrev.ai/",
    ...env,
  };
  return new DevRevSyncConfig({ get: (key: string) => values[key] } as any);
}

function httpError(
  status: number,
  data: any = {},
  headers: Record<string, string> = {}
) {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    isAxiosError: true,
    response: { status, data, headers },
  });
}

describe("DevRevClient", () => {
  let post: jest.SpyInstance;
  let client: DevRevClient;
  let sleeps: number[];
  let logged: string[];

  beforeEach(() => {
    post = jest.spyOn(axios, "post");
    client = new DevRevClient(config());
    sleeps = [];
    jest
      .spyOn(client as any, "sleep")
      .mockImplementation(async (ms: number) => {
        sleeps.push(ms);
      });
    logged = [];
    for (const level of ["log", "warn", "error", "debug"] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation((message: any) => {
        logged.push(String(message));
      });
    }
  });

  afterEach(() => jest.restoreAllMocks());

  it("posts to the endpoint with the bearer token and returns the body", async () => {
    post.mockResolvedValue({
      status: 200,
      data: { custom_object: { id: "don:1" } },
      headers: {},
    });

    const result = await client.post("custom-objects.create", { a: 1 });

    expect(result).toEqual({ custom_object: { id: "don:1" } });
    expect(post).toHaveBeenCalledWith(
      "https://api.devrev.ai/custom-objects.create",
      { a: 1 },
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: `Bearer ${TOKEN}` }),
        timeout: 15000,
      })
    );
  });

  it("hands a 429 straight to the queue with Retry-After, without waiting in place", async () => {
    post.mockRejectedValue(httpError(429, {}, { "retry-after": "3" }));

    const error = await client.post("rev-users.list", {}).catch((e) => e);

    expect(post).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
    expect(error.isRateLimited).toBe(true);
    expect(error.retryable).toBe(true);
    expect(error.retryAfterMs).toBe(3000);
  });

  it("waits a default time on a 429 without Retry-After", async () => {
    post.mockRejectedValue(httpError(429));

    const error = await client.post("rev-users.list", {}).catch((e) => e);

    expect(error.retryAfterMs).toBe(DEFAULT_RATE_LIMIT_WAIT_MS);
  });

  it("gives up on repeated 5xx with a retryable error", async () => {
    post.mockRejectedValue(httpError(503, { message: "unavailable" }));

    const error = await client
      .post("custom-objects.update", {})
      .catch((e) => e);

    expect(error).toBeInstanceOf(DevRevApiError);
    expect(error.retryable).toBe(true);
    expect(error.status).toBe(503);
    expect(post).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([2000, 4000]);
  });

  it("treats network errors as retryable", async () => {
    post.mockRejectedValue(
      Object.assign(new Error("socket hang up"), { code: "ECONNRESET" })
    );

    const error = await client.post("rev-users.get", {}).catch((e) => e);

    expect(error.retryable).toBe(true);
    expect(error.status).toBeNull();
    expect(error.message).toBe("rev-users.get network error: ECONNRESET");
  });

  it("does not retry a schema error", async () => {
    post.mockRejectedValue(
      httpError(400, {
        type: "bad_request",
        message: "field 'tnt__colour' not in referenced custom schema",
      })
    );

    const error = await client
      .post("custom-objects.create", {})
      .catch((e) => e);

    expect(post).toHaveBeenCalledTimes(1);
    expect(error.retryable).toBe(false);
    expect(error.isConflict).toBe(false);
    expect(error.schemaError).toBe("field_not_in_schema");
  });

  it.each([
    ["unexpected_id_type", 400, "unexpected_id_type: rev_user"],
    ["invalid_enum_value", 400, "invalid enum value 'Waitlisted' for field tnt__lifecycle_stage"],
    ["tenant_fragment_not_found", 404, "No tenant fragment found for leaf type elp_pathway"],
    ["field_not_in_schema", 500, "field 'tnt__x' not in referenced custom schema"],
  ])("fails fast on %s by error type, whatever the status", async (type, status, message) => {
    post.mockRejectedValue(httpError(status, { message }));

    const error = await client
      .post("custom-objects.update", {})
      .catch((e) => e);

    expect(post).toHaveBeenCalledTimes(1);
    expect(error.retryable).toBe(false);
    expect(error.schemaError).toBe(type);
    // A missing tenant fragment is not a deleted record.
    expect(error.isNotFound).toBe(false);
  });

  it("keeps only the error type and field name, never DevRev's message text", async () => {
    post.mockRejectedValue(
      httpError(400, {
        type: "bad_request",
        message: "invalid enum value 'Amina Yusuf' for field tnt__lifecycle_stage",
      })
    );

    const error = await client
      .post("custom-objects.update", {})
      .catch((e) => e);

    expect(error.message).toBe(
      "custom-objects.update 400: invalid_enum_value (field tnt__lifecycle_stage)"
    );
    expect(logged.join("\n")).not.toContain("Amina");
  });

  it("recognises a plain 404 as a missing record", async () => {
    post.mockRejectedValue(httpError(404, { type: "not_found", message: "x" }));

    const error = await client.post("rev-users.get", {}).catch((e) => e);

    expect(error.isNotFound).toBe(true);
    expect(error.message).toBe("rev-users.get 404: not_found");
  });

  it("does not treat a 400 that mentions unique_key as a conflict", async () => {
    post.mockRejectedValue(
      httpError(400, { message: "unique_key must not be empty" })
    );

    const error = await client
      .post("custom-objects.create", {})
      .catch((e) => e);

    expect(error.isConflict).toBe(false);
  });

  it("recognises a unique_key conflict", async () => {
    post.mockRejectedValue(
      httpError(409, { message: "object with unique key already exists" })
    );

    const error = await client
      .post("custom-objects.create", {})
      .catch((e) => e);

    expect(error.isConflict).toBe(true);
  });

  it("never puts the token in errors or logs", async () => {
    post.mockRejectedValue(httpError(503));

    const error = await client
      .post("custom-objects.create", { title: "t" })
      .catch((e) => e);

    expect(error.message).not.toContain(TOKEN);
    expect(JSON.stringify(error)).not.toContain(TOKEN);
    expect(logged.join("\n")).not.toContain(TOKEN);
  });

  it("logs each call and its result with keys only, no personal data", async () => {
    post.mockResolvedValue({
      status: 201,
      data: { custom_object: { id: "don:co/1" } },
      headers: { "x-request-id": "req-1" },
    });

    await client.post("custom-objects.create", {
      leaf_type: "alp_enrollment",
      unique_key: "ALPE:u1:c1",
      custom_fields: { tnt__aspire_user_id: "u1", tnt__full_name: "Amina" },
    });

    expect(logged).toEqual([
      "POST /custom-objects.create calling leaf_type=alp_enrollment unique_key=ALPE:u1:c1",
      expect.stringMatching(
        /^POST \/custom-objects\.create -> 201 in \d+ms id=don:co\/1 \(request req-1\)$/
      ),
    ]);
    expect(logged.join("\n")).not.toContain("Amina");
  });

  it("logs how many records a list call found", async () => {
    post.mockResolvedValue({
      status: 200,
      data: { rev_users: [{ id: "r1" }] },
      headers: {},
    });

    await client.post("rev-users.list", { external_ref: ["u1"] });

    expect(logged[0]).toBe("POST /rev-users.list calling external_ref=u1");
    expect(logged[1]).toMatch(/-> 200 in \d+ms found=1$/);
  });

  it("logs the final failure as an error", async () => {
    const error = jest.spyOn(Logger.prototype, "error");
    post.mockRejectedValue(httpError(400, { message: "invalid enum" }));

    await client.post("custom-objects.update", { id: "don:co/1" }).catch(() => {
      // expected
    });

    expect(error).toHaveBeenCalledWith(
      expect.stringMatching(
        /^POST \/custom-objects\.update failed in \d+ms: custom-objects\.update 400: invalid_enum_value id=don:co\/1$/
      )
    );
  });

  it("calls nothing in dry-run mode and returns well-shaped fakes", async () => {
    const dryRun = new DevRevClient(
      config({ DEVREV_SYNC_DRY_RUN: "true", DEVREV_TOKEN: "" })
    );

    const created = await dryRun.post("custom-objects.create", { title: "t" });
    const listed = await dryRun.post("rev-users.list", {});
    const got = await dryRun.post("rev-users.get", { id: "x" });

    expect(post).not.toHaveBeenCalled();
    expect(idOf(created)).toMatch(/^don:dry-run:custom-objects:/);
    expect(firstArray(listed)).toEqual([]);
    expect(customFieldsOf(got)).toEqual({});
  });

  it("masks personal data in the dry-run log", async () => {
    const dryRun = new DevRevClient(
      config({ DEVREV_SYNC_DRY_RUN: "true", DEVREV_TOKEN: "" })
    );

    await dryRun.post("rev-users.create", {
      display_name: "u1",
      external_ref: "u1",
      custom_fields: {
        tnt__aspire_user_id: "u1",
        tnt__full_name: "Amina Yusuf",
        tnt__date_of_birth: "2001-02-03",
        tnt__gender: "female",
        tnt__current_country: "Kenya",
        tnt__application_country: "Nigeria",
        tnt__university: "University of Lagos",
        tnt__study_major: "Economics",
        tnt__education_level: "Undergraduate",
        tnt__first_generation: true,
        tnt__limited_income: false,
        tnt__registration_date: "2026-01-02",
      },
    });

    const line = logged.find((l) => l.startsWith("[dry-run]"));
    // display_name is the userId, not a name, so it stays readable.
    expect(line).toContain('"display_name":"u1"');
    expect(line).toContain('"tnt__aspire_user_id":"u1"');
    expect(line).toContain("2026-01-02");
    for (const value of [
      "Amina",
      "2001-02-03",
      "female",
      "Kenya",
      "Nigeria",
      "Lagos",
      "Economics",
      "Undergraduate",
      "true",
      "false",
    ]) {
      expect(line).not.toContain(value);
    }
  });

  describe("response parsing", () => {
    it("finds the id at the top level or inside the wrapper", () => {
      expect(idOf({ id: "a" })).toBe("a");
      expect(idOf({ custom_object: { id: "b" } })).toBe("b");
      expect(idOf({ rev_user: { id: "c", display_name: "x" } })).toBe("c");
      expect(idOf(null)).toBeUndefined();
    });

    it("finds the record and its custom fields in a get response", () => {
      const revUser = { rev_user: { id: "r", custom_fields: { tnt__a: 1 } } };
      expect(recordOf(revUser).id).toBe("r");
      expect(customFieldsOf(revUser)).toEqual({ tnt__a: 1 });
      expect(
        customFieldsOf({ custom_object: { id: "c", custom_fields: { tnt__b: 2 } } })
      ).toEqual({ tnt__b: 2 });
      expect(customFieldsOf({ rev_user: { id: "r" } })).toEqual({});
    });

    it("finds the array in a list response", () => {
      expect(firstArray({ result: [{ id: "a" }], next_cursor: "x" })).toEqual([
        { id: "a" },
      ]);
      expect(firstArray({})).toEqual([]);
    });
  });
});
