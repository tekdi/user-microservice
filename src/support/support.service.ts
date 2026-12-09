import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { DataSource } from 'typeorm';
import { isUniqueViolation, rowsOf } from '../masters/masters.util';
import { RedeemSupportCodeDto, StartSupportSessionDto, SupportSessionListDto } from './dto/support.dto';
import { SupportKeycloakService } from './support-keycloak.service';
import {
  SUPPORT_DEFAULT_SESSION_MINUTES,
  SUPPORT_FORBIDDEN_TARGET_ROLE_TYPE,
  SUPPORT_HANDOFF_SECONDS,
  SUPPORT_MAX_LIVE_PER_ADMIN,
  SUPPORT_MAX_STARTS_PER_HOUR,
  SUPPORT_MESSAGES,
  SUPPORT_PRIVILEGE_CODE,
  SUPPORT_REDEEM_MAX_PER_MINUTE,
} from './support.constants';

export interface SupportCaller {
  userId: string;
  tenantId: string;
  ip?: string;
  userAgent?: string;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/**
 * Support sign-in: an admin with the support.access privilege signs in as another user for a short, logged,
 * read-only session (sql/032). Flow: start (creates a pending session and a one-time code) -> the learner app
 * redeems the code (token exchange, session opens) -> the middleware recognises the token's session id, refuses writes
 * and logs each request -> end / expiry.
 */
@Injectable()
export class SupportService {
  /** Redeem attempts per ip in the current minute (a 256-bit code can't be guessed; this stops abuse of the open route) */
  private readonly redeemAttempts = new Map<string, { minute: number; count: number }>();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly keycloak: SupportKeycloakService
  ) {}

  get enabled(): boolean {
    return this.configService.get('SUPPORT_SIGNIN_ENABLED') === 'true';
  }

  get sessionMinutes(): number {
    const minutes = Number(this.configService.get('SUPPORT_SESSION_MINUTES'));
    return Number.isFinite(minutes) && minutes >= 1 && minutes <= 120 ? minutes : SUPPORT_DEFAULT_SESSION_MINUTES;
  }

  private requireEnabled() {
    if (!this.enabled) throw new NotFoundException(SUPPORT_MESSAGES.DISABLED);
  }

  /** Marks sessions past their time as expired and ends their Keycloak sessions (best effort) */
  async sweepExpired(): Promise<void> {
    const rows = rowsOf<{ keycloakSid: string | null }>(
      await this.dataSource.query(
        `UPDATE public."SupportSessions"
            SET "status" = 'expired', "endedAt" = now()
          WHERE ("status" = 'open' AND "expiresAt" < now())
             OR ("status" = 'pending' AND "codeExpiresAt" < now())
        RETURNING "keycloakSid"`
      )
    );
    rows.forEach((row) => row.keycloakSid && this.keycloak.endSession(row.keycloakSid).catch(() => undefined));
  }

  /** Whether the user holds support.access through any role in the tenant */
  async hasSupportPrivilege(userId: string, tenantId: string): Promise<boolean> {
    const rows = await this.dataSource.query(
      `SELECT 1
         FROM public."UserRolesMapping" urm
         JOIN public."RolePrivilegesMapping" rpm ON rpm."roleId" = urm."roleId" AND rpm."tenantId" = urm."tenantId"
         JOIN public."Privileges" p ON p."privilegeId" = rpm."privilegeId"
        WHERE urm."userId" = $1 AND urm."tenantId" = $2 AND p."code" = $3
        LIMIT 1`,
      [userId, tenantId, SUPPORT_PRIVILEGE_CODE]
    );
    return rows.length > 0;
  }

  private async requireSupportAdmin(caller: SupportCaller) {
    this.requireEnabled();
    if (!(await this.hasSupportPrivilege(caller.userId, caller.tenantId))) {
      throw new ForbiddenException(SUPPORT_MESSAGES.NOT_ALLOWED);
    }
  }

  async start(caller: SupportCaller, dto: StartSupportSessionDto) {
    await this.requireSupportAdmin(caller);
    if (dto.userId === caller.userId) throw new BadRequestException(SUPPORT_MESSAGES.TARGET_IS_SELF);
    await this.sweepExpired();

    const target = rowsOf<{ userId: string; status: string; roleTypes: string[] | null }>(
      await this.dataSource.query(
        `SELECT u."userId", u."status",
                (SELECT array_agg(r."roleType")
                   FROM public."UserRolesMapping" urm
                   JOIN public."Roles" r ON r."roleId" = urm."roleId"
                  WHERE urm."userId" = u."userId" AND urm."tenantId" = $2) AS "roleTypes"
           FROM public."Users" u
           JOIN public."UserTenantMapping" utm ON utm."userId" = u."userId" AND utm."tenantId" = $2
          WHERE u."userId" = $1`,
        [dto.userId, caller.tenantId]
      )
    )[0];
    if (!target) throw new NotFoundException(SUPPORT_MESSAGES.TARGET_NOT_FOUND);
    if (target.status !== 'active') throw new BadRequestException(SUPPORT_MESSAGES.TARGET_INACTIVE);
    if ((target.roleTypes || []).includes(SUPPORT_FORBIDDEN_TARGET_ROLE_TYPE)) {
      throw new ForbiddenException(SUPPORT_MESSAGES.TARGET_IS_ADMIN);
    }

    const counts = rowsOf<{ live: number; lastHour: number }>(
      await this.dataSource.query(
        `SELECT COUNT(*) FILTER (WHERE "status" IN ('pending', 'open'))::int AS "live",
                COUNT(*) FILTER (WHERE "createdAt" > now() - interval '1 hour')::int AS "lastHour"
           FROM public."SupportSessions" WHERE "adminUserId" = $1`,
        [caller.userId]
      )
    )[0];
    if (counts.live >= SUPPORT_MAX_LIVE_PER_ADMIN) throw new HttpException(SUPPORT_MESSAGES.TOO_MANY_OPEN, HttpStatus.TOO_MANY_REQUESTS);
    if (counts.lastHour >= SUPPORT_MAX_STARTS_PER_HOUR) throw new HttpException(SUPPORT_MESSAGES.TOO_MANY_STARTS, HttpStatus.TOO_MANY_REQUESTS);

    // 256 random bits, URL safe. Only its hash is stored.
    const code = randomBytes(32).toString('base64url');
    try {
      const created = rowsOf<{ sessionId: string }>(
        await this.dataSource.query(
          `INSERT INTO public."SupportSessions"
             ("tenantId", "adminUserId", "targetUserId", "reason", "ticketRef", "handoffCodeHash", "codeExpiresAt", "adminIp", "userAgent")
           VALUES ($1, $2, $3, $4, $5, $6, now() + ($7 || ' seconds')::interval, $8, $9)
           RETURNING "sessionId"`,
          [
            caller.tenantId,
            caller.userId,
            dto.userId,
            dto.reason,
            dto.ticketRef,
            sha256(code),
            String(SUPPORT_HANDOFF_SECONDS),
            (caller.ip || '').slice(0, 64) || null,
            (caller.userAgent || '').slice(0, 300) || null,
          ]
        )
      )[0];
      return { sessionId: created.sessionId, code, codeExpiresInSeconds: SUPPORT_HANDOFF_SECONDS };
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(SUPPORT_MESSAGES.TARGET_BUSY);
      throw error;
    }
  }

  /** Public route: trades the one-time code for the user's access token and opens the session. */
  async redeem(dto: RedeemSupportCodeDto, ip?: string) {
    this.requireEnabled();
    this.limitRedeem(ip || 'unknown');
    await this.sweepExpired();

    // The UPDATE is the one-time guarantee: only one caller can move a session from pending to open
    const session = rowsOf<{ sessionId: string; targetUserId: string; adminUserId: string }>(
      await this.dataSource.query(
        `UPDATE public."SupportSessions"
            SET "status" = 'open', "handoffCodeHash" = NULL, "redeemedAt" = now(),
                "expiresAt" = now() + ($2 || ' minutes')::interval
          WHERE "handoffCodeHash" = $1 AND "status" = 'pending' AND "codeExpiresAt" > now()
        RETURNING "sessionId", "targetUserId", "adminUserId"`,
        [sha256(dto.code), String(this.sessionMinutes)]
      )
    )[0];
    if (!session) throw new ForbiddenException(SUPPORT_MESSAGES.CODE_INVALID);

    try {
      const token = await this.keycloak.exchangeForUser(session.targetUserId);
      const updated = rowsOf<{ expiresAt: string }>(
        await this.dataSource.query(
          `UPDATE public."SupportSessions" SET "keycloakSid" = $2 WHERE "sessionId" = $1 RETURNING "expiresAt"`,
          [session.sessionId, token.sid]
        )
      )[0];
      return {
        accessToken: token.accessToken,
        sessionId: session.sessionId,
        targetUserId: session.targetUserId,
        expiresAt: updated.expiresAt,
        expiresInSeconds: this.sessionMinutes * 60,
      };
    } catch (error) {
      // No token was handed out: close the session so the target is not left "busy"
      await this.dataSource.query(
        `UPDATE public."SupportSessions" SET "status" = 'ended', "endedAt" = now() WHERE "sessionId" = $1`,
        [session.sessionId]
      );
      throw new HttpException(SUPPORT_MESSAGES.TOKEN_FAILED, HttpStatus.BAD_GATEWAY);
    }
  }

  private limitRedeem(ip: string) {
    const minute = Math.floor(Date.now() / 60000);
    const entry = this.redeemAttempts.get(ip);
    if (!entry || entry.minute !== minute) {
      this.redeemAttempts.set(ip, { minute, count: 1 });
    } else if (++entry.count > SUPPORT_REDEEM_MAX_PER_MINUTE) {
      throw new HttpException(SUPPORT_MESSAGES.CODE_INVALID, HttpStatus.TOO_MANY_REQUESTS);
    }
    if (this.redeemAttempts.size > 5000) this.redeemAttempts.clear();
  }

  /** Ends a session. `byAdmin` ends any session of the tenant; otherwise the caller's own token session. */
  private async end(whereSql: string, params: unknown[], endedBy: string) {
    const ended = rowsOf<{ sessionId: string; keycloakSid: string | null }>(
      await this.dataSource.query(
        `UPDATE public."SupportSessions"
            SET "status" = 'ended', "endedAt" = now(), "endedBy" = $1, "handoffCodeHash" = NULL
          WHERE ${whereSql} AND "status" IN ('pending', 'open')
        RETURNING "sessionId", "keycloakSid"`,
        [endedBy, ...params]
      )
    )[0];
    if (!ended) throw new NotFoundException(SUPPORT_MESSAGES.SESSION_NOT_FOUND);
    if (ended.keycloakSid) await this.keycloak.endSession(ended.keycloakSid).catch(() => undefined);
    return { sessionId: ended.sessionId, status: 'ended' };
  }

  async endByAdmin(caller: SupportCaller, sessionId: string) {
    await this.requireSupportAdmin(caller);
    return this.end(`"sessionId" = $2 AND "tenantId" = $3`, [sessionId, caller.tenantId], caller.userId);
  }

  /** The signed-in support session ends itself ("End session" in the banner). `sid` is from the verified token. */
  async endCurrent(caller: SupportCaller, sid: string | undefined) {
    this.requireEnabled();
    if (!sid) throw new BadRequestException(SUPPORT_MESSAGES.NOT_IN_SESSION);
    return this.end(`"keycloakSid" = $2 AND "targetUserId" = $3`, [sid, caller.userId], caller.userId);
  }

  async list(caller: SupportCaller, dto: SupportSessionListDto) {
    await this.requireSupportAdmin(caller);
    await this.sweepExpired();
    const params: unknown[] = [caller.tenantId];
    const where: string[] = [`s."tenantId" = $1`];
    for (const [column, value] of [
      ['status', dto.status],
      ['adminUserId', dto.adminUserId],
      ['targetUserId', dto.targetUserId],
    ] as const) {
      if (value) {
        params.push(value);
        where.push(`s."${column}" = $${params.length}`);
      }
    }
    params.push(dto.limit ?? 20, dto.offset ?? 0);
    const rows = await this.dataSource.query(
      `SELECT s."sessionId", s."status", s."reason", s."ticketRef", s."adminUserId", s."targetUserId",
              s."createdAt", s."redeemedAt", s."expiresAt", s."endedAt", s."writesBlocked",
              NULLIF(TRIM(CONCAT(a."firstName", ' ', a."lastName")), '') AS "adminName",
              NULLIF(TRIM(CONCAT(t."firstName", ' ', t."lastName")), '') AS "targetName",
              t."username" AS "targetUsername",
              (SELECT COUNT(*)::int FROM public."SupportSessionActions" x WHERE x."sessionId" = s."sessionId") AS "requests",
              COUNT(*) OVER()::int AS "totalCount"
         FROM public."SupportSessions" s
         LEFT JOIN public."Users" a ON a."userId" = s."adminUserId"
         LEFT JOIN public."Users" t ON t."userId" = s."targetUserId"
        WHERE ${where.join(' AND ')}
        ORDER BY s."createdAt" DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    return {
      totalCount: rows.length ? rows[0].totalCount : 0,
      items: rows.map(({ totalCount, ...item }: any) => item),
    };
  }

  async actions(caller: SupportCaller, sessionId: string) {
    await this.requireSupportAdmin(caller);
    const owned = await this.dataSource.query(
      `SELECT 1 FROM public."SupportSessions" WHERE "sessionId" = $1 AND "tenantId" = $2`,
      [sessionId, caller.tenantId]
    );
    if (!owned.length) throw new NotFoundException(SUPPORT_MESSAGES.SESSION_NOT_FOUND);
    return this.dataSource.query(
      `SELECT "at", "method", "path", "blocked" FROM public."SupportSessionActions"
        WHERE "sessionId" = $1 ORDER BY "at" DESC LIMIT 500`,
      [sessionId]
    );
  }
}
