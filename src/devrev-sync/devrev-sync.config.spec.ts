import { DevRevSyncConfig } from "./devrev-sync.config";

function config(env: Record<string, string> = {}): DevRevSyncConfig {
  return new DevRevSyncConfig({ get: (key: string) => env[key] } as any);
}

describe("DevRevSyncConfig", () => {
  describe("token", () => {
    it("reads DEVREV_API_TOKEN", () => {
      expect(config({ DEVREV_API_TOKEN: "a" }).token).toBe("a");
    });

    it("falls back to DEVREV_TOKEN", () => {
      expect(config({ DEVREV_TOKEN: "b" }).token).toBe("b");
    });

    it("prefers DEVREV_API_TOKEN when both are set", () => {
      expect(
        config({ DEVREV_API_TOKEN: "a", DEVREV_TOKEN: "b" }).token
      ).toBe("a");
    });
  });

  describe("switches", () => {
    it("is off by default", () => {
      expect(config().enabled).toBe(false);
      expect(config({ DEVREV_API_TOKEN: "a" }).canRun).toBe(false);
    });

    it("runs in dry-run without a token", () => {
      expect(
        config({ DEVREV_SYNC_ENABLED: "true", DEVREV_SYNC_DRY_RUN: "true" })
          .canRun
      ).toBe(true);
    });

    it("syncs every record type and creates missing parents by default", () => {
      const c = config();
      expect(c).toMatchObject({
        syncRevUsers: true,
        syncAspireCohort: true,
        syncAlpEnrollment: true,
        syncElpPathway: true,
        createParents: true,
      });
    });

    it("reads each switch", () => {
      const c = config({
        DEVREV_SYNC_ASPIRE_COHORT: "false",
        DEVREV_SYNC_CREATE_PARENTS: "false",
      });
      expect(c.syncAspireCohort).toBe(false);
      expect(c.createParents).toBe(false);
    });

    it("has no Rev org, link type or learner_profile settings any more", () => {
      const c = config({
        DEVREV_REV_ORG_ID: "don:identity:org/1",
        DEVREV_LINK_TYPE_PROFILE_ID: "x",
        DEVREV_LINK_TYPE_RECORD_ID: "y",
      }) as any;
      for (const key of [
        "revOrgId",
        "canSyncRevUsers",
        "profileLinkTypeId",
        "recordLinkTypeId",
        "syncLearnerProfile",
      ]) {
        expect(c[key]).toBeUndefined();
      }
    });

    it("defaults to the public API base URL", () => {
      expect(config().baseUrl).toBe("https://api.devrev.ai");
    });

    it("needs a token when live", () => {
      expect(config({ DEVREV_SYNC_ENABLED: "true" }).canRun).toBe(false);
      expect(
        config({ DEVREV_SYNC_ENABLED: "true", DEVREV_TOKEN: "t" }).canRun
      ).toBe(true);
    });
  });

  describe("DEVREV_PROFILE_FIELD_MAP", () => {
    it("normalizes field names and accepts a single name or a list", () => {
      const c = config({
        DEVREV_PROFILE_FIELD_MAP: JSON.stringify({
          first_generation: ["iAmFirst-GenerationToGoToUniversity."],
          study_major: "fieldOfStudy",
        }),
      });
      expect(c.profileFieldMap).toEqual({
        first_generation: ["iamfirstgenerationtogotouniversity"],
        study_major: ["fieldofstudy"],
      });
      expect(c.warnings).toEqual([]);
    });

    it("drops targets this service doesn't fill", () => {
      const c = config({
        DEVREV_PROFILE_FIELD_MAP: JSON.stringify({
          is_alumni: ["x"],
          university: [],
        }),
      });
      expect(c.profileFieldMap).toEqual({});
      expect(c.warnings).toHaveLength(2);
    });

    it("warns when the value is not a JSON object", () => {
      const c = config({ DEVREV_PROFILE_FIELD_MAP: "[1,2]" });
      expect(c.profileFieldMap).toEqual({});
      expect(c.warnings).toEqual([expect.stringContaining("not a JSON object")]);
    });
  });
});
