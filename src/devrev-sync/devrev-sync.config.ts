import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  MAPPABLE_PROFILE_FIELDS,
  normalizeFieldName,
} from "./learner-payloads";

/**
 * Every DevRev sync setting, read once from the environment.
 *
 * Sync is OFF unless DEVREV_SYNC_ENABLED=true. Each record type then has its
 * own switch, so one type can be turned off in production without a deploy.
 * See README.md in this folder for the full list and defaults.
 */
@Injectable()
export class DevRevSyncConfig {
  readonly enabled: boolean;
  readonly dryRun: boolean;
  readonly syncRevUsers: boolean;
  readonly syncAspireCohort: boolean;
  readonly syncAlpEnrollment: boolean;
  readonly syncElpPathway: boolean;
  /**
   * A child record whose parent (Rev User, aspire_cohort) isn't in DevRev
   * yet may create the parent with key fields only. When false, the child
   * waits and is retried instead.
   */
  readonly createParents: boolean;
  /**
   * Testing only: log every DevRev request and response in full (URL,
   * headers with the token masked, body, response body). Bodies include
   * personal data, so keep this off outside test environments.
   */
  readonly debugHttp: boolean;

  readonly baseUrl: string;
  readonly token: string;

  readonly concurrency: number;
  readonly ratePerSecond: number;
  readonly maxAttempts: number;
  readonly debounceMs: number;
  readonly requestTimeoutMs: number;

  /** Cohort IDs to sync during a phased rollout. Empty = all cohorts. */
  readonly cohortAllowlist: Set<string>;
  /**
   * revu field -> normalized Fields.name prefixes. Each cohort's
   * form has its own copy of a field (and some names carry the help text),
   * so fields are matched by name prefix, not by fieldId.
   */
  readonly profileFieldMap: Record<string, string[]>;

  constructor(configService: ConfigService) {
    const get = (key: string, fallback = ""): string =>
      (configService.get<string>(key) ?? fallback).toString().trim();
    const flag = (key: string, fallback: boolean): boolean => {
      const value = get(key).toLowerCase();
      return value === "" ? fallback : value === "true";
    };
    const int = (key: string, fallback: number): number => {
      const value = Number(get(key));
      return Number.isFinite(value) && value > 0 ? value : fallback;
    };
    const list = (key: string): Set<string> =>
      new Set(
        get(key)
          .split(",")
          .map((v) => v.trim())
          .filter(Boolean)
      );

    this.enabled = flag("DEVREV_SYNC_ENABLED", false);
    this.dryRun = flag("DEVREV_SYNC_DRY_RUN", false);
    this.syncRevUsers = flag("DEVREV_SYNC_REV_USERS", true);
    this.syncAspireCohort = flag("DEVREV_SYNC_ASPIRE_COHORT", true);
    this.syncAlpEnrollment = flag("DEVREV_SYNC_ALP_ENROLLMENT", true);
    this.syncElpPathway = flag("DEVREV_SYNC_ELP_PATHWAY", true);
    this.createParents = flag("DEVREV_SYNC_CREATE_PARENTS", true);
    this.debugHttp = flag("DEVREV_SYNC_DEBUG_HTTP", false);

    this.baseUrl = get("DEVREV_BASE_URL", "https://api.devrev.ai").replace(
      /\/+$/,
      ""
    );
    // DEVREV_API_TOKEN is the name the other services use; DEVREV_TOKEN is
    // still read so existing environments keep working.
    this.token = get("DEVREV_API_TOKEN") || get("DEVREV_TOKEN");

    this.concurrency = int("DEVREV_SYNC_CONCURRENCY", 2);
    this.ratePerSecond = int("DEVREV_SYNC_RATE_PER_SEC", 5);
    this.maxAttempts = int("DEVREV_SYNC_MAX_ATTEMPTS", 5);
    this.debounceMs = int("DEVREV_SYNC_DEBOUNCE_MS", 30000);
    this.requestTimeoutMs = int("DEVREV_SYNC_TIMEOUT_MS", 15000);

    this.cohortAllowlist = list("DEVREV_SYNC_COHORT_ALLOWLIST");
    this.profileFieldMap = this.parseFieldMap(get("DEVREV_PROFILE_FIELD_MAP"));
  }

  /** True when the worker can run: enabled, and either dry-run or a token is set. */
  get canRun(): boolean {
    return this.enabled && (this.dryRun || this.token.length > 0);
  }

  isCohortAllowed(cohortId: string): boolean {
    return (
      this.cohortAllowlist.size === 0 || this.cohortAllowlist.has(cohortId)
    );
  }

  /** Problems found while reading the environment; logged once at startup. */
  readonly warnings: string[] = [];
  /**
   * DEVREV_PROFILE_FIELD_MAP, e.g.
   *   {"first_generation": ["iAmFirstGenerationToGoToUniversity"], "study_major": "fieldOfStudy"}
   * Unknown targets and malformed entries are dropped with a warning.
   */
  private parseFieldMap(raw: string): Record<string, string[]> {
    if (!raw) return {};
    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      this.warnings.push(
        "DEVREV_PROFILE_FIELD_MAP is not a JSON object; custom profile fields will not sync"
      );
      return {};
    }

    const map: Record<string, string[]> = {};
    for (const [target, names] of Object.entries(parsed)) {
      if (!MAPPABLE_PROFILE_FIELDS.has(target)) {
        this.warnings.push(
          `DEVREV_PROFILE_FIELD_MAP: "${target}" is not a revu field this service fills; ignored`
        );
        continue;
      }
      const prefixes = (Array.isArray(names) ? names : [names])
        .filter((n): n is string => typeof n === "string")
        .map(normalizeFieldName)
        .filter(Boolean);
      if (prefixes.length === 0) {
        this.warnings.push(
          `DEVREV_PROFILE_FIELD_MAP: "${target}" has no field names; ignored`
        );
        continue;
      }
      map[target] = prefixes;
    }
    return map;
  }
}
