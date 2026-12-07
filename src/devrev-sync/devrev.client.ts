import { Injectable, Logger } from "@nestjs/common";
import axios, { AxiosError } from "axios";
import { DevRevSyncConfig } from "./devrev-sync.config";

const IN_CLIENT_RETRIES = 2;
const MAX_IN_CLIENT_WAIT_MS = 10000;

/** Wait for a 429 without a usable Retry-After header. */
export const DEFAULT_RATE_LIMIT_WAIT_MS = 30000;

/**
 * Errors that mean our payload doesn't fit the DevRev schema. Retrying can't
 * fix them, whatever the HTTP status: the schema or the mapping must change
 * first. Matched on DevRev's error type and message, since DevRev doesn't
 * document a type for each (developer.devrev.ai/about/errors).
 */
const SCHEMA_ERRORS: ReadonlyArray<[string, RegExp]> = [
  ["field_not_in_schema", /field_not_in_schema|not in referenced custom schema/i],
  ["unexpected_id_type", /unexpected_id_type/i],
  ["tenant_fragment_not_found", /no tenant fragment found/i],
  ["invalid_enum_value", /\benum\b|allowed values?|not an allowed value|invalid_enum/i],
];

/**
 * A failed DevRev call, classified so the caller knows what to do next.
 * The message never contains the request body, the token, or DevRev's own
 * message text (it can echo field values): only the endpoint, status, error
 * type and, for schema errors, the field name.
 */
export class DevRevApiError extends Error {
  constructor(
    message: string,
    readonly endpoint: string,
    readonly status: number | null,
    /** Worth retrying later: network error, timeout, 429 or 5xx. */
    readonly retryable: boolean,
    /** From Retry-After on a 429, if DevRev sent one. */
    readonly retryAfterMs: number | null,
    readonly requestId: string | null,
    readonly body: any,
    /** One of SCHEMA_ERRORS: never retried, and never treated as "record gone". */
    readonly schemaError: string | null = null
  ) {
    super(message);
    this.name = "DevRevApiError";
  }

  get isRateLimited(): boolean {
    return this.status === 429;
  }

  /** The record doesn't exist (as opposed to a missing schema). */
  get isNotFound(): boolean {
    return this.status === 404 && !this.schemaError;
  }

  /**
   * create hit an existing unique_key. DevRev answers a conflicting create
   * with 409 (developer.devrev.ai/about/errors); matching on message text
   * would also catch 400s that merely mention "unique_key".
   */
  get isConflict(): boolean {
    return this.status === 409;
  }
}

/** Pulls the record ID out of any DevRev response shape. */
export function idOf(response: any): string | undefined {
  if (!response || typeof response !== "object") return undefined;
  if (typeof response.id === "string") return response.id;
  const wrapped = Object.values(response).find(
    (v: any) => v && typeof v === "object" && !Array.isArray(v) && v.id
  ) as any;
  return wrapped?.id;
}

/** The record in a get/create response: rev_user, custom_object, or the first object with an id. */
export function recordOf(response: any): any {
  if (!response || typeof response !== "object") return undefined;
  if (response.rev_user) return response.rev_user;
  if (response.custom_object) return response.custom_object;
  if (typeof response.id === "string") return response;
  return Object.values(response).find(
    (v: any) => v && typeof v === "object" && !Array.isArray(v) && v.id
  );
}

/** custom_fields of a get response (tnt__ keys), or {} when absent. */
export function customFieldsOf(response: any): Record<string, any> {
  const fields = recordOf(response)?.custom_fields;
  return fields && typeof fields === "object" ? fields : {};
}

/** The first array in a DevRev list response, whatever its key. */
export function firstArray(response: any): any[] {
  if (!response || typeof response !== "object") return [];
  return (Object.values(response).find(Array.isArray) as any[]) ?? [];
}

/** Request fields safe to log: keys and IDs only, never personal data. */
const LOGGED_REQUEST_FIELDS = [
  "leaf_type",
  "unique_key",
  "id",
  "external_ref",
];

/**
 * Keys whose values are personal data. Masked even in the dry-run log, which
 * otherwise shows the whole body so payloads can be reviewed.
 */
const PERSONAL_KEYS: ReadonlySet<string> = new Set([
  "email",
  "tnt__full_name",
  "tnt__email",
  "tnt__gender",
  "tnt__date_of_birth",
  "tnt__application_country",
  "tnt__current_country",
  "tnt__university",
  "tnt__study_major",
  "tnt__education_level",
  "tnt__first_generation",
  "tnt__limited_income",
]);

/** A copy of a request body with personal values replaced by "<redacted>". */
export function redactForLog(value: any): any {
  if (Array.isArray(value)) return value.map(redactForLog);
  if (!value || typeof value !== "object") return value;
  const out: Record<string, any> = {};
  for (const [key, v] of Object.entries(value)) {
    out[key] =
      PERSONAL_KEYS.has(key) && v !== undefined && v !== null && v !== ""
        ? "<redacted>"
        : redactForLog(v);
  }
  return out;
}

/** Short `key=value` summary of a request body for the logs. */
export function describeRequest(body: Record<string, any>): string {
  if (!body || typeof body !== "object") return "";
  const parts = LOGGED_REQUEST_FIELDS.filter(
    (key) => typeof body[key] === "string" && body[key]
  ).map((key) => `${key}=${body[key]}`);
  if (Array.isArray(body.external_ref)) {
    parts.push(`external_ref=${body.external_ref.join(",")}`);
  }
  if (body.filter) parts.push(`filter=${JSON.stringify(body.filter)}`);
  return parts.join(" ");
}

/** A token shown only by its ends and length, enough to tell two apart. */
export function maskToken(token: string): string {
  if (!token) return "<empty>";
  if (token.length <= 20) return `<${token.length} chars>`;
  return `${token.slice(0, 12)}...${token.slice(-6)} (${token.length} chars)`;
}

@Injectable()
export class DevRevClient {
  private readonly logger = new Logger("DevRevSync");
  private dryRunCounter = 0;

  constructor(private readonly config: DevRevSyncConfig) {}

  /**
   * POST one DevRev endpoint. Retries 5xx and network errors a couple of
   * times in place; anything still failing is thrown as a DevRevApiError for
   * the queue's own backoff to handle. A 429 is thrown at once, so the queue
   * can wait out Retry-After without using up a job attempt.
   */
  async post<T = any>(endpoint: string, body: Record<string, any>): Promise<T> {
    if (this.config.dryRun) {
      this.logger.log(
        `[dry-run] POST /${endpoint} ${JSON.stringify(redactForLog(body))}`
      );
      return this.dryRunResponse(endpoint) as T;
    }

    const summary = describeRequest(body);
    let lastError: DevRevApiError | null = null;
    for (let attempt = 1; attempt <= IN_CLIENT_RETRIES + 1; attempt++) {
      const started = Date.now();
      this.logger.log(
        `POST /${endpoint} calling${summary ? ` ${summary}` : ""}` +
          (attempt > 1 ? ` (attempt ${attempt})` : "")
      );
      const url = `${this.config.baseUrl}/${endpoint}`;
      const headers = {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${this.config.token}`,
      };
      if (this.config.debugHttp) this.logRequest(url, headers, body);
      try {
        const response = await axios.post(url, body, {
          headers,
          timeout: this.config.requestTimeoutMs,
        });
        if (this.config.debugHttp) {
          this.logResponse(endpoint, response.status, response.headers, response.data);
        }
        const outcome = endpoint.endsWith(".list")
          ? ` found=${firstArray(response.data).length}`
          : idOf(response.data)
          ? ` id=${idOf(response.data)}`
          : "";
        this.logger.log(
          `POST /${endpoint} -> ${response.status} in ${
            Date.now() - started
          }ms${outcome}` +
            this.requestIdSuffix(response.headers)
        );
        return response.data as T;
      } catch (error) {
        if (this.config.debugHttp) {
          const res = (error as AxiosError).response;
          this.logResponse(
            endpoint,
            res?.status ?? `network error ${(error as AxiosError).code ?? ""}`,
            res?.headers,
            res?.data
          );
        }
        lastError = this.classify(endpoint, error as AxiosError);
        if (
          !lastError.retryable ||
          lastError.isRateLimited ||
          attempt > IN_CLIENT_RETRIES
        ) {
          this.logger.error(
            `POST /${endpoint} failed in ${Date.now() - started}ms: ${
              lastError.message
            }` +
              (summary ? ` ${summary}` : "") +
              (lastError.requestId ? ` (request ${lastError.requestId})` : "")
          );
          break;
        }
        const wait = Math.min(1000 * 2 ** attempt, MAX_IN_CLIENT_WAIT_MS);
        this.logger.warn(
          `POST /${endpoint} -> ${
            lastError.status ?? "network error"
          }, retry ${attempt}/${IN_CLIENT_RETRIES} in ${wait}ms` +
            (lastError.requestId ? ` (request ${lastError.requestId})` : "")
        );
        await this.sleep(wait);
      }
    }
    throw lastError;
  }

  /** Debug only: the whole request, token masked, plus a curl to replay it. */
  private logRequest(
    url: string,
    headers: Record<string, string>,
    body: Record<string, any>
  ): void {
    const json = JSON.stringify(body);
    const shown = {
      ...headers,
      Authorization: `Bearer ${maskToken(this.config.token)}`,
    };
    this.logger.log(
      `[http] >>> POST ${url}\n` +
        `headers: ${JSON.stringify(shown)}\n` +
        `body: ${json}\n` +
        `curl: curl -sS -X POST '${url}' ` +
        `-H "Authorization: Bearer $\{DEVREV_API_TOKEN:-$DEVREV_TOKEN}" ` +
        `-H 'Content-Type: application/json' -d '${json.replace(/'/g, "'\\''")}'`
    );
  }

  /** Debug only: status, headers and body of a DevRev response. */
  private logResponse(
    endpoint: string,
    status: number | string,
    headers: any,
    data: any
  ): void {
    this.logger.log(
      `[http] <<< POST /${endpoint} ${status}\n` +
        `headers: ${JSON.stringify(headers ?? {})}\n` +
        `body: ${typeof data === "string" ? data : JSON.stringify(data)}`
    );
  }

  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private classify(endpoint: string, error: AxiosError): DevRevApiError {
    const response = error.response;
    const status = response?.status ?? null;
    const body: any = response?.data ?? null;
    const requestId = this.requestId(response?.headers);
    const retryAfterSeconds = Number(response?.headers?.["retry-after"]);
    const retryAfterMs =
      status !== 429
        ? null
        : Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? retryAfterSeconds * 1000
        : DEFAULT_RATE_LIMIT_WAIT_MS;

    const text = [body?.type, body?.message, body?.detail]
      .filter((v) => typeof v === "string" && v)
      .join(" ");
    const schemaError =
      SCHEMA_ERRORS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
    const retryable =
      !schemaError && (status === null || status === 429 || status >= 500);

    // DevRev's message can quote the values we sent, so only the error type
    // and the field name are kept.
    const type =
      schemaError ??
      (typeof body?.type === "string" && /^[a-z_]+$/.test(body.type)
        ? body.type
        : null) ??
      (status === null ? error.code || "network_error" : "error");
    const field = /\b(tnt__[a-z0-9_]+)/i.exec(text)?.[1];
    return new DevRevApiError(
      `${endpoint} ${status ?? "network error"}: ${type}${
        field ? ` (field ${field})` : ""
      }`,
      endpoint,
      status,
      retryable,
      retryAfterMs,
      requestId,
      body,
      schemaError
    );
  }

  private requestId(headers: any): string | null {
    return (
      headers?.["x-request-id"] ?? headers?.["x-devrev-request-id"] ?? null
    );
  }

  private requestIdSuffix(headers: any): string {
    const id = this.requestId(headers);
    return id ? ` (request ${id})` : "";
  }

  /** Fake but well-shaped responses so the whole flow runs in dry-run mode. */
  private dryRunResponse(endpoint: string): any {
    if (endpoint.endsWith(".list")) return { items: [] };
    const id = `don:dry-run:${endpoint.split(".")[0]}:${++this.dryRunCounter}`;
    if (endpoint.endsWith(".get")) return { id, custom_fields: {} };
    return { id };
  }
}
