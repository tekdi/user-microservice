import { Inject, Injectable, Optional } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type KeyvRedis from "@keyv/redis";
import { LoggerUtil } from "../common/logger/LoggerUtil";
import { CACHE_CONFIG, CACHE_REDIS_HANDLE } from "./cache.constants";
import { CacheConfig } from "./cache.config";

const CONTEXT = "SessionRevocationService";

/**
 * Stores revoked Keycloak sessions (`sid`) so the backend can reject access
 * tokens of a logged-out session immediately, instead of waiting for `exp`.
 *
 * Unlike CacheService this is deliberately NOT fail-open: Redis errors are
 * thrown to the caller, which decides whether to fail closed or open.
 * It reuses the shared Redis handle from CacheModule (no extra connection).
 * When Redis is not configured (CACHE_PROVIDER=memory / cache disabled) it
 * falls back to a per-process map, which is only suitable for a single
 * instance / local development.
 */
@Injectable()
export class SessionRevocationService {
  private readonly memory = new Map<string, number>();
  private readonly opTimeoutMs: number;
  private readonly failClosed: boolean;
  private readonly accessTokenLifespanSeconds: number;
  private warnedMemory = false;

  constructor(
    configService: ConfigService,
    @Optional() @Inject(CACHE_REDIS_HANDLE) private readonly redisHandle?: KeyvRedis<string>,
    @Optional() @Inject(CACHE_CONFIG) private readonly cacheConfig?: CacheConfig,
  ) {
    const timeout = Number(configService.get("SESSION_REVOKE_OP_TIMEOUT_MS"));
    this.opTimeoutMs = Number.isFinite(timeout) && timeout > 0 ? timeout : 500;
    this.failClosed =
      (configService.get<string>("SESSION_REVOKE_FAIL_MODE") || "closed").toLowerCase() !== "open";
    const lifespan = Number(configService.get("KEYCLOAK_ACCESS_TOKEN_LIFESPAN"));
    this.accessTokenLifespanSeconds = Number.isFinite(lifespan) && lifespan > 0 ? lifespan : 3600;
  }

  /** True when a Redis outage must reject requests (default). */
  isFailClosed(): boolean {
    return this.failClosed;
  }

  /**
   * TTL for a revocation entry. Uses the larger of the presented token's
   * remaining life and the configured access-token lifespan, because another
   * access token of the same session (e.g. issued by a later refresh) may
   * expire after the one presented at logout.
   */
  computeTtlSeconds(tokenExp?: number): number {
    const remaining = tokenExp ? tokenExp - Math.floor(Date.now() / 1000) : 0;
    return Math.max(remaining, this.accessTokenLifespanSeconds, 1);
  }

  async revoke(sid: string, ttlSeconds: number): Promise<void> {
    const key = this.key(sid);
    const client = await this.getClient();
    if (!client) {
      this.memory.set(key, Date.now() + ttlSeconds * 1000);
      return;
    }
    await this.withTimeout(client.set(key, "1", { EX: ttlSeconds }));
  }

  /** Throws on Redis failure. */
  async isRevoked(sid: string): Promise<boolean> {
    const key = this.key(sid);
    const client = await this.getClient();
    if (!client) {
      const expiresAt = this.memory.get(key);
      if (!expiresAt) return false;
      if (expiresAt <= Date.now()) {
        this.memory.delete(key);
        return false;
      }
      return true;
    }
    const exists = await this.withTimeout(client.exists(key));
    return Number(exists) > 0;
  }

  private key(sid: string): string {
    return `${this.cacheConfig?.keyPrefix || "ums"}:kc:session:revoked:${sid}`;
  }

  private async getClient(): Promise<any | undefined> {
    if (!this.redisHandle) {
      if (!this.warnedMemory) {
        this.warnedMemory = true;
        LoggerUtil.warn(
          "Redis not configured; session revocation uses in-process memory (single instance only)",
          CONTEXT,
        );
      }
      return undefined;
    }
    return this.withTimeout(this.redisHandle.getClient());
  }

  private withTimeout<T>(promise: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Session revocation Redis op timed out after ${this.opTimeoutMs}ms`)),
        this.opTimeoutMs,
      );
      promise.then(
        (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        (e) => {
          clearTimeout(timer);
          reject(e);
        },
      );
    });
  }
}
