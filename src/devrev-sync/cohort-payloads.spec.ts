import {
  CohortSource,
  buildAspireCohort,
  cohortKeyFields,
  cohortStatus,
  cohortTitle,
} from "./cohort-payloads";

const COHORT_ID = "c0000000-0000-4000-8000-000000000002";

function cohort(overrides: Partial<CohortSource> = {}): CohortSource {
  return {
    cohortId: COHORT_ID,
    name: "ALP-2026-C2",
    status: "active",
    parentId: null,
    startDate: new Date("2026-03-16T00:00:00Z"),
    endDate: new Date("2026-05-08T00:00:00Z"),
    createdAt: new Date("2026-01-05T10:00:00Z"),
    updatedAt: new Date("2026-02-01T12:30:00Z"),
    ...overrides,
  };
}

describe("cohort payloads", () => {
  describe("cohortStatus (D2)", () => {
    it.each([
      ["active", "Active"],
      ["archived", "Archived"],
      ["ACTIVE", "Active"],
    ])("%s -> %s", (status, expected) => {
      expect(cohortStatus(status)).toBe(expected);
    });

    it.each(["inactive", "upcoming", "completed"])(
      "leaves out and reports %s",
      (status) => {
        const unknown: string[] = [];
        expect(cohortStatus(status, (v) => unknown.push(v))).toBeUndefined();
        expect(unknown).toEqual([status]);
      }
    );

    it("sends nothing for an empty status", () => {
      const unknown: string[] = [];
      expect(cohortStatus(null, (v) => unknown.push(v))).toBeUndefined();
      expect(unknown).toEqual([]);
    });
  });

  describe("buildAspireCohort", () => {
    it("sends the keys, ALP, the mirrored status and the source dates", () => {
      expect(buildAspireCohort(cohort())).toEqual({
        external_id: COHORT_ID,
        cohort_id: COHORT_ID,
        cohort_name: "ALP-2026-C2",
        program: "ALP",
        status: "Active",
        start_date: "2026-03-16",
        end_date: "2026-05-08",
        source_created_at: "2026-01-05T10:00:00.000Z",
        source_updated_at: "2026-02-01T12:30:00.000Z",
      });
    });

    it("never parses year or cohort_number from the name, nor sends unsourced dates", () => {
      const fields = buildAspireCohort(cohort());
      for (const field of [
        "year",
        "cohort_number",
        "application_start_date",
        "application_end_date",
      ]) {
        expect(fields).not.toHaveProperty(field);
      }
    });

    it("reports an inactive cohort's status and leaves it out", () => {
      const unknown: string[] = [];
      const fields = buildAspireCohort(cohort({ status: "inactive" }), (f, v) =>
        unknown.push(`${f}=${v}`)
      );
      expect(fields.status).toBeUndefined();
      expect(unknown).toEqual(["status=inactive"]);
    });
  });

  it("key fields are external_id and cohort_id only", () => {
    expect(cohortKeyFields(COHORT_ID)).toEqual({
      external_id: COHORT_ID,
      cohort_id: COHORT_ID,
    });
  });

  it("titles the record with the cohort name, or its ID", () => {
    expect(cohortTitle(cohort())).toBe("ALP-2026-C2");
    expect(cohortTitle(cohort({ name: "" }))).toBe(COHORT_ID);
  });
});
