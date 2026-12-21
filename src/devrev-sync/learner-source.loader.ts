import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { STUDENT_ROLE_CODE } from "../common/utils/roles.constants";
import { CohortSource } from "./cohort-payloads";
import { DevRevSyncConfig } from "./devrev-sync.config";
import {
  EnrollmentSource,
  LearnerSource,
  PathwaySource,
  profileFieldFor,
} from "./learner-payloads";

export interface LearnerSnapshot {
  learner: LearnerSource;
  isStudent: boolean;
  /** ALP memberships (top-level cohorts) allowed by config, newest first. */
  enrollments: EnrollmentSource[];
  /** One per pathway the learner has activated: its newest user_pathways row. */
  pathways: PathwaySource[];
}

/** Who a backfill queues: a cohort's members, a list of users, or both. */
export interface BackfillFilter {
  cohortId?: string;
  /** CohortMembers.status values; only with cohortId. */
  statuses?: string[];
  /** Users.auto_tags: a user with any of these tags matches. */
  autoTags?: string[];
  userIds?: string[];
}

/**
 * Reads everything one learner's DevRev records are built from, in a few
 * plain SQL queries (same style as PostgresUserService.getRoleCodes).
 */
@Injectable()
export class LearnerSourceLoader {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly config: DevRevSyncConfig
  ) {}

  /** null when the user no longer exists. */
  async load(userId: string): Promise<LearnerSnapshot | null> {
    const [user] = await this.dataSource.query(
      // dob is a DATE: read as text so pg doesn't turn it into a local-midnight Date
      `SELECT "userId", "firstName", "middleName", "lastName", "gender",
              "dob"::text AS "dob", "currentCountry", "createdAt", "temporaryPassword",
              "auto_tags" AS "autoTags"
         FROM public."Users"
        WHERE "userId" = $1`,
      [userId]
    );
    if (!user) return null;

    const [roles, memberships, pathways] = await Promise.all([
      this.dataSource.query(
        `SELECT DISTINCT LOWER(TRIM(R.code)) AS "roleCode"
           FROM public."UserTenantMapping" UTM
           JOIN public."UserRolesMapping" URM
             ON URM."userId" = UTM."userId" AND URM."tenantId" = UTM."tenantId"
           JOIN public."Roles" R ON R."roleId" = URM."roleId"
          WHERE UTM."userId" = $1`,
        [userId]
      ),
      this.dataSource.query(
        `SELECT CM."cohortMembershipId", CM."cohortId", CM."status", CM."createdAt",
                CM."cohortCoursesCompleted" AS "coursesCompleted",
                CM."updatedAt", CM.user_cohort_country_id AS "countryId",
                C."name" AS "cohortName", C."parentId" AS "parentId"
           FROM public."CohortMembers" CM
           JOIN public."Cohort" C ON C."cohortId" = CM."cohortId"
          WHERE CM."userId" = $1
          ORDER BY CM."createdAt" DESC`,
        [userId]
      ),
      // user_pathways keeps history: a re-activation can leave several rows
      // per pathway, so take the current one, else the most recent.
      this.dataSource.query(
        `SELECT DISTINCT ON (UP.pathway_id)
                P.id AS "pathwayId", P."key" AS "pathwayKey", P."name" AS "pathwayName",
                UP.status, UP.is_active AS "isActive", UP.activated_at AS "activatedAt"
           FROM public.user_pathways UP
           JOIN public.pathways P ON P.id = UP.pathway_id
          WHERE UP.user_id = $1
          ORDER BY UP.pathway_id, (UP.status = 'ACTIVE') DESC, UP.activated_at DESC`,
        [userId]
      ),
    ]);

    // Every top-level cohort is an ALP cohort (D3): ELP is pathways, not
    // cohorts. Child cohorts (batches) are not enrollments.
    const alpMemberships = (memberships as any[]).filter(
      (m) =>
        m.cohortName && !m.parentId && this.config.isCohortAllowed(m.cohortId)
    );

    // Profile data describes the learner, not one cohort, so it comes from
    // every membership even while the allowlist limits the enrollments.
    const all = memberships as any[];
    const latestCountryId = all.find((m) => m.countryId)?.countryId;
    const [applicationCountry, customFields] = await Promise.all([
      latestCountryId ? this.countryName(latestCountryId) : null,
      this.customFields(
        userId,
        all.map((m) => m.cohortMembershipId)
      ),
    ]);

    return {
      isStudent: (roles as any[]).some((r) => r.roleCode === STUDENT_ROLE_CODE),
      learner: {
        userId: user.userId,
        firstName: user.firstName,
        middleName: user.middleName,
        lastName: user.lastName,
        gender: user.gender,
        dob: user.dob,
        currentCountry: user.currentCountry,
        createdAt: user.createdAt,
        temporaryPassword: user.temporaryPassword,
        autoTags: user.autoTags ?? null,
        applicationCountry,
        customFields,
      },
      enrollments: alpMemberships.map((m) => ({
        cohortId: m.cohortId,
        cohortName: m.cohortName,
        status: m.status,
        coursesCompleted: m.coursesCompleted ?? null,
        createdAt: m.createdAt,
      })),
      pathways: (pathways as any[]).map((p) => ({
        pathwayId: p.pathwayId,
        pathwayKey: p.pathwayKey,
        pathwayName: p.pathwayName,
        status: p.status,
        isActive: p.isActive,
        activatedAt: p.activatedAt,
      })),
    };
  }

  /** null when the cohort no longer exists. */
  async loadCohort(cohortId: string): Promise<CohortSource | null> {
    const [row] = await this.dataSource.query(
      `SELECT "cohortId", "name", "status", "parentId",
              "cohort_startDate" AS "startDate", "cohort_endDate" AS "endDate",
              "createdAt", "updatedAt"
         FROM public."Cohort"
        WHERE "cohortId" = $1`,
      [cohortId]
    );
    return row
      ? {
          cohortId: row.cohortId,
          name: row.name,
          status: row.status,
          parentId: row.parentId || null,
          startDate: row.startDate,
          endDate: row.endDate,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        }
      : null;
  }

  /** Learners with a membership in this cohort, for re-sync. */
  async userIdsInCohort(cohortId: string): Promise<string[]> {
    const rows = await this.dataSource.query(
      `SELECT DISTINCT "userId" FROM public."CohortMembers" WHERE "cohortId" = $1`,
      [cohortId]
    );
    return (rows as any[]).map((r) => r.userId);
  }

  /**
   * Learners for a backfill. With cohortId: members of that cohort, narrowed
   * by member status, by Users.auto_tags (any of the tags) and by userIds.
   * Without it: those of userIds that exist, narrowed by auto_tags.
   */
  async userIdsForBackfill(filter: BackfillFilter): Promise<string[]> {
    // Never every user (or everyone with a tag): a cohort or a list is required.
    if (!filter.cohortId && !filter.userIds?.length) return [];

    const params: unknown[] = [];
    const param = (value: unknown) => `$${params.push(value)}`;
    const conditions: string[] = [];
    let from: string;

    if (filter.cohortId) {
      from = `public."CohortMembers" CM
        JOIN public."Users" U ON U."userId" = CM."userId"`;
      conditions.push(`CM."cohortId" = ${param(filter.cohortId)}`);
      if (filter.statuses?.length) {
        conditions.push(
          `CM."status"::text = ANY(${param(filter.statuses)}::text[])`
        );
      }
    } else {
      from = `public."Users" U`;
    }
    if (filter.userIds?.length) {
      conditions.push(`U."userId" = ANY(${param(filter.userIds)}::uuid[])`);
    }
    if (filter.autoTags?.length) {
      conditions.push(`U."auto_tags" && ${param(filter.autoTags)}::text[]`);
    }

    const rows = await this.dataSource.query(
      `SELECT DISTINCT U."userId" FROM ${from} WHERE ${conditions.join(
        " AND "
      )}`,
      params
    );
    return (rows as any[]).map((r) => r.userId);
  }

  private async countryName(countryId: string): Promise<string | null> {
    const [row] = await this.dataSource.query(
      `SELECT "name" FROM public."countries" WHERE "id" = $1`,
      [countryId]
    );
    return row?.name ?? null;
  }

  /**
   * Values for the fields in DEVREV_PROFILE_FIELD_MAP, matched by Fields.name
   * prefix. Application answers are stored against the user or the
   * membership, so both are read; the most recently updated value wins.
   */
  private async customFields(
    userId: string,
    membershipIds: string[]
  ): Promise<Record<string, string | null>> {
    const map = this.config.profileFieldMap;
    const patterns = Object.values(map)
      .flat()
      .map((prefix) => `${prefix}%`);
    if (patterns.length === 0) return {};

    const rows = await this.dataSource.query(
      `SELECT F."name", FV."value"
         FROM public."FieldValues" FV
         JOIN public."Fields" F ON F."fieldId" = FV."fieldId"
        WHERE FV."itemId" = ANY($1::uuid[])
          AND regexp_replace(lower(F."name"), '[^a-z0-9]', '', 'g') LIKE ANY($2::text[])
        ORDER BY FV."updatedAt" ASC NULLS FIRST`,
      [[userId, ...membershipIds], patterns]
    );
    const values: Record<string, string | null> = {};
    for (const row of rows as any[]) {
      const target = profileFieldFor(row.name, map);
      // An empty answer on a newer form doesn't hide an older real one.
      if (target && (row.value ?? "").trim()) values[target] = row.value;
    }
    return values;
  }
}
