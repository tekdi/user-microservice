import { Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, LessThan, Not, Repository } from "typeorm";
import { cohortKeyFields } from "./cohort-payloads";
import { cohortKeys, revUserKeys } from "./devrev-keys";
import {
  DevRevApiError,
  DevRevClient,
  customFieldsOf,
  firstArray,
  idOf,
} from "./devrev.client";
import { DevRevSyncConfig } from "./devrev-sync.config";
import {
  DevRevLeafType,
  DevRevSync,
  DevRevSyncStatus,
  NO_USER_ID,
} from "./entities/devrev-sync.entity";
import {
  FieldMap,
  buildRevUserCreate,
  changedFields,
  payloadHash,
  toCustomFields,
} from "./learner-payloads";

export interface CustomObjectUpsert {
  leafType: DevRevLeafType;
  uniqueKey: string;
  /** Our key, stored in DevRevSync and sent as tnt__external_id. */
  externalId: string;
  title: string;
  fields: FieldMap;
  userId: string;
  cohortId?: string | null;
  /**
   * A field that may only be written on create, or over one of these current
   * values (alp_enrollment.lifecycle_stage = Shortlisted, D5). On an update
   * the current value is read from DevRev first.
   */
  guarded?: { field: string; replaces: readonly string[] };
}

/** A record written (or found) in DevRev: its row and DevRev ID. */
export interface SyncedRecord {
  row: DevRevSync;
  /** The DevRev ID; a placeholder in dry-run, which never stores IDs. */
  devrevId: string;
}

/**
 * A child record's parent isn't in DevRev and DEVREV_SYNC_CREATE_PARENTS is
 * off. Retryable: the parent's own sync is expected to create it.
 */
export class ParentMissingError extends Error {
  readonly retryable = true;
  constructor(readonly parent: DevRevLeafType, readonly key: string) {
    super(`${parent} ${key} is not in DevRev yet`);
    this.name = "ParentMissingError";
  }
}

const TENANT_FRAGMENT = { tenant_fragment: true };

function requireId(response: any, what: string): string {
  const id = idOf(response);
  if (!id) throw new Error(`DevRev returned no id for ${what}`);
  return id;
}

/**
 * Rounds of retry-failed a record gets after its job used up its attempts
 * ("auto-retry every 15 minutes, up to 3 more times").
 */
export const AUTO_RETRY_ROUNDS = 3;

/**
 * Writes single DevRev records and keeps DevRevSync in step with them.
 * Every method is safe to repeat: creates carry a unique_key, and Rev Users
 * are found by external_ref.
 */
@Injectable()
export class DevRevRecordService {
  private readonly logger = new Logger("DevRevSync");

  /**
   * Called when a cohort was created as a parent with key fields only, so
   * the queue can follow up with a full cohort sync.
   */
  onCohortStubCreated: (cohortId: string) => void = () => undefined;

  constructor(
    private readonly client: DevRevClient,
    private readonly config: DevRevSyncConfig,
    @InjectRepository(DevRevSync)
    private readonly syncRepository: Repository<DevRevSync>
  ) {}

  /**
   * Create or update one custom object by unique_key. A conflicting create
   * means the record exists: it is found by tnt__external_id and updated.
   */
  async upsertCustomObject(input: CustomObjectUpsert): Promise<SyncedRecord> {
    const row = await this.findOrNewRow(
      input.leafType,
      input.externalId,
      input.userId,
      input.cohortId ?? null
    );
    row.uniqueKey = input.uniqueKey;

    const customFields = toCustomFields(input.fields);
    const hash = payloadHash({ title: input.title, customFields });
    if (this.isUnchanged(row, hash)) return { row, devrevId: row.devrevId! };

    const update = async (id: string) => {
      await this.client.post("custom-objects.update", {
        id,
        title: input.title,
        custom_schema_spec: TENANT_FRAGMENT,
        custom_fields: await this.withGuard(id, customFields, input.guarded),
      });
      return id;
    };

    return this.recording(row, hash, async () => {
      if (row.devrevId) {
        try {
          return await update(row.devrevId);
        } catch (error) {
          // Deleted in DevRev by hand: forget the ID and create it again.
          if (!(error instanceof DevRevApiError) || !error.isNotFound)
            throw error;
          row.devrevId = null;
        }
      }

      try {
        return idOf(
          await this.client.post("custom-objects.create", {
            leaf_type: input.leafType,
            unique_key: input.uniqueKey,
            title: input.title,
            custom_schema_spec: TENANT_FRAGMENT,
            custom_fields: customFields,
          })
        );
      } catch (error) {
        if (!(error instanceof DevRevApiError) || !error.isConflict)
          throw error;
      }
      const existingId = await this.findCustomObjectId(
        input.leafType,
        input.externalId
      );
      if (!existingId) {
        throw new DevRevApiError(
          `${input.leafType}: unique_key exists but no record has external_id ${input.externalId}`,
          "custom-objects.list",
          null,
          false,
          null,
          null,
          null
        );
      }
      return update(existingId);
    });
  }

  /**
   * The learner's Rev User (D: Rev User = the learner). Found by
   * external_ref = userId, or created with display_name = userId and the
   * revu profile fields; no email or rev_org. An update reads the Rev User
   * first and sends only the custom fields that changed.
   */
  async upsertRevUser(userId: string, fields: FieldMap): Promise<SyncedRecord> {
    const row = await this.findOrNewRow(
      DevRevLeafType.REV_USER,
      revUserKeys(userId).externalId,
      userId,
      null
    );
    const customFields = toCustomFields(fields);
    const hash = payloadHash({ customFields });
    if (this.isUnchanged(row, hash)) return { row, devrevId: row.devrevId! };

    return this.recording(row, hash, async () => {
      let id = row.devrevId ?? (await this.findRevUserId(userId));
      let current: Record<string, any> | null = null;
      if (id) {
        try {
          current = customFieldsOf(
            await this.client.post("rev-users.get", { id })
          );
        } catch (error) {
          // Deleted in DevRev by hand: create it again.
          if (!(error instanceof DevRevApiError) || !error.isNotFound)
            throw error;
          id = undefined;
        }
      }
      if (!id) {
        return idOf(
          await this.client.post(
            "rev-users.create",
            buildRevUserCreate(userId, customFields)
          )
        );
      }
      const changed = changedFields(customFields, current);
      if (Object.keys(changed).length > 0) {
        await this.client.post("rev-users.update", {
          id,
          custom_schema_spec: TENANT_FRAGMENT,
          custom_fields: changed,
        });
      }
      return id;
    });
  }

  /**
   * DevRev ID of a learner's Rev User, for a child record: the stored row,
   * then a lookup by external_ref, then (if allowed) a create with key
   * fields only.
   */
  async resolveRevUser(userId: string): Promise<string> {
    const row = await this.findRow(DevRevLeafType.REV_USER, userId);
    if (row?.devrevId) return row.devrevId;

    const found = await this.findRevUserId(userId);
    if (found) {
      await this.rememberId(row, DevRevLeafType.REV_USER, userId, userId, null, found);
      return found;
    }
    if (!this.config.createParents) {
      throw new ParentMissingError(DevRevLeafType.REV_USER, userId);
    }
    const created = requireId(
      await this.client.post("rev-users.create", {
        display_name: userId,
        external_ref: userId,
      }),
      `rev_user ${userId}`
    );
    await this.rememberId(row, DevRevLeafType.REV_USER, userId, userId, null, created);
    this.logger.log(`rev_user ${userId}: created with key fields only`);
    return created;
  }

  /**
   * DevRev ID of a cohort's aspire_cohort record, for an enrollment: the
   * stored row, then a lookup by tnt__external_id, then (if allowed) a
   * create with key fields only, followed up by a full cohort sync.
   */
  async resolveCohort(cohortId: string, title: string): Promise<string> {
    const keys = cohortKeys(cohortId);
    const row = await this.findRow(DevRevLeafType.ASPIRE_COHORT, keys.externalId);
    if (row?.devrevId) return row.devrevId;

    const found = await this.findCustomObjectId(
      DevRevLeafType.ASPIRE_COHORT,
      keys.externalId
    );
    if (found) {
      await this.rememberId(row, DevRevLeafType.ASPIRE_COHORT, keys.externalId, NO_USER_ID, cohortId, found);
      return found;
    }
    if (!this.config.createParents) {
      throw new ParentMissingError(DevRevLeafType.ASPIRE_COHORT, cohortId);
    }

    let created: string;
    try {
      created = requireId(
        await this.client.post("custom-objects.create", {
          leaf_type: DevRevLeafType.ASPIRE_COHORT,
          unique_key: keys.uniqueKey,
          title,
          custom_schema_spec: TENANT_FRAGMENT,
          custom_fields: toCustomFields(cohortKeyFields(cohortId)),
        }),
        `aspire_cohort ${cohortId}`
      );
    } catch (error) {
      // Created by another job in the meantime.
      if (!(error instanceof DevRevApiError) || !error.isConflict) throw error;
      const existing = await this.findCustomObjectId(
        DevRevLeafType.ASPIRE_COHORT,
        keys.externalId
      );
      if (!existing) throw error;
      created = existing;
    }
    await this.rememberId(row, DevRevLeafType.ASPIRE_COHORT, keys.externalId, NO_USER_ID, cohortId, created);
    this.logger.log(`aspire_cohort ${cohortId}: created with key fields only`);
    this.onCohortStubCreated(cohortId);
    return created;
  }

  /** Records that a child could not be written yet (its parent is missing). */
  async markWaiting(
    leafType: DevRevLeafType,
    externalId: string,
    userId: string,
    cohortId: string | null,
    reason: string
  ): Promise<void> {
    const row = await this.findOrNewRow(leafType, externalId, userId, cohortId);
    row.status = DevRevSyncStatus.FAILED;
    row.attempts = (row.attempts ?? 0) + 1;
    row.lastError = reason.slice(0, 2000);
    await this.syncRepository.save(row);
  }

  /** Mark these learners' records so the next sync re-sends them in full. */
  async markForResync(userIds: string[]): Promise<number> {
    if (userIds.length === 0) return 0;
    const result = await this.syncRepository.update(
      { userId: In(userIds) },
      { payloadHash: null, status: DevRevSyncStatus.PENDING }
    );
    return result.affected ?? 0;
  }

  /** Mark one cohort's aspire_cohort record so the next sync re-sends it in full. */
  async markCohortForResync(cohortId: string): Promise<void> {
    await this.syncRepository.update(
      {
        leafType: DevRevLeafType.ASPIRE_COHORT,
        externalId: cohortKeys(cohortId).externalId,
      },
      { payloadHash: null, status: DevRevSyncStatus.PENDING }
    );
  }

  /**
   * Learners with a FAILED record (one retrying can fix) still within
   * AUTO_RETRY_ROUNDS. REJECTED records and those past the limit need a resync.
   */
  async userIdsToRetry(): Promise<string[]> {
    const rows = await this.syncRepository.find({
      select: ["userId"],
      where: {
        status: DevRevSyncStatus.FAILED,
        userId: Not(NO_USER_ID),
        attempts: LessThan(this.config.maxAttempts * (1 + AUTO_RETRY_ROUNDS)),
      },
    });
    return [...new Set(rows.map((r) => r.userId))];
  }

  /** Cohorts whose aspire_cohort record is FAILED, within AUTO_RETRY_ROUNDS. */
  async cohortIdsToRetry(): Promise<string[]> {
    const rows = await this.syncRepository.find({
      select: ["cohortId"],
      where: {
        leafType: DevRevLeafType.ASPIRE_COHORT,
        status: DevRevSyncStatus.FAILED,
        attempts: LessThan(this.config.maxAttempts * (1 + AUTO_RETRY_ROUNDS)),
      },
    });
    return [...new Set(rows.map((r) => r.cohortId).filter(Boolean))];
  }

  /**
   * The custom fields to send on an update: all of them, except a guarded
   * field whose current DevRev value it may not replace.
   */
  private async withGuard(
    id: string,
    customFields: Record<string, any>,
    guarded: CustomObjectUpsert["guarded"]
  ): Promise<Record<string, any>> {
    if (!guarded) return customFields;
    const key = `tnt__${guarded.field}`;
    if (!(key in customFields)) return customFields;
    const current = customFieldsOf(
      await this.client.post("custom-objects.get", { id })
    )[key];
    if (guarded.replaces.includes(current)) return customFields;
    const { [key]: _kept, ...rest } = customFields;
    return rest;
  }

  private async findRevUserId(userId: string): Promise<string | undefined> {
    const list = await this.client.post("rev-users.list", {
      external_ref: [userId],
    });
    return idOf(firstArray(list)[0]);
  }

  private async findCustomObjectId(
    leafType: DevRevLeafType,
    externalId: string
  ): Promise<string | undefined> {
    const list = await this.client.post("custom-objects.list", {
      leaf_type: leafType,
      filter: ["eq", "$custom_fields.tnt__external_id", externalId],
    });
    return idOf(firstArray(list)[0]);
  }

  /** Stores a parent's DevRev ID found or created outside a full sync. */
  private async rememberId(
    row: DevRevSync | null,
    leafType: DevRevLeafType,
    externalId: string,
    userId: string,
    cohortId: string | null,
    devrevId: string
  ): Promise<void> {
    if (this.config.dryRun) return;
    const target =
      row ?? (await this.findOrNewRow(leafType, externalId, userId, cohortId));
    // payloadHash stays empty, so the parent's own sync still sends its fields.
    target.devrevId = devrevId;
    await this.syncRepository.save(target);
  }

  private findRow(
    leafType: DevRevLeafType,
    externalId: string
  ): Promise<DevRevSync | null> {
    return this.syncRepository.findOne({ where: { leafType, externalId } });
  }

  private async findOrNewRow(
    leafType: DevRevLeafType,
    externalId: string,
    userId: string,
    cohortId: string | null
  ): Promise<DevRevSync> {
    const existing = await this.findRow(leafType, externalId);
    if (existing) {
      existing.cohortId = cohortId ?? existing.cohortId;
      return existing;
    }
    return this.syncRepository.create({
      leafType,
      externalId,
      userId,
      cohortId,
      status: DevRevSyncStatus.PENDING,
      attempts: 0,
      linked: false,
    });
  }

  private isUnchanged(row: DevRevSync, hash: string): boolean {
    return (
      !this.config.dryRun &&
      !!row.devrevId &&
      row.payloadHash === hash &&
      row.status === DevRevSyncStatus.SYNCED
    );
  }

  /**
   * Runs one write and records the outcome on the row. In dry-run mode the
   * placeholder ID is returned but not stored, so a later real run creates
   * the record properly.
   */
  private async recording(
    row: DevRevSync,
    hash: string,
    write: () => Promise<string | undefined>
  ): Promise<SyncedRecord> {
    try {
      const id = await write();
      if (!id)
        throw new Error(
          `DevRev returned no id for ${row.leafType} ${row.externalId}`
        );
      if (this.config.dryRun) {
        row.status = DevRevSyncStatus.DRY_RUN;
      } else {
        row.devrevId = id;
        row.payloadHash = hash;
        row.status = DevRevSyncStatus.SYNCED;
        row.lastSyncedAt = new Date();
      }
      row.attempts = 0;
      row.lastError = null;
      return { row: await this.syncRepository.save(row), devrevId: id };
    } catch (error) {
      // Database and unexpected errors are worth another try; DevRev says
      // for its own (schema errors and other 4xx are not).
      const retryable =
        error instanceof DevRevApiError ? error.retryable : true;
      row.status = retryable
        ? DevRevSyncStatus.FAILED
        : DevRevSyncStatus.REJECTED;
      // Waiting out a rate limit is not a failed attempt.
      if (!(error instanceof DevRevApiError && error.isRateLimited)) {
        row.attempts = (row.attempts ?? 0) + 1;
      }
      row.lastError =
        (error as Error).message?.slice(0, 2000) ?? "unknown error";
      await this.syncRepository.save(row);
      throw error;
    }
  }
}
