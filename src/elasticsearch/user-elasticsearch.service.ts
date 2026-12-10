import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ElasticsearchService } from './elasticsearch.service';
import {
  IUser,
  IApplication,
  ICourse,
  ApplicationCountry,
} from './interfaces/user.interface';
import { v4 as uuidv4 } from 'uuid';
import { isElasticsearchEnabled } from '../common/utils/elasticsearch.util';
import { STUDENT_ROLE_CODE } from '../common/utils/roles.constants';
@Injectable()
export class UserElasticsearchService implements OnModuleInit {
  private readonly indexName = 'users';
  /**
   * How long a cursor-mode PIT survives between page requests. Generous
   * enough for a slow export page (country filtering + XLSX streaming) and
   * cheap for Elasticsearch, which frees it on the last page anyway.
   */
  private static readonly SEARCH_PIT_KEEP_ALIVE = '5m';
  private readonly logger = new Logger(UserElasticsearchService.name);

  /**
   * Merge profile fields on the cluster from params.profilePatch so concurrent
   * writers only apply their deltas (no read-modify-write in the app).
   */
  private static readonly PROFILE_PATCH_SCRIPT = `
    if (ctx._source.profile == null) {
      ctx._source.profile = [:];
    }
    for (def entry : params.profilePatch.entrySet()) {
      ctx._source.profile[entry.getKey()] = entry.getValue();
    }
    if (params.updatedAt != null) {
      ctx._source.updatedAt = params.updatedAt;
    }
  `;

  /**
   * applications[].applicationCountry / applicationCountryId: the country
   * snapshot on CohortMembers.user_cohort_country_id, by name and by
   * countries.id. Shared by the index mapping and the put-mapping for
   * indexes created before these fields existed.
   */
  private static readonly APPLICATION_COUNTRY_MAPPING = {
    applicationCountry: {
      type: 'keyword',
      normalizer: 'country_keyword_normalizer',
    },
    applicationCountryId: { type: 'keyword' },
  };

  /**
   * Sets applicationCountry / applicationCountryId on the applications whose
   * cohortId is a key of params.countries. Never adds an application: one
   * not yet in the document gets the fields when it is built from the DB.
   */
  private static readonly APPLICATION_COUNTRY_SCRIPT = `
    if (ctx._source.applications != null) {
      for (def app : ctx._source.applications) {
        if (app != null && app.cohortId != null && params.countries.containsKey(app.cohortId)) {
          def country = params.countries[app.cohortId];
          app.applicationCountry = country.applicationCountry;
          app.applicationCountryId = country.applicationCountryId;
        }
      }
    }
    ctx._source.updatedAt = params.updatedAt;
  `;

  constructor(
    private readonly elasticsearchService: ElasticsearchService,
    @InjectDataSource() private readonly dataSource: DataSource
  ) {}

  /**
   * Application country (id + name) of each of the user's cohort memberships,
   * keyed by cohortId, read from CohortMembers.user_cohort_country_id. A
   * membership without a snapshot maps to nulls; a cohort the user is not a
   * member of is absent from the map.
   */
  async getApplicationCountries(
    userId: string,
    cohortIds?: string[]
  ): Promise<Map<string, ApplicationCountry>> {
    const map = new Map<string, ApplicationCountry>();
    if (!userId || (cohortIds && cohortIds.length === 0)) {
      return map;
    }
    const params: any[] = [userId];
    let cohortFilter = '';
    if (cohortIds) {
      params.push(cohortIds);
      cohortFilter = `AND cm."cohortId" = ANY($2::uuid[])`;
    }
    const rows = await this.dataSource.query(
      `SELECT cm."cohortId" AS "cohortId",
              c.id AS "applicationCountryId",
              c.name AS "applicationCountry"
         FROM "CohortMembers" cm
         LEFT JOIN countries c ON c.id = cm.user_cohort_country_id
        WHERE cm."userId" = $1 ${cohortFilter}`,
      params
    );
    for (const row of rows ?? []) {
      map.set(row.cohortId, {
        applicationCountryId: row.applicationCountryId ?? null,
        applicationCountry: row.applicationCountry ?? null,
      });
    }
    return map;
  }

  /**
   * Writes applicationCountry / applicationCountryId onto the user's existing
   * ES applications for the given cohorts. A missing document is not an
   * error: it gets the fields from the DB when it is built.
   */
  async updateApplicationCountries(
    userId: string,
    countries: Map<string, ApplicationCountry>
  ): Promise<void> {
    if (!countries || countries.size === 0) {
      return;
    }
    if (await this.skipNonStudent(userId, 'updateApplicationCountries')) {
      return;
    }
    try {
      await this.elasticsearchService.update(
        this.indexName,
        userId,
        {
          script: {
            lang: 'painless',
            source: UserElasticsearchService.APPLICATION_COUNTRY_SCRIPT,
            params: {
              countries: Object.fromEntries(countries),
              updatedAt: new Date().toISOString(),
            },
          },
        },
        { retry_on_conflict: 3 }
      );
    } catch (error) {
      if (this.isElasticsearchDocumentMissingError(error)) {
        return;
      }
      throw error;
    }
  }

  /**
   * Same as updateApplicationCountries() for many users at once (the nightly
   * reconciliation), through the bulk API in chunks. Users without a
   * document (non-students, never indexed) fail per item and are skipped.
   */
  async bulkUpdateApplicationCountries(
    byUser: Map<string, Map<string, ApplicationCountry>>
  ): Promise<{ updated: number; failed: number }> {
    const userIds = [...byUser.keys()];
    const chunkSize = 500;
    const updatedAt = new Date().toISOString();
    let updated = 0;
    let failed = 0;
    for (let i = 0; i < userIds.length; i += chunkSize) {
      const operations: any[] = [];
      for (const userId of userIds.slice(i, i + chunkSize)) {
        operations.push(
          {
            update: {
              _index: this.indexName,
              _id: userId,
              retry_on_conflict: 3,
            },
          },
          {
            script: {
              lang: 'painless',
              source: UserElasticsearchService.APPLICATION_COUNTRY_SCRIPT,
              params: {
                countries: Object.fromEntries(byUser.get(userId)),
                updatedAt,
              },
            },
          }
        );
      }
      const response: any = await this.elasticsearchService.bulk(operations);
      for (const item of response?.items ?? []) {
        if (item?.update?.error) {
          failed++;
        } else {
          updated++;
        }
      }
    }
    return { updated, failed };
  }

  /**
   * Whether the user holds the student role, matched on `Roles.code` across
   * every tenant they belong to (a user may be a student in one tenant only).
   *
   * Aspire Leaders: the ES index backs the student-facing list and search
   * screens, so only students are indexed. Every write method below checks
   * this first, so no caller - user create/update, bulk import, cohort
   * members, form submissions, the upsert fallbacks or the raw ES controller -
   * can push a non-student into the index.
   */
  async isStudent(userId: string): Promise<boolean> {
    if (!userId) return false;
    const rows: { roleCode?: string }[] = await this.dataSource.query(
      `
      SELECT DISTINCT R.code AS "roleCode"
      FROM public."UserRolesMapping" URM
      INNER JOIN public."Roles" R ON R."roleId" = URM."roleId"
      WHERE URM."userId" = $1;
    `,
      [userId]
    );

    return (rows ?? []).some(
      (row) => row.roleCode?.trim().toLowerCase() === STUDENT_ROLE_CODE
    );
  }

  /**
   * Returns true (and logs) when the write for this user must be skipped
   * because they are not a student. Their absence from the index is the
   * intended state, not an error, so callers get a noop result, not a throw.
   */
  private async skipNonStudent(userId: string, op: string): Promise<boolean> {
    if (await this.isStudent(userId)) return false;
    this.logger.debug(`${op}: ${userId} is not a student, skipping ES write`);
    return true;
  }

  async isAvailable(): Promise<boolean> {
    try {
      await this.elasticsearchService.ping();
      return true;
    } catch (error) {
      this.logger.error('Elasticsearch is not available:', error);
      return false;
    }
  }

  async deleteIndex() {
    try {
      const exists = await this.elasticsearchService.indexExists(
        this.indexName
      );
      if (exists) {
        await this.elasticsearchService.deleteIndex(this.indexName);
        this.logger.log(`Index ${this.indexName} deleted successfully`);
      }
    } catch (error) {
      this.logger.error(`Failed to delete index ${this.indexName}:`, error);
      throw error;
    }
  }

  async initialize() {
    try {
      // Delete existing index if it exists
      // await this.deleteIndex();

      // Explicitly map all possible fields in customFields as text/keyword to avoid mapping conflicts
      const mapping = {
        settings: {
          analysis: {
            normalizer: {
              country_keyword_normalizer: {
                type: 'custom',
                filter: ['lowercase', 'asciifolding'],
              },
            },
          },
        },
        mappings: {
          properties: {
            userId: { type: 'keyword' },
            profile: {
              properties: {
                userId: { type: 'keyword' },
                username: { type: 'keyword' },
                firstName: { type: 'text' },
                lastName: { type: 'text' },
                middleName: { type: 'text' },
                email: { type: 'keyword' },
                mobile: { type: 'keyword' },
                mobileCountryCode: { type: 'keyword' },
                mobileConsent: { type: 'boolean' },
                referLink: { type: 'keyword' },
                gender: { type: 'keyword' },
                dob: { type: 'date', null_value: null },
                country: {
                  type: 'keyword',
                  normalizer: 'country_keyword_normalizer',
                },
                permanentCountry: {
                  type: 'keyword',
                  normalizer: 'country_keyword_normalizer',
                },
                currentCountry: {
                  type: 'keyword',
                  normalizer: 'country_keyword_normalizer',
                },
                auto_tags: { type: 'keyword' },
                customFields: {
                  type: 'nested',
                  properties: {
                    // NOTE: We intentionally expose only the fields needed for search.
                    // Any additional metadata coming from DB (fieldValuesId, context, state,
                    // fieldParams, etc.) will either be stripped before indexing or stored
                    // but *not* indexed.
                    fieldId: { type: 'keyword' },
                    code: { type: 'keyword' }, // Always treat as string
                    label: { type: 'text' },
                    type: { type: 'keyword' },
                    value: { type: 'text' }, // Always treat as string for flexibility
                    // Store fieldParams in _source only (any shape is accepted)
                    // and do NOT index it so it can be any array/object without
                    // causing mapping conflicts.
                    fieldParams: {
                      type: 'object',
                      enabled: false,
                    },
                  },
                },
              },
            },
            applications: {
              type: 'nested',
              properties: {
                cohortId: { type: 'keyword' },
                cohortmemberstatus: { type: 'keyword' },
                ...UserElasticsearchService.APPLICATION_COUNTRY_MAPPING,
                formstatus: { type: 'keyword' },
                completionPercentage: { type: 'float' }, // FIXED: Add completionPercentage field
                progress: {
                  properties: {
                    pages: {
                      type: 'object',
                      properties: {
                        completed: { type: 'boolean' },
                        fields: { type: 'object', dynamic: true },
                      },
                    },
                    overall: {
                      properties: {
                        completed: { type: 'integer' },
                        total: { type: 'integer' },
                      },
                    },
                  },
                },
                lastSavedAt: { type: 'date', null_value: null },
                submittedAt: { type: 'date', null_value: null },
                cohortDetails: {
                  properties: {
                    name: { type: 'text' },
                    description: { type: 'text' },
                    startDate: { type: 'date', null_value: null },
                    endDate: { type: 'date', null_value: null },
                    status: { type: 'keyword' },
                  },
                },
              },
            },
            courses: {
              type: 'nested',
              properties: {
                courseId: { type: 'keyword' },
                progress: { type: 'float' },
                lessonsCompleted: { type: 'keyword' },
                lastLessonAt: { type: 'date', null_value: null },
                courseDetails: {
                  properties: {
                    name: { type: 'text' },
                    description: { type: 'text' },
                    duration: { type: 'integer' },
                    status: { type: 'keyword' },
                  },
                },
              },
            },
            createdAt: { type: 'date', null_value: null },
            updatedAt: { type: 'date', null_value: null },
          },
        },
      };

      await this.elasticsearchService.createIndex(this.indexName, mapping);
      this.logger.log(
        `Index ${this.indexName} created successfully with mappings`
      );

      // createIndex() leaves an existing index untouched, so add the
      // application-country fields to it explicitly. Additive, so it is
      // safe to repeat on every start-up.
      try {
        await this.elasticsearchService.putMapping(this.indexName, {
          applications: {
            type: 'nested',
            properties: UserElasticsearchService.APPLICATION_COUNTRY_MAPPING,
          },
        });
      } catch (mappingError) {
        this.logger.warn(
          `Could not add application country mapping to ${this.indexName}: ${mappingError?.message}`
        );
      }
    } catch (error) {
      this.logger.error('Failed to initialize Elasticsearch index:', error);
      throw new Error(
        `Failed to initialize Elasticsearch index: ${error.message}`
      );
    }
  }

  async createUser(user: IUser) {
    if (await this.skipNonStudent(user?.userId, 'createUser')) {
      return { result: 'noop', skipped: true };
    }
    try {
      // Handle empty date values
      if (user.profile.dob === '') {
        user.profile.dob = undefined;
      }
      if (user.createdAt === '') {
        user.createdAt = new Date().toISOString();
      }
      if (user.updatedAt === '') {
        user.updatedAt = new Date().toISOString();
      }

      // Ensure all required fields are present
      const applications = user.applications || [];
      const elasticUser: IUser = {
        userId: user.userId,
        profile: this.normalizeProfileForElasticsearch(
          user.profile,
          applications
        ),
        applications,
        courses: user.courses || [],
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      };

      const result = await this.elasticsearchService.index(
        this.indexName,
        user.userId,
        elasticUser
      );
      return result;
    } catch (error) {
      this.logger.error('Failed to create user in Elasticsearch:', error);
      throw new Error(
        `Failed to create user in Elasticsearch: ${error.message}`
      );
    }
  }

  /**
   * Update only the profile field in the Elasticsearch document for a user.
   * Uses a Painless script to merge each defined field into ctx._source.profile (same
   * indexed shape as before via normalizeProfilePatchForScript). No GET/merge in app.
   * If the document does not exist, creates from DB.
   *
   * @param options.applicationsForCustomFieldNormalization Optional applications list
   *   when patch includes customFields (same filtering as full profile normalize).
   */
  async updateUserProfile(
    userId: string,
    profile: any,
    fetchUserFromDb?: (userId: string) => Promise<IUser | null>,
    options?: { applicationsForCustomFieldNormalization?: IApplication[] }
  ): Promise<any> {
    try {
      const rawPatch = this.buildProfilePatch(profile);
      if (Object.keys(rawPatch).length === 0) {
        this.logger.debug(
          `updateUserProfile: empty patch for ${userId}, skipping ES update`
        );
        return { result: 'noop', skipped: true };
      }
      const profilePatch = this.normalizeProfilePatchForScript(
        rawPatch,
        options?.applicationsForCustomFieldNormalization
      );
      const updatedAt = new Date().toISOString();
      return await this.updateUser(
        userId,
        {
          script: {
            lang: 'painless',
            source: UserElasticsearchService.PROFILE_PATCH_SCRIPT,
            params: {
              profilePatch,
              updatedAt,
            },
          },
        },
        fetchUserFromDb
      );
    } catch (error: any) {
      if (
        this.isElasticsearchDocumentMissingError(error) &&
        fetchUserFromDb
      ) {
        const userFromDb = await fetchUserFromDb(userId);
        if (userFromDb) {
          return await this.createUser(userFromDb);
        }
        throw new Error(`User with ID ${userId} not found in DB for upsert.`);
      }
      throw error;
    }
  }

  private buildProfilePatch(
    profile: Record<string, any> | null | undefined
  ): Record<string, any> {
    if (!profile || typeof profile !== 'object') {
      return {};
    }
    const patch: Record<string, any> = {};
    for (const key of Object.keys(profile)) {
      if (profile[key] !== undefined) {
        patch[key] = profile[key];
      }
    }
    return patch;
  }

  private normalizeProfilePatchForScript(
    patch: Record<string, any>,
    applications?: IApplication[]
  ): Record<string, any> {
    const out = { ...patch };
    for (const k of [
      'country',
      'permanentCountry',
      'currentCountry',
    ] as const) {
      if (k in out) {
        out[k] = this.normalizeCountryKeyword(out[k]);
      }
    }
    if ('customFields' in out) {
      out.customFields = this.normalizeCustomFieldsForElasticsearch(
        out.customFields,
        applications
      );
    }
    return out;
  }

  private isElasticsearchDocumentMissingError(error: any): boolean {
    const t = error?.meta?.body?.error?.type;
    if (t === 'document_missing_exception') {
      return true;
    }
    const root = error?.body?.error ?? error?.meta?.body?.error;
    if (root?.type === 'document_missing_exception') {
      return true;
    }
    if (Array.isArray(root?.root_cause)) {
      return root.root_cause.some(
        (c: any) => c?.type === 'document_missing_exception'
      );
    }
    return false;
  }

  /**
   * Country-like fields: trim only. Preserve original casing in _source for API responses.
   * The index `country_keyword_normalizer` lowercases indexed terms for matching; queries
   * should use lowercased terms where the search layer applies `.toLowerCase()`.
   */
  private normalizeCountryKeyword(value: unknown): string {
    if (value == null || value === '') {
      return '';
    }
    return String(value).trim();
  }

  /**
   * Normalize profile object before indexing/updating in Elasticsearch.
   * Ensures `customFields` match the compact shape expected in the index
   * and that internal DB-only fields (fieldValuesId, context, state, etc.)
   * or heavy metadata (fieldParams.options) are not used for search.
   */
  private normalizeProfileForElasticsearch(
    profile: any,
    applications?: any[]
  ): any {
    if (!profile) {
      return profile;
    }

    const normalized: any = {
      userId: profile.userId,
      username: profile.username,
      firstName: profile.firstName,
      lastName: profile.lastName,
      middleName: profile.middleName,
      email: profile.email,
      mobile: profile.mobile,
      mobileCountryCode: profile.mobileCountryCode,
      mobileConsent: profile.mobileConsent === true,
      ...(profile.referLink ? { referLink: profile.referLink } : {}),
      gender: profile.gender,
      dob: profile.dob,
      country: this.normalizeCountryKeyword(profile.country),
      permanentCountry: this.normalizeCountryKeyword(profile.permanentCountry),
      currentCountry: this.normalizeCountryKeyword(profile.currentCountry),
      auto_tags: profile.auto_tags || [],
      status: profile.status,
    };

    normalized.customFields = this.normalizeCustomFieldsForElasticsearch(
      profile.customFields,
      applications
    );

    return normalized;
  }

  private normalizeCustomFieldsForElasticsearch(
    rawCustomFields: any,
    applications?: any[]
  ): any[] {
    const raw = rawCustomFields || [];

    const applicationFieldIds = new Set<string>();
    if (Array.isArray(applications)) {
      for (const app of applications) {
        const pages = app?.progress?.pages || {};
        for (const page of Object.values(pages)) {
          const fields = (page as any)?.fields || {};
          for (const fieldId of Object.keys(fields)) {
            if (fieldId) {
              applicationFieldIds.add(fieldId);
            }
          }
        }
      }
    }

    if (!Array.isArray(raw)) {
      return [];
    }

    return raw
      .filter((field: any) => {
        if (!field) return false;
        const fieldId =
          field.fieldId ?? field.fieldid ?? field.id ?? undefined;

        const context = field.context ?? field.contextType;
        if (context && context !== 'USERS') {
          return false;
        }

        if (fieldId && applicationFieldIds.has(String(fieldId))) {
          return false;
        }
        return true;
      })
      .map((field: any) => {
        if (!field) {
          return field;
        }

        const fieldId = field.fieldId ?? field.fieldid ?? field.id;
        const label = field.label ?? field.fieldname ?? field.name ?? '';
        const value = field.value ?? '';
        const code = field.code ?? value ?? '';
        const type = field.type ?? null;

        return {
          fieldId,
          code,
          label,
          type,
          value,
        };
      });
  }

  /**
   * Update user document in Elasticsearch. If missing, create from DB.
   * @param userId
   * @param updateData
   * @param fetchUserFromDb Optional callback to fetch user from DB if needed
   */
  async updateUser(
    userId: string,
    updateData: any,
    fetchUserFromDb?: (userId: string) => Promise<IUser | null>
  ): Promise<any> {
    if (await this.skipNonStudent(userId, 'updateUser')) {
      return { result: 'noop', skipped: true };
    }
    try {
      return await this.elasticsearchService.update(
        this.indexName,
        userId,
        updateData,
        { retry_on_conflict: 3 }
      );
    } catch (error: any) {
      if (
        this.isElasticsearchDocumentMissingError(error) &&
        fetchUserFromDb
      ) {
        const userFromDb = await fetchUserFromDb(userId);
        if (userFromDb) {
          return await this.createUser(userFromDb);
        }
        throw new Error(`User with ID ${userId} not found in DB for upsert.`);
      }
      throw error;
    }
  }

  async deleteUser(userId: string) {
    try {
      const result = await this.elasticsearchService.delete(
        this.indexName,
        userId
      );
      return result;
    } catch (error) {
      this.logger.error('Failed to delete user from Elasticsearch:', error);
      throw new Error(
        `Failed to delete user from Elasticsearch: ${error.message}`
      );
    }
  }

  async getUser(userId: string) {
    try {
      const result = await this.elasticsearchService.get(
        this.indexName,
        userId
      );
      return result;
    } catch (error) {
      if (error.meta?.statusCode === 404) {
        return null;
      }
      this.logger.error('Failed to get user from Elasticsearch:', error);
      throw new Error(
        `Failed to get user from Elasticsearch: ${error.message}`
      );
    }
  }

  /**
   * Search users in Elasticsearch with support for filters, limit, and offset.
   *
   * This method now returns the response in the required Aspire Leaders API format:
   * {
   *   id: 'api.ES.Fetch',
   *   ver: '1.0',
   *   ts: <timestamp>,
   *   params: { ... },
   *   responseCode: 200,
   *   result: {
   *     data: [...],
   *     totalCount: <number>
   *   }
   * }
   *
   * - Accepts POST body with limit, offset, and filters.
   * - Handles pagination in the service (not controller).
   * - If limit/offset are not provided, returns up to 10,000 records (safe cap).
   * - All formatting and logic are handled here for consistency and reusability.
   *
   * Cursor mode (opt-in, for full exports): send `paginate: 'cursor'` instead
   * of `offset`, then pass back `result.nextCursor` as `cursor` until it is
   * null. Pages via a point-in-time + `search_after`, so every page costs the
   * same and there is no `max_result_window` depth limit; the snapshot also
   * keeps rows from shifting between pages while users are edited. Without
   * `paginate`/`cursor` the original offset behaviour is unchanged.
   */
  async searchUsers(body: any) {
    const logger = new Logger('UserElasticsearchService');
    // PIT opened by THIS call; closed here if the call fails before handing
    // it back as a cursor. A PIT received via `cursor` is left alone on error
    // so the caller can retry the same page - it expires via keep-alive.
    let openedPitId: string | undefined;
    try {
      if (!body) {
        throw new Error('Search query is required');
      }
      const { limit, offset, cursor, paginate, ...query } = body;
      const cursorMode = paginate === 'cursor' || cursor != null;

      // Add validation for limit and offset
      if (
        (limit !== undefined && (isNaN(Number(limit)) || Number(limit) < 0)) ||
        (offset !== undefined && (isNaN(Number(offset)) || Number(offset) < 0))
      ) {
        throw new Error('limit and offset must be positive numbers');
      }

      const searchQuery = {
        bool: {
          must: [],
          filter: [],
        },
      };
      // Add text search with partial matching support
      if (query.q) {
        if (typeof query.q !== 'string') {
          throw new Error('Search query must be a string');
        }
        const searchTerm = query.q.trim();
        if (searchTerm.length > 0) {
          const textSearchQuery = {
            bool: {
              should: [
                {
                  prefix: {
                    'profile.firstName': {
                      value: searchTerm.toLowerCase(),
                      boost: 3.0,
                    },
                  },
                },
                {
                  prefix: {
                    'profile.lastName': {
                      value: searchTerm.toLowerCase(),
                      boost: 3.0,
                    },
                  },
                },
                {
                  prefix: {
                    'profile.country': {
                      value: searchTerm.toLowerCase(),
                      boost: 3.0,
                    },
                  },
                },
                {
                  wildcard: {
                    'profile.firstName': {
                      value: `*${searchTerm.toLowerCase()}*`,
                      boost: 2.0,
                    },
                  },
                },
                {
                  wildcard: {
                    'profile.lastName': {
                      value: `*${searchTerm.toLowerCase()}*`,
                      boost: 2.0,
                    },
                  },
                },
                {
                  wildcard: {
                    'profile.country': {
                      value: `*${searchTerm.toLowerCase()}*`,
                      boost: 2.0,
                    },
                  },
                },
                {
                  term: {
                    'profile.email': {
                      value: searchTerm.toLowerCase(),
                      boost: 4.0,
                    },
                  },
                },
                {
                  term: {
                    'profile.username': {
                      value: searchTerm.toLowerCase(),
                      boost: 4.0,
                    },
                  },
                },
                {
                  fuzzy: {
                    'profile.firstName': {
                      value: searchTerm,
                      fuzziness: 'AUTO',
                      boost: 1.0,
                    },
                  },
                },
                {
                  fuzzy: {
                    'profile.lastName': {
                      value: searchTerm,
                      fuzziness: 'AUTO',
                      boost: 1.0,
                    },
                  },
                },
                {
                  fuzzy: {
                    'profile.country': {
                      value: searchTerm,
                      fuzziness: 'AUTO',
                      boost: 1.0,
                    },
                  },
                },
                {
                  prefix: {
                    'profile.permanentCountry': {
                      value: searchTerm.toLowerCase(),
                      boost: 3.0,
                    },
                  },
                },
                
                {
                  wildcard: {
                    'profile.permanentCountry': {
                      value: `*${searchTerm.toLowerCase()}*`,
                      boost: 2.0,
                    },
                  },
                },
                {
                  prefix: {
                    'profile.currentCountry': {
                      value: searchTerm.toLowerCase(),
                      boost: 3.0,
                    },
                  },
                },
                {
                  wildcard: {
                    'profile.currentCountry': {
                      value: `*${searchTerm.toLowerCase()}*`,
                      boost: 2.0,
                    },
                  },
                },
                {
                  fuzzy: {
                    'profile.permanentCountry': {
                      value: searchTerm,
                      fuzziness: 'AUTO',
                      boost: 1.0,
                    },
                  },
                },
                {
                  fuzzy: {
                    'profile.currentCountry': {
                      value: searchTerm,
                      fuzziness: 'AUTO',
                      boost: 1.0,
                    },
                  },
                },
                // Search in custom fields
                {
                  nested: {
                    path: 'profile.customFields',
                    query: {
                      bool: {
                        should: [
                          {
                            match: {
                              'profile.customFields.value': {
                                query: searchTerm,
                                boost: 2.0,
                              },
                            },
                          },
                          {
                            match: {
                              'profile.customFields.fieldname': {
                                query: searchTerm,
                                boost: 2.0,
                              },
                            },
                          },
                        ],
                        minimum_should_match: 1,
                      },
                    },
                    score_mode: 'max',
                  },
                },
              ],
              minimum_should_match: 1,
            },
          };
          searchQuery.bool.must.push(textSearchQuery);
        }
      }
      if (query.filters && typeof query.filters === 'object') {
        // Special handling for cohortId and cohortmemberstatus in applications
        const appFilters: any = {};
        Object.entries(query.filters).forEach(([field, value]) => {
          if (value !== undefined && value !== null && value !== '') {
            // Handle cohortId, cohortmemberstatus, and completionPercentage as nested application filters
            if (
              field === 'cohortId' ||
              field === 'cohortmemberstatus' ||
              field === 'completionPercentage'
            ) {
              appFilters[field] = value;
              return;
            }

            // Handle referLink filtering — match by slug or full URL
            if (field === 'referLink') {
              const referLinkValue = typeof value === 'string' ? value : JSON.stringify(value);
              searchQuery.bool.filter.push({
                wildcard: {
                  'profile.referLink': `*${referLinkValue.toLowerCase()}*`,
                },
              });
              return;
            }

            // Handle auto_tags filtering
            if (field === 'auto_tags') {
              const tags = Array.isArray(value) ? value : [value];
              if (tags.length > 0) {
                searchQuery.bool.filter.push({
                  terms: {
                    'profile.auto_tags': tags,
                  },
                });
              }
              return;
            }

            // Handle custom fields filtering
            if (field.startsWith('customFields.')) {
              const customFieldName = field.replace('customFields.', '');

              searchQuery.bool.filter.push({
                nested: {
                  path: 'profile.customFields',
                  query: {
                    bool: {
                      must: [
                        // Match by fieldId
                        {
                          term: {
                            'profile.customFields.fieldId': customFieldName,
                          },
                        },
                        // Match by value (flexible match)
                        {
                          bool: {
                            should: [
                              {
                                term: {
                                  'profile.customFields.value': String(value),
                                },
                              },
                              {
                                wildcard: {
                                  'profile.customFields.value': `*${String(
                                    value
                                  ).toLowerCase()}*`,
                                },
                              },
                              {
                                match: {
                                  'profile.customFields.value': {
                                    query: String(value),
                                    operator: 'or',
                                    fuzziness: 'AUTO',
                                  },
                                },
                              },
                            ],
                            minimum_should_match: 1,
                          },
                        },
                      ],
                    },
                  },
                },
              });
              return;
            }

            // For name fields, use wildcard for partial/case-insensitive match
            if (
              [
                'firstName',
                'lastName',
                'middleName',
                'username',
                'email',
                'status',
                'district',
                'state',
                'pincode',
                'gender',
                'address',
                'country',
                'permanentCountry',
                'currentCountry',
              ].includes(field)
            ) {
              // Special handling for country-like fields to support multiple values (arrays)
              if (
                field === 'country' ||
                field === 'permanentCountry' ||
                field === 'currentCountry'
              ) {
                // Check if value is an array (multiple countries)
                if (Array.isArray(value) && value.length > 0) {
                  const countries = value
                    .map((v) => String(v).trim())
                    .filter((v) => v.length > 0);
                  if (countries.length > 0) {
                    searchQuery.bool.filter.push({
                      bool: {
                        should: countries.map((c) => ({
                          term: {
                            [`profile.${field}`]: {
                              value: c,
                              case_insensitive: true,
                            },
                          },
                        })),
                        minimum_should_match: 1,
                      },
                    });
                  }
                } else {
                  const country = String(value).trim();
                  if (country.length > 0) {
                    searchQuery.bool.filter.push({
                      term: {
                        [`profile.${field}`]: {
                          value: country,
                          case_insensitive: true,
                        },
                      },
                    });
                  }
                }
              } else {
                searchQuery.bool.filter.push({
                  wildcard: {
                    [`profile.${field}`]: `*${String(value).toLowerCase()}*`,
                  },
                });
              }
            } else if (field.includes('.')) {
              // For nested fields (not applications)
              const [nestedPath, nestedField] = field.split('.');
              searchQuery.bool.filter.push({
                nested: {
                  path: nestedPath,
                  query: {
                    wildcard: {
                      [`${nestedPath}.${nestedField}`]: `*${String(
                        value
                      ).toLowerCase()}*`,
                    },
                  },
                },
              });
            } else {
              // Default to wildcard for all other string fields
              searchQuery.bool.filter.push({
                wildcard: {
                  [`profile.${field}`]: `*${String(value).toLowerCase()}*`,
                },
              });
            }
          }
        });
        // If cohortId, cohortmemberstatus, or completionPercentage filters are present, add nested application filter
        if (
          appFilters.cohortId ||
          appFilters.cohortmemberstatus ||
          appFilters.completionPercentage
        ) {
          const appMust: any[] = [];
          if (appFilters.cohortId) {
            appMust.push({
              wildcard: {
                'applications.cohortId': `*${String(
                  appFilters.cohortId
                ).toLowerCase()}*`,
              },
            });
          }
          if (appFilters.cohortmemberstatus) {
            if (Array.isArray(appFilters.cohortmemberstatus)) {
              // Validate array contains only strings
              const validStatuses = appFilters.cohortmemberstatus.filter(
                (v) => typeof v === 'string' && v.trim().length > 0
              );
              if (validStatuses.length === 0) {
                throw new Error(
                  'cohortmemberstatus array must contain valid string values'
                );
              }
              // Use terms query for multiple statuses
              appMust.push({
                terms: {
                  'applications.cohortmemberstatus': validStatuses.map((v) =>
                    v.toLowerCase()
                  ),
                },
              });
            } else {
              // Validate single value is a string
              if (typeof appFilters.cohortmemberstatus !== 'string') {
                throw new Error(
                  'cohortmemberstatus must be a string or array of strings'
                );
              }
              // Fallback to wildcard for single string
              appMust.push({
                wildcard: {
                  'applications.cohortmemberstatus': `*${String(
                    appFilters.cohortmemberstatus
                  ).toLowerCase()}*`,
                },
              });
            }
          }
          if (appFilters.completionPercentage !== undefined) {
            const completionValue = Number(appFilters.completionPercentage);
            if (!isNaN(completionValue)) {
              appMust.push({
                range: {
                  'applications.completionPercentage': {
                    gte: completionValue,
                    lte: completionValue,
                  },
                },
              });
            }
          }
          searchQuery.bool.filter.push({
            nested: {
              path: 'applications',
              query: { bool: { must: appMust } },
            },
          });
        }
      }
      if (query.cohortId && typeof query.cohortId === 'string') {
        searchQuery.bool.filter.push({
          nested: {
            path: 'applications',
            query: { term: { 'applications.cohortId': query.cohortId } },
          },
        });
      }
      const size = limit ? Math.min(Number(limit), 10000) : 100;
      const from = offset ? Math.max(Number(offset), 0) : 0;
      const sort = query.sort ?? [{ updatedAt: 'desc' }];
      const _source = {
        includes: [
          'userId',
          'profile.*',
          'applications.*',
          'applications.completionPercentage',
          'courses.*',
          'createdAt',
          'updatedAt',
        ],
      };

      if (cursorMode) {
        return await this.searchUsersPage(
          searchQuery,
          sort,
          _source,
          size,
          cursor,
          query,
          (pitId) => (openedPitId = pitId)
        );
      }

      const esResult = await this.elasticsearchService.search(
        this.indexName,
        searchQuery,
        { size, from, sort, _source }
      );
      // Format the response as required
      return this.buildSearchResponse(
        this.scopeApplicationsToCohort(esResult.hits || [], query),
        { totalCount: this.toTotalCount(esResult.total) }
      );
    } catch (error) {
      if (openedPitId) {
        await this.elasticsearchService.closePointInTime(openedPitId);
      }
      // Cursor validation errors keep their 400; everything else keeps the
      // original wrapped-500 behaviour.
      if (error instanceof HttpException) {
        throw error;
      }
      const message = `Failed to search users in Elasticsearch: ${error.message}`;
      logger.error(message, error.stack);
      throw new Error(message);
    }
  }

  /**
   * One cursor-mode page of searchUsers(): opens a PIT on the first page,
   * continues with `search_after` on the next ones, and closes the PIT once
   * the last row has been served (nextCursor: null).
   *
   * The cursor also carries the first page's exact total and the rows served
   * so far, so the last page is detected without an extra empty round-trip
   * and the total is counted only once instead of on every page.
   */
  private async searchUsersPage(
    searchQuery: Record<string, any>,
    sort: any[],
    _source: Record<string, any>,
    size: number,
    cursor: string | undefined,
    query: any,
    onPitOpened: (pitId: string) => void
  ) {
    const state = cursor != null ? this.decodeSearchCursor(cursor) : null;
    const isFirstPage = state === null;

    let pitId = state?.pitId;
    if (isFirstPage) {
      pitId = await this.elasticsearchService.openPointInTime(
        this.indexName,
        UserElasticsearchService.SEARCH_PIT_KEEP_ALIVE
      );
      onPitOpened(pitId);
    }

    // `search_after` needs a unique, total ordering: add `userId` (keyword,
    // one doc per user) as the tie-breaker unless the caller already sorts
    // on it.
    const hasUserIdSort = sort.some(
      (s: any) => s === 'userId' || (s && typeof s === 'object' && 'userId' in s)
    );
    const cursorSort = hasUserIdSort ? sort : [...sort, { userId: 'asc' }];

    const esResult = await this.elasticsearchService.search(
      this.indexName,
      searchQuery,
      {
        size,
        sort: cursorSort,
        _source,
        pit: {
          id: pitId,
          keep_alive: UserElasticsearchService.SEARCH_PIT_KEEP_ALIVE,
        },
        ...(isFirstPage ? {} : { search_after: state.searchAfter }),
        // The total is fixed by the PIT snapshot: count it once.
        track_total_hits: isFirstPage,
      }
    );

    const hits = esResult.hits || [];
    const totalCount = isFirstPage
      ? this.toTotalCount(esResult.total)
      : state.total;
    const served = (state?.served ?? 0) + hits.length;
    // Elasticsearch may hand back a refreshed PIT id; always continue with it.
    const nextPitId = esResult.pitId ?? pitId;

    const isLastPage =
      hits.length < size || served >= totalCount || !esResult.lastSort;

    let nextCursor: string | null = null;
    if (isLastPage) {
      await this.elasticsearchService.closePointInTime(nextPitId);
    } else {
      nextCursor = this.encodeSearchCursor({
        pitId: nextPitId,
        searchAfter: esResult.lastSort,
        total: totalCount,
        served,
      });
    }

    return this.buildSearchResponse(this.scopeApplicationsToCohort(hits, query), {
      totalCount,
      nextCursor,
    });
  }

  private encodeSearchCursor(state: {
    pitId: string;
    searchAfter: any[];
    total: number;
    served: number;
  }): string {
    return Buffer.from(
      JSON.stringify({
        p: state.pitId,
        s: state.searchAfter,
        t: state.total,
        n: state.served,
      })
    ).toString('base64url');
  }

  private decodeSearchCursor(cursor: unknown): {
    pitId: string;
    searchAfter: any[];
    total: number;
    served: number;
  } {
    try {
      if (typeof cursor !== 'string' || cursor.length === 0) {
        throw new Error('cursor must be a non-empty string');
      }
      const raw = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
      if (
        typeof raw?.p !== 'string' ||
        !Array.isArray(raw?.s) ||
        raw.s.length === 0 ||
        !Number.isInteger(raw?.t) ||
        !Number.isInteger(raw?.n) ||
        raw.t < 0 ||
        raw.n < 0
      ) {
        throw new Error('malformed cursor');
      }
      return { pitId: raw.p, searchAfter: raw.s, total: raw.t, served: raw.n };
    } catch {
      throw new BadRequestException('Invalid or expired search cursor');
    }
  }

  /** ES `hits.total` is `{ value }` (or a bare number on older shapes). */
  private toTotalCount(
    total: number | { value: number } | undefined
  ): number {
    return typeof total === 'number' ? total : total?.value ?? 0;
  }

  /** Keep only the filtered cohort's application on each user, if filtered. */
  private scopeApplicationsToCohort(hits: any[], query: any): any[] {
    const cohortIdFilter = query.filters?.cohortId ?? query.cohortId;
    if (!cohortIdFilter) {
      return hits;
    }
    return hits.map((hit: any) => {
      if (hit._source && Array.isArray(hit._source.applications)) {
        hit._source.applications = hit._source.applications.filter(
          (app: any) => app.cohortId === cohortIdFilter
        );
      }
      return hit;
    });
  }

  private buildSearchResponse(
    data: any[],
    extra: { totalCount: number; nextCursor?: string | null }
  ) {
    return {
      id: 'api.ES.Fetch',
      ver: '1.0',
      ts: new Date().toISOString(),
      params: {
        resmsgid: uuidv4(),
        status: 'successful',
        err: null,
        errmsg: null,
        successmessage: 'Elasticsearch  Fetch successfully',
      },
      responseCode: 200,
      result: {
        data,
        ...extra,
      },
    };
  }

  private async exists(userId: string): Promise<boolean> {
    try {
      const result = await this.elasticsearchService.search(this.indexName, {
        term: { userId },
      });
      return result.hits.length > 0;
    } catch (error) {
      this.logger.warn(`Error checking user existence for ${userId}:`, error);
      return false;
    }
  }

  /**
   * Update or add an application (form submission) for a user in Elasticsearch.
   * If the user document is missing, fetch user from DB and create it with the application.
   * @param userId
   * @param application
   * @param fetchUserFromDb Optional callback to fetch user from DB if needed
   */
  async updateApplication(
    userId: string,
    application: IApplication,
    fetchUserFromDb?: (userId: string) => Promise<IUser | null>
  ): Promise<void> {
    if (await this.skipNonStudent(userId, 'updateApplication')) {
      return;
    }
    try {
      const exists = await this.exists(userId);
      let existingCohortMemberStatus;
      let existingCountry: ApplicationCountry | undefined;
      if (exists) {
        // Fetch the existing application for this cohortId
        const userDoc = await this.elasticsearchService.get(
          this.indexName,
          userId
        );
        const source =
          userDoc && (userDoc._source as { applications?: IApplication[] });
        if (source && Array.isArray(source.applications)) {
          const existingApp = source.applications.find(
            (app) => app.cohortId === application.cohortId
          );
          if (existingApp && existingApp.cohortmemberstatus !== undefined) {
            existingCohortMemberStatus = existingApp.cohortmemberstatus;
          }
          if (existingApp) {
            existingCountry = {
              applicationCountryId: existingApp.applicationCountryId ?? null,
              applicationCountry: existingApp.applicationCountry ?? null,
            };
          }
        }
      }

      // The application below replaces the stored one whole, so carry the
      // application country over: from the caller, else from the DB snapshot
      // (CohortMembers.user_cohort_country_id), else what ES already held.
      let country: ApplicationCountry | undefined =
        application.applicationCountryId !== undefined
          ? {
              applicationCountryId: application.applicationCountryId ?? null,
              applicationCountry: application.applicationCountry ?? null,
            }
          : undefined;
      if (!country && application.cohortId) {
        try {
          country = (
            await this.getApplicationCountries(userId, [application.cohortId])
          ).get(application.cohortId);
        } catch (lookupError) {
          this.logger.warn(
            `updateApplication: application country lookup failed for ${userId}: ${lookupError?.message}`
          );
        }
      }
      country = country ?? existingCountry;

      // Map form fields to pages structure
      const mappedApplication: IApplication = {
        cohortId: application.cohortId,
        formId: application.formId,
        submissionId: application.submissionId,
        // Only set cohortmemberstatus if provided, otherwise preserve existing
        cohortmemberstatus:
          application.cohortmemberstatus !== undefined
            ? application.cohortmemberstatus
            : existingCohortMemberStatus,
        ...(country ?? {}),
        formstatus: application.formstatus || 'inactive',
        progress: {
          pages: {},
          overall: {
            completed: 0,
            total: 0,
          },
        },
        lastSavedAt: application.lastSavedAt || new Date().toISOString(),
        submittedAt: application.submittedAt || new Date().toISOString(),
        cohortDetails: application.cohortDetails || {
          name: '',
          status: 'active',
        },
        formData: {},
      };

      // If application has formData, map it to pages structure
      if (application.formData) {
        const pages = {};
        let completedCount = 0;
        let totalCount = 0;

        // Map form data to the correct schema structure
        Object.entries(application.formData).forEach(([pageId, pageData]) => {
          const fields = {};
          let pageCompleted = true;

          Object.entries(pageData).forEach(([fieldId, value]) => {
            if (value !== null && value !== undefined && value !== '') {
              // Use fieldId directly without schema or name
              // Process field value for Elasticsearch - convert arrays to comma-separated strings
              fields[fieldId] = this.processFieldValueForElasticsearch(value);
              completedCount++;
            } else {
              pageCompleted = false;
            }
            totalCount++;
          });

          // Map page names
          const pageName = pageId === 'default' ? 'eligibility' : pageId;
          pages[pageName] = {
            completed: pageCompleted,
            fields,
          };
        });

        mappedApplication.progress = {
          pages,
          overall: {
            completed: completedCount,
            total: totalCount,
          },
        };

        // Calculate completion percentage
        const completionPercentage =
          totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
        mappedApplication.completionPercentage = completionPercentage;

        // Also update formData with the same structure
        mappedApplication.formData = application.formData;
      } else if (application.completionPercentage !== undefined) {
        // If completionPercentage is provided directly, use it
        mappedApplication.completionPercentage =
          application.completionPercentage;
      } else {
        // Default to 0 if no form data and no completion percentage provided
        mappedApplication.completionPercentage = 0;
      }

      // Update existing document with new application
      const script = {
        source: `
          if (ctx._source.applications == null) {
            ctx._source.applications = [];
          }
          
          boolean found = false;
          for (int i = 0; i < ctx._source.applications.length; i++) {
            if (ctx._source.applications[i].cohortId == params.application.cohortId) {
              // Update existing application
              ctx._source.applications[i] = params.application;
              found = true;
              break;
            }
          }
          
          if (!found) {
            // Add new application
            ctx._source.applications.add(params.application);
          }
          
          // Update the document's updatedAt timestamp
          ctx._source.updatedAt = params.updatedAt;
        `,
        lang: 'painless',
        params: {
          application: mappedApplication,
          updatedAt: new Date().toISOString(),
        },
      };

      if (exists) {
        await this.elasticsearchService.update(this.indexName, userId, {
          script,
        });
      } else if (fetchUserFromDb) {
        // If the user document does not exist, fetch from DB and create
        const userFromDb = await fetchUserFromDb(userId);
        if (userFromDb) {
          // Add the new application to the user's applications array
          userFromDb.applications = [application];
          await this.createUser(userFromDb);
        } else {
          throw new Error(`User with ID ${userId} not found in DB for upsert.`);
        }
      } else {
        throw new Error(
          'User document not found in Elasticsearch and no fetchUserFromDb callback provided.'
        );
      }
    } catch (error) {
      this.logger.error(
        'Failed to update application in Elasticsearch:',
        error
      );
      throw error;
    }
  }

  private getPageName(pageId: string): string {
    // Map page IDs to their corresponding names
    const pageMap = {
      '0': 'eligibility',
      '1': 'personalDetails',
      '2': 'background',
      '3': 'education',
      '4': 'additional',
    };
    return pageMap[pageId] ?? pageId;
  }

  async updateCourse(
    userId: string,
    courseId: string,
    course: Partial<ICourse>
  ): Promise<any> {
    if (await this.skipNonStudent(userId, 'updateCourse')) {
      return { result: 'noop', skipped: true };
    }
    try {
      const script = {
        source: `
          if (ctx._source.courses == null) {
            ctx._source.courses = [];
          }
          boolean found = false;
          for (int i = 0; i < ctx._source.courses.length; i++) {
            if (ctx._source.courses[i].courseId == params.courseId) {
              ctx._source.courses[i] = params.course;
              found = true;
              break;
            }
          }
          if (!found) {
            ctx._source.courses.add(params.course);
          }
        `,
        lang: 'painless',
        params: {
          courseId,
          course,
        },
      };

      const result = await this.elasticsearchService.update(
        this.indexName,
        userId,
        { script },
        { retry_on_conflict: 3 }
      );
      return result;
    } catch (error) {
      this.logger.error('Error updating course in Elasticsearch:', error);
      throw new Error(
        `Failed to update course in Elasticsearch: ${error.message}`
      );
    }
  }

  async updateApplicationPage(
    userId: string,
    cohortId: string,
    pageId: string,
    pageData: { completed: boolean; fields: Record<string, any> }
  ): Promise<any> {
    if (await this.skipNonStudent(userId, 'updateApplicationPage')) {
      return { result: 'noop', skipped: true };
    }
    try {
      // Validate input
      if (!userId || !cohortId || !pageId) {
        throw new Error(
          'Missing required parameters: userId, cohortId, and pageId are required'
        );
      }

      if (
        !pageData ||
        typeof pageData.completed !== 'boolean' ||
        !pageData.fields
      ) {
        throw new Error(
          'Invalid page data: completed status and fields are required'
        );
      }

      // Validate fields object
      if (typeof pageData.fields !== 'object') {
        throw new Error('Invalid fields: must be an object');
      }

      const script = {
        source: `
          if (ctx._source.applications == null) {
            ctx._source.applications = [];
          }
          boolean found = false;
          for (int i = 0; i < ctx._source.applications.length; i++) {
            if (ctx._source.applications[i].cohortId == params.cohortId) {
              if (ctx._source.applications[i].progress == null) {
                ctx._source.applications[i].progress = [:];
              }
              if (ctx._source.applications[i].progress.pages == null) {
                ctx._source.applications[i].progress.pages = [:];
              }
              if (ctx._source.applications[i].formData == null) {
                ctx._source.applications[i].formData = [:];
              }
              ctx._source.applications[i].progress.pages[params.pageId] = params.pageData;
              ctx._source.applications[i].formData[params.pageId] = params.pageData.fields;
              ctx._source.applications[i].lastSavedAt = params.lastSavedAt;
              
              // Recalculate completion percentage
              int totalFields = 0;
              int completedFields = 0;
              
              // Count total and completed fields across all pages
              for (String pageKey : ctx._source.applications[i].progress.pages.keySet()) {
                Map page = ctx._source.applications[i].progress.pages[pageKey];
                if (page != null && page.fields != null) {
                  for (String fieldKey : page.fields.keySet()) {
                    totalFields++;
                    Object fieldValue = page.fields[fieldKey];
                    if (fieldValue != null && fieldValue.toString().trim().length() > 0) {
                      completedFields++;
                    }
                  }
                }
              }
              
              // Calculate completion percentage
              if (totalFields > 0) {
                ctx._source.applications[i].completionPercentage = Math.round((completedFields * 100.0) / totalFields);
              } else {
                ctx._source.applications[i].completionPercentage = 0;
              }
              
              found = true;
              break;
            }
          }
          if (!found) {
            Map pages = new HashMap();
            pages[params.pageId] = params.pageData;
            Map progress = new HashMap();
            progress.pages = pages;
            Map formData = new HashMap();
            formData[params.pageId] = params.pageData.fields;
            Map application = new HashMap();
            application.cohortId = params.cohortId;
            application.progress = progress;
            application.formData = formData;
            application.lastSavedAt = params.lastSavedAt;
            
            // Calculate completion percentage for new application
            int totalFields = 0;
            int completedFields = 0;
            
            // Count fields in the current page
            if (params.pageData.fields != null) {
              for (String fieldKey : params.pageData.fields.keySet()) {
                totalFields++;
                Object fieldValue = params.pageData.fields[fieldKey];
                if (fieldValue != null && fieldValue.toString().trim().length() > 0) {
                  completedFields++;
                }
              }
            }
            
            // Calculate completion percentage
            if (totalFields > 0) {
              application.completionPercentage = Math.round((completedFields * 100.0) / totalFields);
            } else {
              application.completionPercentage = 0;
            }
            
            ctx._source.applications.add(application);
          }
        `,
        lang: 'painless',
        params: {
          cohortId,
          pageId,
          pageData,
          lastSavedAt: new Date().toISOString(),
        },
      };

      const result = await this.elasticsearchService.update(
        this.indexName,
        userId,
        { script },
        { retry_on_conflict: 3 }
      );
      return result;
    } catch (error) {
      this.logger.error(
        'Error updating application page in Elasticsearch:',
        error
      );
      throw new Error(
        `Failed to update application page in Elasticsearch: ${error.message}`
      );
    }
  }

  async onModuleInit() {
    if (isElasticsearchEnabled()) {
      await this.initialize();
    }
  }

  /**
   * Helper function to process field values for Elasticsearch storage.
   * Converts array values to comma-separated strings for multiselect fields.
   * @param value - The field value to process
   * @returns Processed value (array becomes comma-separated string, other types unchanged)
   */
  private processFieldValueForElasticsearch(value: any): any {
    // If value is an array, convert to comma-separated string
    if (Array.isArray(value)) {
      return value.join(', ');
    }
    // Return value as-is for non-array values
    return value;
  }
}
