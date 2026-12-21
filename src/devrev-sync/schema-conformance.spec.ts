import { readFileSync } from "fs";
import { join } from "path";
import { buildAspireCohort, cohortKeyFields, cohortStatus } from "./cohort-payloads";
import {
  FieldMap,
  buildAlpEnrollment,
  buildElpPathway,
  buildRevUserProfile,
  enrollmentStatusFields,
  pathwayStatus,
} from "./learner-payloads";

/**
 * Every field each builder can send, checked against the final DevRev schemas
 * in docs/devrev/schemas: the name exists and isn't in deleted_fields, the
 * value has the schema's type, and dropdown values are in allowed_values.
 * A failure here is a field_not_in_schema or invalid-enum error in DevRev.
 */

const SCHEMA_DIR = join(__dirname, "../../docs/devrev/schemas");

interface SchemaField {
  name: string;
  field_type: string;
  base_type?: string;
  allowed_values?: string[];
}
interface Schema {
  leaf_type: string;
  fields: SchemaField[];
  deleted_fields?: string[];
}

const schema = (name: string): Schema =>
  JSON.parse(readFileSync(join(SCHEMA_DIR, `${name}.schema.json`), "utf8"));

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/** Problems with one payload against one schema; empty when it conforms. */
function violations(payload: FieldMap, target: Schema): string[] {
  const fields = new Map(target.fields.map((f) => [f.name, f]));
  const problems: string[] = [];
  for (const [name, value] of Object.entries(payload)) {
    if (value === undefined || value === null || value === "") continue;
    if (target.deleted_fields?.includes(name)) {
      problems.push(`${name} is a deleted field`);
      continue;
    }
    const field = fields.get(name);
    if (!field) {
      problems.push(`${name} is not in the ${target.leaf_type} schema`);
      continue;
    }
    const problem = typeProblem(field, value);
    if (problem) problems.push(`${name}: ${problem}`);
  }
  return problems;
}

function typeProblem(field: SchemaField, value: unknown): string | null {
  const type = field.field_type === "array" ? field.base_type : field.field_type;
  const values = field.field_type === "array" ? value : [value];
  if (!Array.isArray(values)) return `expected an array, got ${typeof value}`;
  for (const v of values) {
    switch (type) {
      case "tokens":
      case "text":
        if (typeof v !== "string") return `expected a string, got ${typeof v}`;
        break;
      case "bool":
        if (typeof v !== "boolean") return `expected a boolean, got ${typeof v}`;
        break;
      case "int":
        if (!Number.isInteger(v)) return `expected an int, got ${v}`;
        break;
      case "double":
        if (typeof v !== "number") return `expected a number, got ${typeof v}`;
        break;
      case "date":
        if (typeof v !== "string" || !DATE.test(v)) return `expected YYYY-MM-DD, got ${v}`;
        break;
      case "timestamp":
        if (typeof v !== "string" || !TIMESTAMP.test(v)) return `expected an ISO timestamp, got ${v}`;
        break;
      case "id":
        if (typeof v !== "string" || !v.startsWith("don:")) return `expected a DevRev ID, got ${v}`;
        break;
      case "enum":
        if (!field.allowed_values?.includes(v as string))
          return `"${v}" is not one of ${JSON.stringify(field.allowed_values)}`;
        break;
      default:
        return `unhandled field type ${type}`;
    }
  }
  return null;
}

const USER_ID = "6f1c2a3b-0000-4000-8000-000000000001";
const COHORT_ID = "c0000000-0000-4000-8000-000000000002";
const PATHWAY_ID = "a0000000-0000-4000-8000-000000000003";
const REV_USER = "don:identity:dvrv-in-1:devo/x:revu/1";
const COHORT = "don:core:dvrv-in-1:devo/x:custom_object/aspire_cohort/1";

/** Learner with every source filled, so every field the builder can send is present. */
const learner = {
  userId: USER_ID,
  firstName: "Amina",
  middleName: "N",
  lastName: "Okafor",
  gender: "female",
  dob: "2001-04-09",
  currentCountry: "Kenya",
  createdAt: new Date("2026-01-02T08:30:00Z"),
  temporaryPassword: false,
  autoTags: ["completed_alumni", "all_alumni"],
  applicationCountry: "Nigeria",
  customFields: {
    university: "University of Lagos",
    study_major: "Economics",
    education_level: "Undergraduate",
    first_generation: "yes",
    limited_income: "no",
  },
};

/** Every status this service can see, from the DB enums and QA data. */
const MEMBER_STATUSES = [
  "applied",
  "submitted",
  "shortlisted",
  "active",
  "rejected",
  "dropout",
  "inactive",
  "archived",
];
const PATHWAY_STATUSES = ["ACTIVE", "COMPLETED", "INACTIVE", "WITHDRAWN"];
const COHORT_STATUSES = ["active", "inactive", "archived"];

describe("DevRev schema conformance", () => {
  const revu = schema("revu");
  const cohort = schema("aspire_cohort");
  const enrollment = schema("alp_enrollment");
  const pathway = schema("elp_pathway");

  it("revu: the Rev User profile fields", () => {
    const payload = buildRevUserProfile(learner);
    expect(Object.keys(payload)).toHaveLength(13);
    expect(violations(payload, revu)).toEqual([]);
  });

  it("aspire_cohort: full record and key-fields-only parent", () => {
    for (const status of COHORT_STATUSES) {
      const payload = buildAspireCohort({
        cohortId: COHORT_ID,
        name: "ALP-2026-C2",
        status,
        parentId: null,
        startDate: new Date("2026-03-16T00:00:00Z"),
        endDate: new Date("2026-05-08T00:00:00Z"),
        createdAt: new Date("2026-01-05T10:00:00Z"),
        updatedAt: new Date("2026-02-01T12:30:00Z"),
      });
      expect(violations(payload, cohort)).toEqual([]);
    }
    expect(violations(cohortKeyFields(COHORT_ID), cohort)).toEqual([]);
  });

  it("alp_enrollment: every member status", () => {
    for (const status of MEMBER_STATUSES) {
      const payload = buildAlpEnrollment(
        learner,
        {
          cohortId: COHORT_ID,
          cohortName: "ALP-2026-C2",
          status,
          coursesCompleted: true,
          createdAt: new Date("2026-02-10T10:00:00Z"),
        },
        { revUserId: REV_USER, cohortId: COHORT }
      );
      expect({ status, problems: violations(payload, enrollment) }).toEqual({
        status,
        problems: [],
      });
    }
  });

  it("elp_pathway: every pathway status", () => {
    for (const status of PATHWAY_STATUSES) {
      const payload = buildElpPathway(
        learner,
        {
          pathwayId: PATHWAY_ID,
          pathwayKey: "career_launch",
          pathwayName: "Career Launch",
          status,
          isActive: true,
          activatedAt: new Date("2026-05-01T09:00:00Z"),
        },
        { revUserId: REV_USER }
      );
      expect({ status, problems: violations(payload, pathway) }).toEqual({
        status,
        problems: [],
      });
    }
  });

  describe("dropdown mappings only produce allowed values", () => {
    const allowed = (target: Schema, name: string) =>
      target.fields.find((f) => f.name === name)?.allowed_values ?? [];

    it("enrollment application_status and lifecycle_stage", () => {
      for (const status of MEMBER_STATUSES) {
        const mapped = enrollmentStatusFields(status);
        if (mapped.application_status)
          expect(allowed(enrollment, "application_status")).toContain(
            mapped.application_status
          );
        if (mapped.lifecycle_stage)
          expect(allowed(enrollment, "lifecycle_stage")).toContain(
            mapped.lifecycle_stage
          );
      }
    });

    it("pathway status", () => {
      for (const status of PATHWAY_STATUSES) {
        expect(allowed(pathway, "status")).toContain(pathwayStatus(status));
      }
    });

    it("cohort status and program", () => {
      for (const status of COHORT_STATUSES) {
        const mapped = cohortStatus(status);
        if (mapped) expect(allowed(cohort, "status")).toContain(mapped);
      }
      expect(allowed(cohort, "program")).toContain("ALP");
    });
  });

  it("parent references point at the right record types", () => {
    const idType = (target: Schema, name: string) =>
      (target.fields.find((f) => f.name === name) as any)?.id_type;
    expect(idType(enrollment, "rev_user")).toEqual(["revu"]);
    expect(idType(enrollment, "aspire_cohort")).toEqual([
      "custom_object.aspire_cohort",
    ]);
    expect(idType(pathway, "rev_user")).toEqual(["revu"]);
  });

  it("the checker itself catches unknown, deleted, mistyped and out-of-list fields", () => {
    expect(
      violations(
        {
          learner_profile: "don:x",
          cohort: "ALP-2026-C2",
          application_date: "10/02/2026",
          lifecycle_stage: "Waitlisted",
          is_enrolled: "yes",
        },
        enrollment
      )
    ).toEqual([
      "learner_profile is a deleted field",
      "cohort is not in the alp_enrollment schema",
      "application_date: expected YYYY-MM-DD, got 10/02/2026",
      expect.stringContaining('"Waitlisted" is not one of'),
      "is_enrolled: expected a boolean, got string",
    ]);
  });
});
