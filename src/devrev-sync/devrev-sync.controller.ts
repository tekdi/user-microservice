import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Post,
  Query,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";
import { ApiBasicAuth, ApiTags } from "@nestjs/swagger";
import { InjectRepository } from "@nestjs/typeorm";
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from "class-validator";
import { Response } from "express";
import { Repository } from "typeorm";
import { MemberStatus } from "../cohortMembers/entities/cohort-member.entity";
import { JwtAuthGuard } from "../common/guards/keycloak.guard";
import APIResponse from "../common/responses/response";
import { DevRevRecordService } from "./devrev-record.service";
import { DevRevSyncQueue } from "./devrev-sync.queue";
import { DevRevSync, DevRevSyncStatus } from "./entities/devrev-sync.entity";
import { LearnerSourceLoader } from "./learner-source.loader";

export class DevRevResyncDto {
  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @IsUUID()
  cohortId?: string;
}

/** Most userIds one backfill call takes (the JSON body limit is 100 KB). */
export const BACKFILL_MAX_USER_IDS = 1000;

/**
 * Who to backfill: a cohort's members (optionally narrowed by status,
 * autoTags and userIds), or a list of userIds (optionally narrowed by
 * autoTags). At least one of cohortId and userIds is required.
 */
export class DevRevBackfillDto {
  @IsOptional()
  @IsUUID()
  cohortId?: string;

  /** Only these users. Without cohortId, their own records are synced. */
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(BACKFILL_MAX_USER_IDS)
  @IsUUID("all", { each: true })
  userIds?: string[];

  /** Only users with any of these Users.auto_tags, e.g. ["completed_alumni"]. */
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  autoTags?: string[];

  /** Count the learners that would be queued, and queue nothing. */
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;

  /**
   * Only members with one of these CohortMembers statuses, e.g.
   * ["shortlisted"]. Left out: every member of the cohort. Needs cohortId.
   */
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsIn(Object.values(MemberStatus), { each: true })
  status?: MemberStatus[];
}

const API = {
  RESYNC: "api.devrev-sync.resync",
  BACKFILL: "api.devrev-sync.backfill",
  STATUS: "api.devrev-sync.status",
  RETRY: "api.devrev-sync.retry-failed",
};

/**
 * Admin endpoints for the DevRev sync: re-sync or backfill learners and
 * cohorts, and see sync state. All need a JWT; every endpoint answers 409
 * while sync is off.
 */
@ApiTags("DevRev Sync")
@Controller("devrev-sync")
@UsePipes(new ValidationPipe({ whitelist: true }))
export class DevRevSyncController {
  constructor(
    private readonly queue: DevRevSyncQueue,
    private readonly records: DevRevRecordService,
    private readonly loader: LearnerSourceLoader,
    @InjectRepository(DevRevSync)
    private readonly syncRepository: Repository<DevRevSync>
  ) {}

  /**
   * Re-send one learner or a whole cohort in full, ignoring the "unchanged"
   * check. Use after fixing data or a DevRev schema problem; also the backfill
   * entry point for a cohort.
   */
  @Post("resync")
  @UseGuards(JwtAuthGuard)
  @ApiBasicAuth("access-token")
  async resync(@Body() body: DevRevResyncDto, @Res() res: Response) {
    if (!this.queue.isRunning) return this.disabled(res, API.RESYNC);
    if (!body.userId && !body.cohortId) {
      return APIResponse.error(
        res,
        API.RESYNC,
        "BAD_REQUEST",
        "userId or cohortId is required",
        HttpStatus.BAD_REQUEST
      );
    }

    if (!body.userId) {
      // The cohort record first, so enrollments find their parent.
      await this.records.markCohortForResync(body.cohortId);
      await this.queue.enqueueCohorts([body.cohortId]);
    }
    const userIds = body.userId
      ? [body.userId]
      : await this.loader.userIdsInCohort(body.cohortId);
    await this.records.markForResync(userIds);
    const queued = await this.queue.enqueueLearners(userIds);
    return APIResponse.success(
      res,
      API.RESYNC,
      { queued },
      HttpStatus.OK,
      `Queued ${queued} learner(s) for DevRev sync`
    );
  }

  /**
   * Queue learners: a cohort's members, or a list of users, narrowed by
   * member status (with cohortId) and auto tags. Unlike resync, payload
   * hashes are kept, so a repeated backfill only sends records that changed.
   * dryRun counts the learners without queueing. The cohort's own record is
   * queued only when cohortId is given. Run cohort by cohort, oldest first.
   */
  @Post("backfill")
  @UseGuards(JwtAuthGuard)
  @ApiBasicAuth("access-token")
  async backfill(@Body() body: DevRevBackfillDto, @Res() res: Response) {
    if (!this.queue.isRunning) return this.disabled(res, API.BACKFILL);
    const problem =
      !body.cohortId && !body.userIds?.length
        ? "cohortId or userIds is required"
        : !body.cohortId && body.status?.length
        ? "status filters cohort members, so it needs cohortId"
        : null;
    if (problem) {
      return APIResponse.error(
        res,
        API.BACKFILL,
        "BAD_REQUEST",
        problem,
        HttpStatus.BAD_REQUEST
      );
    }

    const userIds = await this.loader.userIdsForBackfill({
      cohortId: body.cohortId,
      statuses: body.status,
      autoTags: body.autoTags,
      userIds: body.userIds,
    });
    if (!body.dryRun && body.cohortId) {
      await this.queue.enqueueCohorts([body.cohortId]);
    }
    const queued = body.dryRun ? 0 : await this.queue.enqueueLearners(userIds);
    return APIResponse.success(
      res,
      API.BACKFILL,
      {
        learners: userIds.length,
        queued,
        dryRun: !!body.dryRun,
        ...(body.status?.length ? { status: body.status } : {}),
        ...(body.autoTags?.length ? { autoTags: body.autoTags } : {}),
        ...(body.userIds?.length ? { userIdsGiven: body.userIds.length } : {}),
      },
      HttpStatus.OK,
      body.dryRun
        ? `${userIds.length} learner(s) would be queued for DevRev sync`
        : `Queued ${queued} learner(s) for DevRev sync`
    );
  }

  /** Counts by record type and status, queue counts, and the latest 50 FAILED or REJECTED records. */
  @Get("status")
  @UseGuards(JwtAuthGuard)
  @ApiBasicAuth("access-token")
  async status(
    @Query("cohortId") cohortId: string | undefined,
    @Res() res: Response
  ) {
    const counts = this.syncRepository
      .createQueryBuilder("s")
      .select("s.leafType", "leafType")
      .addSelect("s.status", "status")
      .addSelect("COUNT(*)::int", "count")
      .groupBy("s.leafType")
      .addGroupBy("s.status");
    const failures = this.syncRepository
      .createQueryBuilder("s")
      .select([
        "s.leafType",
        "s.externalId",
        "s.userId",
        "s.cohortId",
        "s.status",
        "s.attempts",
        "s.lastError",
        "s.updatedAt",
      ])
      .where("s.status IN (:...failed)", {
        failed: [DevRevSyncStatus.FAILED, DevRevSyncStatus.REJECTED],
      })
      .orderBy("s.updatedAt", "DESC")
      .limit(50);
    if (cohortId) {
      counts.where("s.cohortId = :cohortId", { cohortId });
      failures.andWhere("s.cohortId = :cohortId", { cohortId });
    }

    const [records, recentFailures, queue] = await Promise.all([
      counts.getRawMany(),
      failures.getMany(),
      this.queue.jobCounts(),
    ]);
    return APIResponse.success(
      res,
      API.STATUS,
      { running: this.queue.isRunning, queue, records, recentFailures },
      HttpStatus.OK,
      "DevRev sync status"
    );
  }

  /**
   * Re-queue cohorts and learners with a FAILED record (see
   * DevRevRecordService.userIdsToRetry). REJECTED records (schema errors and
   * other 4xx) are left for a resync after the fix. Meant for the external
   * scheduler, e.g. every 15 minutes, which must send a JWT.
   */
  @Post("cron/retry-failed")
  @UseGuards(JwtAuthGuard)
  @ApiBasicAuth("access-token")
  async retryFailed(@Res() res: Response) {
    if (!this.queue.isRunning) return this.disabled(res, API.RETRY);
    const cohorts = await this.queue.enqueueCohorts(
      await this.records.cohortIdsToRetry()
    );
    const queued = await this.queue.enqueueLearners(
      await this.records.userIdsToRetry()
    );
    return APIResponse.success(
      res,
      API.RETRY,
      { queued, cohorts },
      HttpStatus.OK,
      `Queued ${queued} learner(s) and ${cohorts} cohort(s) with failed records`
    );
  }

  private disabled(res: Response, apiId: string) {
    return APIResponse.error(
      res,
      apiId,
      "CONFLICT",
      "DevRev sync is not running (DEVREV_SYNC_ENABLED is off or the DevRev token is empty)",
      HttpStatus.CONFLICT
    );
  }
}
