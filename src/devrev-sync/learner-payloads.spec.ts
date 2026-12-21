import {
  EnrollmentSource,
  LearnerSource,
  PathwaySource,
  SHORTLIST_REPLACES,
  buildAlpEnrollment,
  buildElpPathway,
  buildRevUserCreate,
  buildRevUserProfile,
  changedFields,
  enrollmentStatusFields,
  enrollmentTitle,
  normalizeFieldName,
  pathwayStatus,
  pathwayTitle,
  payloadHash,
  profileFieldFor,
  toBool,
  toCustomFields,
  toDate,
  toTimestamp,
} from "./learner-payloads";

const USER_ID = "6f1c2a3b-0000-4000-8000-000000000001";
const PATHWAY_ID = "a0000000-0000-4000-8000-000000000003";
const COHORT_ID = "c0000000-0000-4000-8000-000000000002";
const REFS = { revUserId: "don:revu/1", cohortId: "don:coht/1" };

function learner(overrides: Partial<LearnerSource> = {}): LearnerSource {
  return {
    userId: USER_ID,
    firstName: "Amina",
    middleName: null,
    lastName: "Okafor",
    gender: "female",
    dob: "2001-04-09",
    currentCountry: "Kenya",
    createdAt: new Date("2026-01-02T08:30:00Z"),
    temporaryPassword: false,
    autoTags: null,
    applicationCountry: "Nigeria",
    customFields: {},
    ...overrides,
  };
}

function enrollment(
  overrides: Partial<EnrollmentSource> = {}
): EnrollmentSource {
  return {
    cohortId: COHORT_ID,
    cohortName: "ALP-2026-C2",
    status: "submitted",
    coursesCompleted: false,
    createdAt: new Date("2026-02-10T10:00:00Z"),
    ...overrides,
  };
}

function pathway(overrides: Partial<PathwaySource> = {}): PathwaySource {
  return {
    pathwayId: PATHWAY_ID,
    pathwayKey: "career_launch",
    pathwayName: "Career Launch",
    status: "ACTIVE",
    isActive: true,
    activatedAt: new Date("2026-05-01T09:00:00Z"),
    ...overrides,
  };
}

describe("learner payloads", () => {
  describe("enrollment status (D5)", () => {
    it.each([
      ["applied", "Started", "Application Started", false],
      ["submitted", "Submitted", "Application Submitted", false],
      ["shortlisted", "Shortlisted", "Shortlisted", true],
      ["active", "Shortlisted", "Shortlisted", true],
      ["rejected", "Rejected", "Rejected", false],
      ["dropout", "Dropout", "Dropout", false],
    ])("%s -> %s / %s", (status, application, stage, guarded) => {
      expect(enrollmentStatusFields(status)).toEqual({
        application_status: application,
        lifecycle_stage: stage,
        guardLifecycle: guarded,
      });
    });

    it.each(["inactive", "archived", "started", "", "WAITLISTED"])(
      "leaves out and reports %p",
      (status) => {
        const unknown: string[] = [];
        expect(
          enrollmentStatusFields(status, (_f, v) => unknown.push(v))
        ).toEqual({ guardLifecycle: false });
        expect(unknown).toEqual([status]);
      }
    );

    it("is case-insensitive", () => {
      expect(enrollmentStatusFields(" Shortlisted ").application_status).toBe(
        "Shortlisted"
      );
    });

    it("lets Shortlisted replace only the pre-shortlist stages", () => {
      expect(SHORTLIST_REPLACES).toEqual([
        "Application Started",
        "Application Submitted",
        "Applied",
      ]);
    });
  });

  describe("pathway status", () => {
    it.each([
      ["ACTIVE", "Active"],
      ["COMPLETED", "Completed"],
      ["INACTIVE", "Inactive"],
      ["WITHDRAWN", "Inactive"],
      ["active", "Active"],
      ["PAUSED", undefined],
    ])("%s -> %s", (status, expected) => {
      expect(pathwayStatus(status)).toBe(expected);
    });
  });

  describe("value helpers", () => {
    it("formats dates as YYYY-MM-DD and drops invalid ones", () => {
      expect(toDate(new Date("2026-01-02T23:30:00Z"))).toBe("2026-01-02");
      expect(toDate("2001-04-09")).toBe("2001-04-09");
      expect(toDate("not a date")).toBeUndefined();
      expect(toDate(null)).toBeUndefined();
    });

    it("formats timestamps as ISO 8601", () => {
      expect(toTimestamp(new Date("2026-01-02T08:30:00Z"))).toBe(
        "2026-01-02T08:30:00.000Z"
      );
      expect(toTimestamp(null)).toBeUndefined();
    });

    it("reads yes/no answers as booleans", () => {
      expect(toBool("Yes")).toBe(true);
      expect(toBool("no")).toBe(false);
      expect(toBool("maybe")).toBeUndefined();
    });

    it("prefixes custom fields and drops empty values", () => {
      expect(
        toCustomFields({ a: "x", b: "", c: null, d: undefined, e: false })
      ).toEqual({ tnt__a: "x", tnt__e: false });
    });

    it("hashes payloads independently of key order", () => {
      expect(payloadHash({ a: 1, b: { c: 2, d: 3 } })).toBe(
        payloadHash({ b: { d: 3, c: 2 }, a: 1 })
      );
    });

    it("keeps only the fields whose value changed", () => {
      expect(
        changedFields(
          {
            tnt__a: "same",
            tnt__b: "new",
            tnt__c: "2026-01-02",
            tnt__d: true,
            tnt__e: "added",
          },
          {
            tnt__a: "same",
            tnt__b: "old",
            tnt__c: "2026-01-02T00:00:00Z",
            tnt__d: true,
            tnt__other: "theirs",
          }
        )
      ).toEqual({ tnt__b: "new", tnt__e: "added" });
      expect(changedFields({ tnt__a: 1 }, null)).toEqual({ tnt__a: 1 });
    });
  });

  describe("buildRevUserProfile", () => {
    it("maps the user columns this service owns", () => {
      expect(buildRevUserProfile(learner())).toEqual({
        aspire_user_id: USER_ID,
        full_name: "Amina Okafor",
        gender: "female",
        application_country: "Nigeria",
        current_country: "Kenya",
        registration_date: "2026-01-02",
        is_activated: true,
      });
    });

    it("sends auto_tags trimmed, de-duplicated and sorted, and leaves out an empty list", () => {
      expect(
        buildRevUserProfile(
          learner({
            autoTags: ["completed_alumni", " all_alumni ", "completed_alumni", ""],
          })
        ).auto_tags
      ).toEqual(["all_alumni", "completed_alumni"]);
      for (const autoTags of [null, [], [" "]]) {
        expect(
          toCustomFields(buildRevUserProfile(learner({ autoTags })))
        ).not.toHaveProperty("tnt__auto_tags");
      }
    });

    it("never sends email, date_of_birth, rev_user_id, activation_date or the summary fields", () => {
      const fields = buildRevUserProfile(learner());
      for (const field of [
        "email",
        "date_of_birth",
        "rev_user_id",
        "activation_date",
        "latest_alp_cohort",
        "latest_alp_status",
        "is_alumni",
        "elp_activated",
      ]) {
        expect(fields).not.toHaveProperty(field);
      }
    });

    it("treats a still-temporary password as not activated, and an unknown one as unknown", () => {
      expect(
        buildRevUserProfile(learner({ temporaryPassword: true })).is_activated
      ).toBe(false);
      expect(
        buildRevUserProfile(learner({ temporaryPassword: null })).is_activated
      ).toBeUndefined();
    });

    it("maps only known custom fields and parses the boolean ones", () => {
      const fields = buildRevUserProfile(
        learner({
          customFields: {
            university: " University of Lagos ",
            first_generation: "Yes",
            limited_income: "no",
            colour: "blue",
          },
        })
      );
      expect(fields).toMatchObject({
        university: "University of Lagos",
        first_generation: true,
        limited_income: false,
      });
      expect(fields).not.toHaveProperty("colour");
    });

    it("leaves out and reports a yes/no answer it can't read", () => {
      const unknown: string[] = [];
      const fields = buildRevUserProfile(
        learner({ customFields: { first_generation: "Prefer not to say" } }),
        (field) => unknown.push(field)
      );
      expect(toCustomFields(fields)).not.toHaveProperty("tnt__first_generation");
      expect(unknown).toEqual(["first_generation"]);
    });
  });

  describe("buildRevUserCreate", () => {
    it("uses the userId as display name, with no email or rev_org", () => {
      expect(buildRevUserCreate(USER_ID, { tnt__aspire_user_id: USER_ID })).toEqual({
        display_name: USER_ID,
        external_ref: USER_ID,
        custom_schema_spec: { tenant_fragment: true },
        custom_fields: { tnt__aspire_user_id: USER_ID },
      });
    });
  });

  describe("custom field names", () => {
    const map = {
      first_generation: ["iamfirstgeneration", "iamthefirstgeneration"],
      university: ["nameofyour"],
    };

    it("normalizes case and punctuation", () => {
      expect(normalizeFieldName("I am First-Generation…")).toBe(
        "iamfirstgeneration"
      );
    });

    it("matches every cohort's copy of a field by name prefix", () => {
      expect(
        profileFieldFor("iAmTheFirstGenerationToGoToUniversity", map)
      ).toBe("first_generation");
      expect(profileFieldFor("nameOfYourCurrentUniversity", map)).toBe(
        "university"
      );
    });

    it("ignores fields that match nothing", () => {
      expect(profileFieldFor("favouriteColour", map)).toBeUndefined();
    });
  });

  describe("buildAlpEnrollment", () => {
    it("sends the parent references and only the fields this service owns", () => {
      expect(buildAlpEnrollment(learner(), enrollment(), REFS)).toEqual({
        rev_user: "don:revu/1",
        aspire_cohort: "don:coht/1",
        external_id: `${USER_ID}:${COHORT_ID}`,
        aspire_user_id: USER_ID,
        application_date: "2026-02-10",
        application_status: "Submitted",
        lifecycle_stage: "Application Submitted",
        cohort_courses_completed: false,
      });
    });

    it("sends cohort_courses_completed from CohortMembers.cohortCoursesCompleted", () => {
      expect(
        buildAlpEnrollment(learner(), enrollment({ coursesCompleted: true }), REFS)
          .cohort_courses_completed
      ).toBe(true);
      expect(
        buildAlpEnrollment(learner(), enrollment({ coursesCompleted: null }), REFS)
          .cohort_courses_completed
      ).toBe(false);
    });

    it("keys on the cohort ID, not its name", () => {
      const fields = buildAlpEnrollment(
        learner(),
        enrollment({ cohortName: "Renamed cohort" }),
        REFS
      );
      expect(fields.external_id).toBe(`${USER_ID}:${COHORT_ID}`);
    });

    it("never sends removed, LMS-owned or unsourced fields", () => {
      const fields = buildAlpEnrollment(
        learner(),
        enrollment({ status: "dropout" }),
        REFS
      );
      for (const field of [
        "learner_profile",
        "cohort",
        "is_enrolled",
        "withdrawal_date",
        "is_latest_attempt",
        "orientation_progress",
        "alp_progress",
        "completion_date",
        "final_assessment_score",
        "quiz_avg_score",
        "assignments_submitted",
      ]) {
        expect(fields).not.toHaveProperty(field);
      }
    });

    it("reports an unmapped status and sends neither status field", () => {
      const unknown: string[] = [];
      const fields = toCustomFields(
        buildAlpEnrollment(
          learner(),
          enrollment({ status: "archived" }),
          REFS,
          (_f, value) => unknown.push(value)
        )
      );
      expect(fields).not.toHaveProperty("tnt__application_status");
      expect(fields).not.toHaveProperty("tnt__lifecycle_stage");
      expect(unknown).toEqual(["archived"]);
    });

    it("titles the record with the userId, not the learner's name", () => {
      expect(enrollmentTitle(USER_ID, enrollment())).toBe(
        `${USER_ID} · ALP-2026-C2`
      );
    });
  });

  describe("buildElpPathway", () => {
    it("sends rev_user and only the fields this service owns", () => {
      expect(
        buildElpPathway(learner(), pathway(), { revUserId: "don:revu/1" })
      ).toEqual({
        rev_user: "don:revu/1",
        external_id: `${USER_ID}:${PATHWAY_ID}`,
        aspire_user_id: USER_ID,
        pathway_id: PATHWAY_ID,
        pathway_code: "career_launch",
        pathway_name: "Career Launch",
        activated_at: "2026-05-01",
        status: "Active",
        is_current: true,
      });
    });

    it("never sends learner_profile or the LMS fields", () => {
      const fields = buildElpPathway(learner(), pathway(), {
        revUserId: "don:revu/1",
      });
      for (const field of ["learner_profile", "progress", "last_activity_at"]) {
        expect(fields).not.toHaveProperty(field);
      }
    });

    it("is current only while ACTIVE and is_active", () => {
      const refs = { revUserId: "r" };
      expect(
        buildElpPathway(learner(), pathway({ isActive: false }), refs).is_current
      ).toBe(false);
      expect(
        buildElpPathway(
          learner(),
          pathway({ status: "WITHDRAWN", isActive: true }),
          refs
        )
      ).toMatchObject({ status: "Inactive", is_current: false });
    });

    it("leaves out and reports a status DevRev doesn't have", () => {
      const unknown: string[] = [];
      const fields = buildElpPathway(
        learner(),
        pathway({ status: "PAUSED" }),
        { revUserId: "r" },
        (_field, value) => unknown.push(value)
      );
      expect(fields.status).toBeUndefined();
      expect(unknown).toEqual(["PAUSED"]);
    });

    it("titles the record with the userId", () => {
      expect(pathwayTitle(USER_ID, pathway())).toBe(`${USER_ID} · Career Launch`);
    });

    it("trims the pathway name", () => {
      const named = pathway({ pathwayName: " QA-Testing " });
      expect(
        buildElpPathway(learner(), named, { revUserId: "r" }).pathway_name
      ).toBe("QA-Testing");
      expect(pathwayTitle(USER_ID, named)).toBe(`${USER_ID} · QA-Testing`);
    });
  });
});
