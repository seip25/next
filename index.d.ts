import { Cache } from "./core/cache";
import { Logger } from "./core/logger";
import { Security } from "./core/security";
import { Webhooks, ApiKey } from "./core/webhooks";
import { Queue } from "./core/queue";
import { I18n } from "./core/i18n";
import { Sse } from "./core/sse";
import { Health } from "./core/health";
import { Backup } from "./core/backup";

export {
  Cache,
  Logger,
  Security,
  Webhooks,
  ApiKey,
  Queue,
  I18n,
  Sse,
  Health,
  Backup,
};

export interface QueryOptions {
  return_row?: boolean;
  /** Do not log the error to the console (it is still thrown). */
  silent?: boolean;
  /** Return `false` instead of throwing if `_ensureReady()` fails. */
  silentFailure?: boolean;
  [key: string]: any;
}

export interface PaginateOptions {
  page?: number;
  limit?: number;
  /** Upper bound for `limit` (default 100) so `?limit=1000000` cannot dump a table. */
  maxLimit?: number;
}

export interface PaginateResult<T = any> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export class Database {
  constructor(connectionLimit?: number, queueLimit?: number, config?: Record<string, any>);
  type: string;
  init(retries?: number): Promise<boolean>;
  query<T = any>(sql: string, params?: any[], options?: QueryOptions | string): Promise<T>;
  paginate<T = any>(sql: string, params?: any[], options?: PaginateOptions): Promise<PaginateResult<T>>;
  transaction<T = any>(callback: (tx: { query: Database["query"] }) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  static closeAll(): Promise<void>;
}

export const database: Database;
export const db: Database;
export const DB_TYPE: string;

export class Config {
  static setAppDir(dirPath: string): void;
  static appDir(): string;
  static dirname(): string;
  static isDesktop(): boolean;
  static isWeb(): boolean;
  static target(): "desktop" | "web";
  static setUserDataDir(dirPath: string): void;
  static userDataDir(): string;
  static props(): Record<string, any>;
  static reload(): void;
}

export interface SchemaField {
  type?: string;
  primary?: boolean;
  auto?: boolean;
  required?: boolean;
  nullable?: boolean;
  unique?: boolean;
  length?: number;
  default?: any;
  hash?: boolean;
  hidden?: boolean;
  references?: string | { table: string; column?: string };
  onDelete?: string;
  [validatorRule: string]: any;
}

export class ModelQuery<T = any> {
  select(...cols: Array<string | string[]>): this;
  where(colOrObj: string | Record<string, any>, opOrVal?: any, maybeVal?: any): this;
  orWhere(colOrObj: string | Record<string, any>, opOrVal?: any, maybeVal?: any): this;
  whereIn(col: string, values: any[]): this;
  whereNotIn(col: string, values: any[]): this;
  whereNull(col: string): this;
  whereNotNull(col: string): this;
  orderBy(col: string, dir?: "ASC" | "DESC" | "asc" | "desc"): this;
  limit(n: number): this;
  offset(n: number): this;
  withDeleted(enabled?: boolean): this;
  withHidden(enabled?: boolean): this;
  hydrate(mode?: boolean | "dates"): this;
  with(relations: { oneMany?: any | any[]; belongsTo?: any | any[] }): this;
  get(): Promise<T[]>;
  first(): Promise<T | null>;
  count(): Promise<number>;
  exists(): Promise<boolean>;
  pluck(col: string): Promise<any[]>;
  paginate(options?: PaginateOptions): Promise<PaginateResult<T>>;
  delete(options?: { force?: boolean }): Promise<number>;
}

export class Model {
  static table: string;
  static primaryKey: string;
  static timestamps: boolean;
  static softDelete: boolean;
  /** Opt-in row hydration (`true` parses json/boolean; `"dates"` also converts date columns to Date). */
  static hydrate: boolean | "dates";
  static schema: Record<string, SchemaField>;

  static getDatabase(): Database;
  static setDatabase(db: Database): void;
  static getCacheTag(id?: number | string | null): string;
  static invalidateCache(id?: number | string | null): Promise<void>;
  static query<T = any>(): ModelQuery<T>;
  static filterHidden<T = any>(row: T, withHidden?: boolean): T;
  static hydrateRow<T = any>(row: T, mode?: boolean | "dates"): T;
  static formatRow<T = any>(row: T, options?: { withHidden?: boolean; hydrate?: boolean | "dates" }): T;
  static find<T = any>(idOrConditions: any, options?: Record<string, any>): Promise<T | null>;
  static all<T = any>(options?: Record<string, any>): Promise<T[]>;
  static paginate<T = any>(options?: PaginateOptions & Record<string, any>): Promise<PaginateResult<T>>;
  static create(data?: Record<string, any>): Promise<number | string>;
  static createMany(rows?: Array<Record<string, any>>): Promise<Array<number | string>>;
  static update(idOrConditions: any, data?: Record<string, any>, options?: { withDeleted?: boolean }): Promise<number>;
  static increment(idOrConditions: any, col: string, amount?: number, options?: { withDeleted?: boolean }): Promise<number>;
  static decrement(idOrConditions: any, col: string, amount?: number, options?: { withDeleted?: boolean }): Promise<number>;
  static delete(idOrConditions: any, options?: { force?: boolean; cascade?: any[] }): Promise<number>;
  static restore(idOrConditions: any): Promise<number>;
  static first<T = any>(where?: any, options?: Record<string, any>): Promise<T | null>;
  static pluck(col: string, options?: Record<string, any>): Promise<any[]>;
  static count(where?: any, options?: { withDeleted?: boolean }): Promise<number>;
  static exists(where?: any, options?: { withDeleted?: boolean }): Promise<boolean>;
  static firstOrCreate<T = any>(where: any, defaults?: Record<string, any>): Promise<T>;
  static updateOrCreate<T = any>(where: any, values?: Record<string, any>): Promise<T>;
  static toDDL(dialect?: string): string;
  static columnToSQL(col: string, def: SchemaField, dialect?: string): string;
  static validator(mode?: "create" | "update", lang?: string): Validator;
}

export class AuthError extends Error {
  status: number;
  code: string;
  constructor(message: string, status?: number, code?: string);
}

/** True for Next.js internal control-flow errors (redirect, notFound, DYNAMIC_SERVER_USAGE, etc.). */
export function isNextInternalError(err: unknown): boolean;

export class Auth {
  static encrypt(payload: any, secret?: string): string;
  static decrypt(data: string, secret?: string): any;
  static generateToken(payload: any, secret?: string, expiresIn?: string | number): string;
  static verifyToken(token: string, secret?: string): any;
  /** True when `payload._scope` equals `scope` (always true without a scope). */
  static matchesScope(payload: any, scope?: string | null): boolean;
  static createTwoFactorChallenge(payload: Record<string, any>, options?: { expiresIn?: string | number; secret?: string }): string;
  static verifyTwoFactorChallenge(token: string, secret?: string): any;
  /** Sanitizes `?from=...` post-login redirects to prevent Open Redirect attacks. */
  static safeRedirect(target: string | null | undefined, fallback?: string): string;
  /** Checks whether `user` holds at least one of the required roles (`user.role` or `user.roles`). */
  static hasRole(user: any, roles: string | string[]): boolean;
  /** Checks `user.permissions` and optional `rolePermissions` map (supports `*` and `resource:*`). */
  static can(user: any, permission: string, rolePermissions?: Record<string, string[]> | null): boolean;
  static handleProxy(
    request: any,
    options?: {
      protectedRoutes?: string[];
      guestOnlyRoutes?: string[];
      roleRoutes?: Record<string, string | string[]>;
      desktopOnlyRoutes?: string[];
      webOnlyRoutes?: string[];
      desktopFallback?: string | null;
      webFallback?: string | null;
      isDesktop?: boolean;
      redirectToLogin?: string;
      redirectToDashboard?: string;
      redirectToForbidden?: string;
      cookieKey?: string;
      secret?: string;
      /** Only accept native tokens issued with `Auth.login(..., { scope })` for this scope. */
      scope?: string | null;
    }
  ): Promise<Response | null>;
  static useAdapter(
    adapter: { getUser: (ctx: Record<string, any>) => Promise<any>; name?: string } | ((ctx: Record<string, any>) => Promise<any>) | null,
    options?: { mode?: "fallback" | "primary"; strictPrimary?: boolean }
  ): typeof Auth;
  static clearAdapter(): void;
  static fromBetterAuth(
    betterAuthInstance: { api: { getSession: (args: { headers: any }) => Promise<any> } },
    options?: { defaultRole?: string; register?: boolean; mode?: "fallback" | "primary"; strictPrimary?: boolean }
  ): { name: string; getUser: (ctx?: Record<string, any>) => Promise<any> };
  static user(
    cookiesOrRequest?: any,
    cookieKeyOrOptions?: string | { cookieKey?: string; secret?: string; scope?: string | null },
    options?: { secret?: string; scope?: string | null }
  ): Promise<any>;
  static requireAuth(
    cookiesOrRequest?: any,
    options?: { cookieKey?: string; secret?: string; scope?: string | null; redirectTo?: string | null; message?: string }
  ): Promise<any>;
  static requireRole(
    roles: string | string[],
    cookiesOrRequest?: any,
    options?: {
      cookieKey?: string;
      secret?: string;
      scope?: string | null;
      redirectTo?: string | null;
      redirectToForbidden?: string | null;
      message?: string;
      forbiddenMessage?: string;
    }
  ): Promise<any>;
  static revoke(token: string, secret?: string): boolean;
  static login(
    data: any,
    options?: {
      expiresIn?: string | number;
      cookieKey?: string;
      cookieStore?: any;
      secret?: string;
      /** Signs the session for one login area (e.g. "admin" | "user"); see `matchesScope`. */
      scope?: string | null;
    }
  ): Promise<{ token: string; cookie: any; cookieSet: boolean }>;
  static logout(options?: { cookieKey?: string; cookieStore?: any; secret?: string }): Promise<boolean>;
}

export class Hash {
  static make(password: string, options?: Record<string, any>): Promise<string>;
  static hash(password: string, options?: Record<string, any>): Promise<string>;
  static verify(password: string, hash: string): Promise<boolean>;
  static check(password: string, hash: string): Promise<boolean>;
  static needsRehash(hash: string, options?: Record<string, any>): boolean;
}

export class RateLimit {
  /**
   * Real client IP behind nginx: X-Real-IP, then the X-Forwarded-For entry added by the
   * trusted proxy (the first entry is client-controlled and is NOT used).
   */
  static getClientIp(request: any, options?: { trustedProxies?: number }): string | null;
  static check(
    request: any,
    options?: {
      windowMs?: number;
      max?: number;
      message?: string;
      statusCode?: number;
      /** Bucket namespace. Default: `${max}:${windowMs}` (different limiters never share counters). */
      prefix?: string;
      /** Max tracked keys (default 50000); oldest are evicted beyond that. */
      maxKeys?: number;
      /** Reverse proxies in front of Next.js (default 1 = nginx). */
      trustedProxies?: number;
      keyGenerator?: (req: any) => string;
    }
  ): {
    allowed: boolean;
    exceeded: boolean;
    count: number;
    remaining: number;
    resetTime: number;
    resetAt: number;
    retryAfter: number;
    response?: Response | null;
  };

  static checkAI(params: {
    key: string;
    limitPerMinute?: number;
    limitPerDay?: number;
    maxKeys?: number;
  }): {
    exceeded: boolean;
    type?: "minute" | "day";
    message?: string;
    retryAfter?: number;
    response?: Response | null;
  };

  static reset(): void;
}

export class IA {
  static cache: { get(key: string): any; set(key: string, value: any, ttlMs?: number): void; has?(key: string): boolean; clear?(): void };
  static cacheKey(params: { message: string; systemPrompt: string; provider?: string; options?: Record<string, any> }): string;
  static resolveSystemPrompt(userQuestion: string, promptDef?: string | ((q: string) => string | Promise<string>)): Promise<string>;
  static getActiveSystemPrompt(userQuestion: string, fallback?: string | ((q: string) => string | Promise<string>)): Promise<string>;
  static callDeepSeek(systemPrompt: string, userMessage: string, options?: Record<string, any>): Promise<string>;
  static callOpenAI(systemPrompt: string, userMessage: string, options?: Record<string, any>): Promise<string>;
  static callClaude(systemPrompt: string, userMessage: string, options?: Record<string, any>): Promise<string>;
  static callGemini(systemPrompt: string, userMessage: string, options?: Record<string, any>): Promise<string>;
  static processChat(params: {
    message: string;
    /** Request used to derive the client IP (spoof-resistant) when `ip` is not given. */
    request?: any;
    ip?: string;
    userAgent?: string;
    provider?: "deepseek" | "openai" | "claude" | "anthropic" | "gemini";
    systemPrompt?: string | ((q: string) => string | Promise<string>);
    cache?: boolean | { get(k: string): any; set(k: string, v: any, ttlMs?: number): void };
    /** Override the computed cache key. */
    cacheKey?: string;
    /** Cache entry TTL in milliseconds. */
    cacheTtlMs?: number;
    /** Reject longer messages with 413 (default 2000 characters). */
    maxMessageLength?: number;
    rateLimit?: boolean;
    limitPerMinute?: number;
    limitPerDay?: number;
    onLog?: (entry: { question: string; response: string; ip: string; userAgent: string; cached: boolean; durationMs: number; blocked?: boolean; fallback?: boolean }) => Promise<void> | void;
    /** Provider options: apiKey, model, models, endpoint, timeoutMs (default 30000), max_tokens, temperature, defaultResponse. */
    options?: Record<string, any>;
  } | string): Promise<{ data: { response?: string; error?: string; cached?: boolean; fallback?: boolean; retryAfter?: number }; statusCode: number }>;
  static chat(params: any): Promise<{ data: { response?: string; error?: string; cached?: boolean; fallback?: boolean; retryAfter?: number }; statusCode: number }>;
}

export function escapeXss(value: any): string;

/** Registers an already-imported optional dependency (bcrypt, pg, mysql2/promise, better-sqlite3, multer, ws). */
export function registerModule(name: string, mod: any): void;

export class Validator {
  constructor(schema?: Record<string, any>, lang_default?: string, messages?: any);
  validate(input: any, langOverride?: string): Promise<{
    success: boolean;
    error: boolean;
    errors: Array<{ field: string; message: string }>;
    message: string[];
    /** Only the fields declared in the schema (safe to pass to Model.create/update). */
    data: any;
    /** The full parsed input, including undeclared fields. */
    raw: any;
  }>;
  static readInput(input: any): Promise<Record<string, any>>;
  static sanitizeObject(obj: any): any;
}

export class Upload {
  static detectMime(buffer: Buffer | Uint8Array): string | null;
  static getDestination(folder?: string): string;
  static save(
    file: any,
    options?: {
      folder?: string;
      maxSize?: number;
      allowedTypes?: string[];
      verifyMagicBytes?: boolean;
      allowDangerousExtensions?: boolean;
    }
  ): Promise<{
    filename: string;
    url: string;
    path: string;
    size: number;
    mimeType: string;
  }>;
  static delete(urlOrFilename: string, options?: { folder?: string }): Promise<boolean>;
  static storage(folder?: string, options?: { allowDangerousExtensions?: boolean }): any;
  static disk(options?: {
    folder?: string;
    maxSize?: number;
    fileSize?: number;
    allowedTypes?: string[];
    allowDangerousExtensions?: boolean;
  }): any;
  static url(filename: string, folder?: string): string;
  /** Serves an uploaded file from a Route Handler with ETag (304) & Range (206) support. */
  static serve(
    relativePath: string | string[],
    options?: { folder?: string; cacheControl?: string; request?: Request | null }
  ): Promise<Response>;
}

export interface TableQueryState {
  page: number;
  limit: number;
  search: string;
  sort: string | null;
  dir: "asc" | "desc";
  filters: Record<string, string>;
}

export class TableQuery {
  /** Parses ?q=&page=&limit=&sort=&dir=&f_<col>= against your whitelists. */
  static parse(
    searchParams: URLSearchParams | Record<string, string | string[] | undefined>,
    config?: {
      sortable?: string[];
      filterable?: string[];
      defaultSort?: string;
      defaultDir?: "asc" | "desc";
      defaultLimit?: number;
      maxLimit?: number;
    }
  ): TableQueryState;
  static build(
    query: Partial<TableQueryState>,
    options: {
      table: string;
      select?: string | string[];
      searchable?: string[];
      sortable?: string[];
      filterable?: string[];
      where?: { sql: string; params?: any[] };
      dialect?: string;
      softDelete?: boolean;
      schema?: Record<string, SchemaField>;
    }
  ): { sql: string; params: any[] };
  static paginate<T = any>(
    source: typeof Model | string,
    query: Partial<TableQueryState>,
    options?: {
      searchable?: string[];
      sortable?: string[];
      filterable?: string[];
      select?: string | string[];
      where?: { sql: string; params?: any[] };
      db?: Database;
      maxLimit?: number;
      withDeleted?: boolean;
      withHidden?: boolean;
      hydrate?: boolean | "dates";
    }
  ): Promise<PaginateResult<T> & { query: Partial<TableQueryState> }>;
}

export class Seo {
  static registerRoute(routePath: string, languages?: string[]): void;
  static disallow(routes: string | string[]): void;
  static isDisallowed(routePath: string): boolean;
  static discoverRoutes(appDir?: string): string[];
  static getRoutes(): string[];
  static getDisallowed(): string[];
  static clear(): void;
  static generateSitemap(baseUrl?: string): string;
  static generateRobots(baseUrl?: string): string;
  static toNextSitemap(baseUrl?: string): Array<{
    url: string;
    lastModified: Date;
    changeFrequency: string;
    priority: number;
  }>;
  static toNextRobots(baseUrl?: string): {
    rules: { userAgent: string; allow: string; disallow: string[] };
    sitemap: string;
  };
}

export class WebSocketManager {
  constructor(options?: {
    port?: number;
    /** Bind address in standalone mode (default 127.0.0.1, nginx proxies /ws). */
    host?: string;
    server?: any;
    path?: string;
    /** Require a valid Auth token (?token=, Bearer header or auth cookie). Applies to both modes. */
    auth?: boolean;
    cookieKey?: string;
    secret?: string;
    /** Allowed Origin headers (or WS_ALLOWED_ORIGINS env, comma separated). */
    allowedOrigins?: string[] | string;
    maxPayload?: number;
  });
  onConnection(handler: (ws: any, req: any) => void): void;
  join(room: string, ws: any): void;
  leave(room: string, ws: any): void;
  /** Sends to everyone, or only to `room` members (a missing room receives nothing). Returns clients reached. */
  broadcast(data: any, room?: string | null): number;
  close(): void;
}

export class HttpError extends Error {
  status: number;
  code: string;
  details: any;
  constructor(status?: number, message?: string, options?: { code?: string; details?: any });
}

export interface SafeActionOptions {
  schema?: Validator | Record<string, any> | null;
  lang?: string;
  auth?: boolean;
  roles?: string | string[] | null;
  permission?: string | null;
  rolePermissions?: Record<string, string[]> | null;
  cookieKey?: string;
  cookieStore?: any;
  secret?: string;
  /** Only accept sessions issued for this `Auth.login` scope. */
  scope?: string | null;
  rateLimit?: {
    max?: number;
    windowMs?: number;
    prefix?: string;
    key?: string | ((ctx: { input: any; prevState: any }) => string | Promise<string>);
    message?: string;
  } | null;
  revalidatePaths?: string[] | null;
  revalidateTags?: Array<string | typeof Model> | null;
  onError?: (err: unknown) => void | Promise<void>;
  logErrors?: boolean;
  unauthenticatedMessage?: string;
  forbiddenMessage?: string;
  errorMessage?: string;
}

export interface SafeActionResult<T = any> {
  success: boolean;
  error?: boolean;
  data?: T;
  status?: number;
  code?: string;
  message?: string;
  messages?: string[];
  errors?: Array<{ field: string; message: string }>;
  values?: Record<string, any>;
  details?: any;
  retryAfter?: number;
}

export function safeAction<T = any>(
  optionsOrHandler:
    | SafeActionOptions
    | ((ctx: { data: any; raw: any; user: any; prevState: any; input: any }) => Promise<T> | T),
  handler?: (ctx: { data: any; raw: any; user: any; prevState: any; input: any }) => Promise<T> | T
): (...args: any[]) => Promise<SafeActionResult<T>>;

export interface ApiHandlerOptions {
  schema?: Validator | Record<string, any> | null;
  querySchema?: Validator | Record<string, any> | null;
  lang?: string;
  auth?: boolean;
  roles?: string | string[] | null;
  permission?: string | null;
  rolePermissions?: Record<string, string[]> | null;
  cookieKey?: string;
  secret?: string;
  /** Only accept sessions issued for this `Auth.login` scope. */
  scope?: string | null;
  rateLimit?: {
    max?: number;
    windowMs?: number;
    prefix?: string;
    key?: string | ((req: Request) => string | Promise<string>);
    message?: string;
  } | null;
  cors?:
    | boolean
    | {
        origin?: string | string[];
        methods?: string | string[];
        headers?: string | string[];
        credentials?: boolean;
      };
  status?: number;
  onError?: (err: unknown, request: Request) => void | Promise<void>;
  logErrors?: boolean;
  errorMessage?: string;
}

export interface ApiHandlerContext {
  req: Request;
  request: Request;
  data: any;
  raw: any;
  query: Record<string, any>;
  params: Record<string, any>;
  user: any;
  context: any;
}

export function apiHandler(
  optionsOrHandler: ApiHandlerOptions | ((ctx: ApiHandlerContext) => Promise<any> | any),
  handler?: (ctx: ApiHandlerContext) => Promise<any> | any
): (request: Request, context?: any) => Promise<Response>;

export interface CronJobOptions {
  name?: string;
  preventOverlap?: boolean;
  runOnInit?: boolean;
  autoStart?: boolean;
  timezone?: string | null;
  onError?: (err: unknown, ctx: { name: string; trigger: string }) => void | Promise<void>;
}

export interface CronJobStatus {
  name: string;
  expr: string;
  timezone: string | null;
  active: boolean;
  running: boolean;
  runs: number;
  lastRunAt: Date | null;
  lastDurationMs: number | null;
  lastError: string | null;
  nextRunAt: Date | null;
}

export interface CronJobHandle {
  name: string;
  expr: string;
  start(): CronJobHandle;
  stop(): CronJobHandle;
  runNow(): Promise<boolean>;
  status(): CronJobStatus;
}

export class Cron {
  static parse(expr: string): {
    expr: string;
    minute: { values: Set<number>; isWildcard: boolean };
    hour: { values: Set<number>; isWildcard: boolean };
    dom: { values: Set<number>; isWildcard: boolean };
    month: { values: Set<number>; isWildcard: boolean };
    dow: { values: Set<number>; isWildcard: boolean };
  };
  static validate(expr: string): boolean;
  static matches(exprOrParsed: string | any, date?: Date, timezone?: string | null): boolean;
  static nextRun(expr: string, fromDate?: Date, timezone?: string | null): Date | null;
  static nextRuns(expr: string, count?: number, fromDate?: Date, timezone?: string | null): Date[];
  static schedule(
    expr: string,
    task: (ctx: { name: string; trigger: string; scheduledAt: Date }) => void | Promise<void>,
    options?: CronJobOptions
  ): CronJobHandle;
  static get(name: string): CronJobHandle | null;
  static list(): CronJobStatus[];
  static stop(name: string): boolean;
  static stopAll(): void;
}

export interface MailerConfig {
  transport?: "smtp" | "resend" | "memory" | "console";
  host?: string;
  port?: number;
  secure?: boolean;
  starttls?: boolean;
  rejectUnauthorized?: boolean;
  user?: string;
  pass?: string;
  from?: string;
  apiKey?: string;
  heloHost?: string;
  timeoutMs?: number;
}

export interface MailAttachment {
  filename: string;
  content: Buffer | string;
  contentType?: string;
  encoding?: BufferEncoding;
}

export interface MailMessage {
  from?: string;
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  replyTo?: string;
  subject?: string;
  text?: string;
  html?: string;
  attachments?: MailAttachment[];
  headers?: Record<string, string>;
}

export interface MailSendResult {
  messageId: string;
  accepted: string[];
  transport: string;
}

export class Mailer {
  static outbox: Array<Record<string, any>>;
  outbox: Array<Record<string, any>>;
  config: Required<Pick<MailerConfig, "transport" | "host" | "port" | "secure" | "starttls" | "rejectUnauthorized" | "user" | "pass" | "from" | "apiKey" | "heloHost" | "timeoutMs">>;
  constructor(config?: MailerConfig);
  verify(): Promise<boolean>;
  send(msg: MailMessage): Promise<MailSendResult>;
  static clearOutbox(): void;
  static send(msg: MailMessage, config?: MailerConfig): Promise<MailSendResult>;
  static verify(config?: MailerConfig): Promise<boolean>;
}

export class Otp {
  static generateSecret(options?: { bytes?: number }): string;
  static generate(
    secret: string,
    options?: { step?: number; digits?: number; algorithm?: "sha1" | "sha256" | "sha512"; timestamp?: number }
  ): string;
  static verify(
    token: string,
    secret: string,
    options?: {
      window?: number;
      step?: number;
      digits?: number;
      algorithm?: "sha1" | "sha256" | "sha512";
      timestamp?: number;
      lastUsedStep?: number | null;
    }
  ): { valid: boolean; delta?: number; step?: number; replayed?: boolean };
  static keyUri(params: {
    secret: string;
    account: string;
    issuer?: string;
    digits?: number;
    period?: number;
    algorithm?: string;
  }): string;
  static qrMatrix(text: string): boolean[][];
  static toSvg(text: string, options?: { size?: number; margin?: number; fg?: string; bg?: string }): string;
  static toTerminal(text: string, options?: { margin?: number }): string;
  static generateRecoveryCodes(count?: number): { codes: string[]; hashes: string[] };
  static verifyRecoveryCode(code: string, storedHashes: string[] | string): { valid: boolean; remaining: string[] };
  static createEmailCode(params: {
    identifier: string;
    ttlMs?: number;
    digits?: number;
    maxAttempts?: number;
  }): { code: string; expiresAt: number };
  static verifyEmailCode(
    identifier: string,
    code: string
  ): { valid: boolean; reason?: "missing" | "expired" | "attempts_exceeded" | "mismatch" };
  static sendEmailCode(params: {
    to: string;
    from?: string;
    identifier?: string;
    subject?: string;
    appName?: string;
    ttlMs?: number;
    digits?: number;
    maxAttempts?: number;
    mailerConfig?: MailerConfig;
    text?: string;
    html?: string;
  }): Promise<{ sent: boolean; expiresAt: number; messageId: string }>;
  static clearEmailCodes(): void;
}

export interface ServerMetrics {
  timestamp: string;
  cpu: {
    usagePercent: number | null;
    cores: number;
    model: string | null;
    loadAvg: number[];
  };
  memory: {
    total: number;
    free: number;
    used: number;
    usedPercent: number | null;
  };
  disk: {
    path: string;
    total: number;
    used: number;
    free: number;
    available: number;
    usedPercent: number | null;
  } | null;
  process: {
    pid: number;
    runtime: string;
    nodeVersion: string;
    platform: string;
    arch: string;
    env: string;
    uptimeSeconds: number;
    memory: {
      rss: number;
      heapTotal: number;
      heapUsed: number;
      external: number;
      arrayBuffers: number;
    };
  };
  host: {
    hostname: string;
    uptimeSeconds: number;
    platform: string;
    release: string;
  };
  database?: {
    type: string;
    connected: boolean;
    latencyMs: number | null;
    sizeBytes: number | null;
    error?: string;
  } | null;
}

export class Metrics {
  static collect(options?: {
    diskPath?: string;
    includeDb?: boolean;
    db?: Database;
    sampleMs?: number;
  }): Promise<ServerMetrics>;
  static formatBytes(bytes: number | null | undefined, decimals?: number): string;
}

export interface AdminColumnDescriptor {
  key: string;
  header: string;
  type: string;
  sortable: boolean;
  filter: { type: string; options?: any } | null;
  hideOnMobile: boolean;
  primary: boolean;
}

export interface AdminModelEntry {
  model: typeof Model;
  table: string;
  primaryKey: string;
  slug: string;
  label: string;
  columns: AdminColumnDescriptor[];
  searchable: string[];
  sortable: string[];
  filterable: string[];
  defaultSort: string | null;
  defaultDir: "asc" | "desc";
}

export interface AdminRegistry {
  list: AdminModelEntry[];
  bySlug: Record<string, AdminModelEntry>;
  menu: Array<{ slug: string; label: string; table: string; primaryKey: string }>;
}

export class AdminKit {
  static hasGoMetricsStream(appRoot?: string): boolean;
  static introspectModel(
    ModelClass: typeof Model,
    overrides?: {
      slug?: string;
      label?: string;
      exclude?: string[];
      searchable?: string[];
      sortable?: string[];
      filterable?: string[];
      filterOptions?: Record<string, any[]>;
      labels?: Record<string, string>;
      primaryColumn?: string;
      defaultSort?: string | null;
      defaultDir?: "asc" | "desc";
    }
  ): AdminModelEntry;
  static registerModels(entries?: Array<typeof Model | ({ model: typeof Model } & Record<string, any>)>): AdminRegistry;
  static queryModel<T = any>(
    entry: AdminModelEntry,
    searchParams?: URLSearchParams | Record<string, any>,
    options?: {
      defaultLimit?: number;
      maxLimit?: number;
      withDeleted?: boolean;
      hydrate?: boolean | "dates";
      db?: Database;
    }
  ): Promise<PaginateResult<T> & { query: Partial<TableQueryState> }>;
}

export const colors: Record<string, (text: string | number) => string> & {
  bold: Record<string, (text: string | number) => string>;
};

declare const _default: {
  Database: typeof Database;
  database: Database;
  db: Database;
  DB_TYPE: string;
  Config: typeof Config;
  Model: typeof Model;
  ModelQuery: typeof ModelQuery;
  Auth: typeof Auth;
  AuthError: typeof AuthError;
  isNextInternalError: typeof isNextInternalError;
  Hash: typeof Hash;
  RateLimit: typeof RateLimit;
  IA: typeof IA;
  Validator: typeof Validator;
  escapeXss: typeof escapeXss;
  Upload: typeof Upload;
  Seo: typeof Seo;
  WebSocketManager: typeof WebSocketManager;
  colors: typeof colors;
  registerModule: typeof registerModule;
  TableQuery: typeof TableQuery;
  safeAction: typeof safeAction;
  apiHandler: typeof apiHandler;
  HttpError: typeof HttpError;
  Cron: typeof Cron;
  Mailer: typeof Mailer;
  Otp: typeof Otp;
  Metrics: typeof Metrics;
  AdminKit: typeof AdminKit;
  Cache: typeof Cache;
  Logger: typeof Logger;
  Security: typeof Security;
  Webhooks: typeof Webhooks;
  ApiKey: typeof ApiKey;
  Queue: typeof Queue;
  I18n: typeof I18n;
  Sse: typeof Sse;
  Health: typeof Health;
  Backup: typeof Backup;
};

export default _default;
