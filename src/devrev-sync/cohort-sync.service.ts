import { Injectable, Logger } from "@nestjs/common";
import {
  buildAspireCohort,
  cohortTitle,
} from "./cohort-payloads";
import { cohortKeys } from "./devrev-keys";
import { DevRevRecordService } from "./devrev-record.service";
import { DevRevSyncConfig } from "./devrev-sync.config";
import { DevRevLeafType, NO_USER_ID } from "./entities/devrev-sync.entity";
import { LearnerSourceLoader } from "./learner-source.loader";

export interface CohortSyncResult {
  cohortId: string;
  outcome: "synced" | "skipped";
  reason?: string;
}

/**
 * Syncs one cohort's aspire_cohort record. Only top-level cohorts are
 * synced: child cohorts (batches) are not intakes and have no enrollments.
 */
@Injectable()
export class CohortSyncService {
  private readonly logger = new Logger("DevRevSync");

  constructor(
    private readonly config: DevRevSyncConfig,
    private readonly loader: LearnerSourceLoader,
    private readonly records: DevRevRecordService
  ) {}

  async syncCohort(cohortId: string): Promise<CohortSyncResult> {
    const skipped = (reason: string): CohortSyncResult => ({
      cohortId,
      outcome: "skipped",
      reason,
    });
    if (!this.config.canRun) return skipped("sync disabled");
    if (!this.config.syncAspireCohort) return skipped("aspire_cohort sync is off");
    if (!this.config.isCohortAllowed(cohortId))
      return skipped("cohort not in the allowlist");

    const cohort = await this.loader.loadCohort(cohortId);
    if (!cohort) return skipped("cohort not found");
    if (cohort.parentId) return skipped("not a top-level cohort");

    const keys = cohortKeys(cohortId);
    await this.records.upsertCustomObject({
      leafType: DevRevLeafType.ASPIRE_COHORT,
      uniqueKey: keys.uniqueKey,
      externalId: keys.externalId,
      title: cohortTitle(cohort),
      fields: buildAspireCohort(cohort, (field, value) =>
        this.logger.warn(
          `cohort ${cohortId}: aspire_cohort ${field} "${value}" has no DevRev value; left out`
        )
      ),
      userId: NO_USER_ID,
      cohortId,
    });
    this.logger.log(`cohort ${cohortId} synced`);
    return { cohortId, outcome: "synced" };
  }
}
