import { Injectable, Logger } from "@nestjs/common";
import { DevRevApiError } from "./devrev.client";
import { enrollmentKeys, pathwayKeys } from "./devrev-keys";
import {
  DevRevRecordService,
  ParentMissingError,
} from "./devrev-record.service";
import { DevRevSyncConfig } from "./devrev-sync.config";
import { DevRevLeafType } from "./entities/devrev-sync.entity";
import {
  SHORTLIST_REPLACES,
  buildAlpEnrollment,
  buildElpPathway,
  buildRevUserProfile,
  enrollmentStatusFields,
  enrollmentTitle,
  pathwayTitle,
} from "./learner-payloads";
import { LearnerSourceLoader } from "./learner-source.loader";

export interface LearnerSyncResult {
  userId: string;
  outcome: "synced" | "skipped";
  reason?: string;
  enrollments: number;
  pathways: number;
}

/**
 * Error thrown after a partial sync so the job is retried. `retryable` is
 * false only when every failure was one retrying can't fix (schema errors,
 * other 4xx). `rateLimitedMs` is set when DevRev answered 429: the job then
 * waits that long without using up an attempt.
 */
export class LearnerSyncError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly retryAfterMs: number | null,
    readonly rateLimitedMs: number | null = null
  ) {
    super(message);
    this.name = "LearnerSyncError";
  }
}

/**
 * Syncs one learner: the Rev User (the learner), then each ALP enrollment
 * and ELP pathway, each carrying the DevRev IDs of its parents (rev_user,
 * aspire_cohort). A child is never written without its references. Reads
 * current state every time, so repeated or late jobs converge on the same
 * result.
 */
@Injectable()
export class LearnerSyncService {
  private readonly logger = new Logger("DevRevSync");

  constructor(
    private readonly config: DevRevSyncConfig,
    private readonly loader: LearnerSourceLoader,
    private readonly records: DevRevRecordService
  ) {}

  async syncLearner(userId: string): Promise<LearnerSyncResult> {
    const skipped = (reason: string): LearnerSyncResult => ({
      userId,
      outcome: "skipped",
      reason,
      enrollments: 0,
      pathways: 0,
    });

    if (!this.config.canRun) return skipped("sync disabled");

    const snapshot = await this.loader.load(userId);
    if (!snapshot) return skipped("user not found");
    if (!snapshot.isStudent) return skipped("not a student");
    if (
      this.config.cohortAllowlist.size > 0 &&
      snapshot.enrollments.length === 0
    ) {
      return skipped("no membership in an allowed cohort");
    }

    const { learner, enrollments, pathways } = snapshot;
    const warn = (record: string) => (field: string, value: string) =>
      this.logger.warn(
        `learner ${userId}: ${record} ${field} "${value}" has no DevRev value; left out`
      );

    // The Rev User comes first: every other record references it.
    let revUserId: string;
    try {
      revUserId = this.config.syncRevUsers
        ? (
            await this.records.upsertRevUser(
              userId,
              buildRevUserProfile(learner, warn("revu"))
            )
          ).devrevId
        : await this.records.resolveRevUser(userId);
    } catch (error) {
      throw this.combine(userId, [error]);
    }

    const failures: unknown[] = [];

    if (this.config.syncAlpEnrollment) {
      for (const enrollment of enrollments) {
        const keys = enrollmentKeys(userId, enrollment.cohortId);
        try {
          const cohortDevrevId = await this.records.resolveCohort(
            enrollment.cohortId,
            enrollment.cohortName
          );
          const { guardLifecycle } = enrollmentStatusFields(enrollment.status);
          await this.records.upsertCustomObject({
            leafType: DevRevLeafType.ALP_ENROLLMENT,
            uniqueKey: keys.uniqueKey,
            externalId: keys.externalId,
            title: enrollmentTitle(userId, enrollment),
            fields: buildAlpEnrollment(
              learner,
              enrollment,
              { revUserId, cohortId: cohortDevrevId },
              warn(`alp_enrollment ${enrollment.cohortId}`)
            ),
            userId,
            cohortId: enrollment.cohortId,
            guarded: guardLifecycle
              ? { field: "lifecycle_stage", replaces: SHORTLIST_REPLACES }
              : undefined,
          });
        } catch (error) {
          await this.noteWaiting(
            error,
            DevRevLeafType.ALP_ENROLLMENT,
            keys.externalId,
            userId,
            enrollment.cohortId
          );
          failures.push(error);
        }
      }
    }

    if (this.config.syncElpPathway) {
      for (const pathway of pathways) {
        const keys = pathwayKeys(userId, pathway.pathwayKey);
        try {
          await this.records.upsertCustomObject({
            leafType: DevRevLeafType.ELP_PATHWAY,
            uniqueKey: keys.uniqueKey,
            externalId: keys.externalId,
            title: pathwayTitle(userId, pathway),
            fields: buildElpPathway(
              learner,
              pathway,
              { revUserId },
              warn(`elp_pathway ${pathway.pathwayKey}`)
            ),
            userId,
          });
        } catch (error) {
          failures.push(error);
        }
      }
    }

    if (failures.length > 0) throw this.combine(userId, failures);

    const counts = {
      enrollments: this.config.syncAlpEnrollment ? enrollments.length : 0,
      pathways: this.config.syncElpPathway ? pathways.length : 0,
    };
    this.logger.log(
      `learner ${userId} synced: rev_user=${
        this.config.syncRevUsers ? "yes" : "resolved"
      }, enrollments=${counts.enrollments}, pathways=${counts.pathways}`
    );
    return { userId, outcome: "synced", ...counts };
  }

  /** A child whose parent is missing gets a row saying so, for /status and retry-failed. */
  private async noteWaiting(
    error: unknown,
    leafType: DevRevLeafType,
    externalId: string,
    userId: string,
    cohortId: string | null
  ): Promise<void> {
    if (!(error instanceof ParentMissingError)) return;
    await this.records.markWaiting(
      leafType,
      externalId,
      userId,
      cohortId,
      `waiting for parent: ${error.message}`
    );
  }

  private combine(userId: string, failures: unknown[]): LearnerSyncError {
    const apiErrors = failures.filter(
      (f): f is DevRevApiError => f instanceof DevRevApiError
    );
    const retryable =
      apiErrors.length < failures.length || apiErrors.some((e) => e.retryable);
    const retryAfterMs = apiErrors.reduce<number | null>(
      (max, e) =>
        e.retryAfterMs && e.retryAfterMs > (max ?? 0) ? e.retryAfterMs : max,
      null
    );
    const rateLimited = apiErrors.some((e) => e.isRateLimited);
    const messages = failures.map((f) => (f as Error)?.message ?? String(f));
    return new LearnerSyncError(
      `learner ${userId}: ${failures.length} record(s) failed: ${messages.join(
        "; "
      )}`,
      retryable,
      retryAfterMs,
      rateLimited ? retryAfterMs : null
    );
  }
}
