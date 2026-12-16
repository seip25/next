import {
  createHmac,
  timingSafeEqual,
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Config from "./config.js";

/**
 * Revoked session ids (id -> expiry ms). Stored on globalThis because Next.js may
 * evaluate this module several times (proxy.js bundle, route handlers, server actions):
 * a module-level Map would let a session revoked in a Server Action still pass proxy.js.
 */
const revocationState = (globalThis.__seip_next_revoked_sessions ??= {
  map: new Map(),
  loadedFrom: null,
  mtimeMs: 0,
});
const revokedSessions = revocationState.map;

const adapterState = (globalThis.__seip_auth_adapter ??= {
  adapter: null,
  mode: "fallback",
  strictPrimary: false,
});

/**
 * Structured error thrown by Auth.requireAuth() and Auth.requireRole().
 */
class AuthError extends Error {
  constructor(message, status = 401, code = status === 403 ? "FORBIDDEN" : "UNAUTHORIZED") {
    super(message);
    this.name = "AuthError";
    this.status = status;
    this.code = code;
  }
}

/**
 * File used to persist revocations across restarts (pm2 restart / deploy).
 * - AUTH_REVOCATION_FILE=<path> → that file
 * - AUTH_REVOCATION_FILE=false  → memory only
 * - default: <userDataDir>/database/.revoked-sessions.json in production, memory-only otherwise.
 * @returns {string|null}
 */
function revocationFile() {
  const configured = process.env.AUTH_REVOCATION_FILE;
  if (configured === "false" || configured === "0") return null;
  if (configured) return path.resolve(Config.userDataDir(), configured);
  if (process.env.NODE_ENV !== "production") return null;
  return path.join(Config.userDataDir(), "database", ".revoked-sessions.json");
}

function pruneRevoked(now = Date.now()) {
  for (const [id, exp] of revokedSessions) {
    if (exp <= now) revokedSessions.delete(id);
  }
}

/** Reloads revocations written by another module instance/process when the file changed. */
function syncRevocationsFromDisk() {
  const file = revocationFile();
  if (!file) return;
  try {
    const stat = fs.statSync(file);
    if (revocationState.loadedFrom === file && stat.mtimeMs === revocationState.mtimeMs) return;
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    const now = Date.now();
    for (const [id, exp] of Object.entries(data || {})) {
      if (typeof exp === "number" && exp > now) revokedSessions.set(id, exp);
    }
    revocationState.loadedFrom = file;
    revocationState.mtimeMs = stat.mtimeMs;
  } catch {
    // Missing or unreadable file: keep the in-memory state.
  }
}

function persistRevocations() {
  const file = revocationFile();
  if (!file) return;
  try {
    pruneRevoked();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(revokedSessions)), { mode: 0o600 });
    fs.renameSync(tmp, file);
    revocationState.loadedFrom = file;
    revocationState.mtimeMs = fs.statSync(file).mtimeMs;
  } catch (err) {
    console.error("[AUTH ERROR] Could not persist revoked sessions:", err.message);
  }
}

if (!revocationState.timer) {
  revocationState.timer = setInterval(() => {
    if (revokedSessions.size > 0) pruneRevoked();
  }, 300000);
  revocationState.timer.unref?.();
}

const MIN_SECRET_LENGTH = 32;
let warnedMissingSecret = false;

/**
 * Resolves the signing/encryption secret.
 * There is deliberately no fallback: signing tokens with a public default
 * would allow anyone to forge sessions. Misconfiguration must fail loudly.
 * @param {string} [secret] Explicit secret (takes precedence over JWT_SECRET).
 * @returns {string}
 * @throws {Error} When no secret is configured or it is too short in production.
 */
function resolveSecret(secret) {
  const resolved = secret || process.env.JWT_SECRET;
  if (typeof resolved !== "string" || resolved.trim().length === 0) {
    throw new Error(
      "[AUTH ERROR] JWT_SECRET is not configured. Set the JWT_SECRET environment variable " +
        "(or pass the secret explicitly). Tokens are never signed with a public default."
    );
  }
  if (process.env.NODE_ENV === "production" && resolved.trim().length < MIN_SECRET_LENGTH) {
    throw new Error(
      `[AUTH ERROR] JWT_SECRET must be at least ${MIN_SECRET_LENGTH} characters in production.`
    );
  }
  return resolved;
}

function getAesKey(secret) {
  return createHash("sha256").update(resolveSecret(secret)).digest();
}

/**
 * Reads the `exp` claim (seconds) from a signed token body without verifying it.
 * Only used to size the in-memory revocation entry; verification happens first.
 * @param {string} token
 * @returns {number|null} Expiry in milliseconds.
 */
function tokenExpiryMs(token) {
  try {
    const body = JSON.parse(Buffer.from(token.split(".")[1] || "", "base64url").toString("utf8"));
    return typeof body.exp === "number" ? body.exp * 1000 : null;
  } catch {
    return null;
  }
}

const warnedContext = new Set();

/**
 * Warns once per operation when next/headers has no request context. Without this, a login
 * in a context where cookies() is unavailable answered 200 without a Set-Cookie and no log.
 * @param {string} op
 * @param {Error} [err]
 */
function warnNoRequestContext(op, err) {
  if (warnedContext.has(op)) return;
  warnedContext.add(op);
  console.warn(
    `[AUTH WARNING] Auth.${op}(): next/headers cookies() is not available here, so the auth cookie ` +
      `could not be ${op === "user" ? "read" : "written"}${err?.message ? ` (${err.message})` : ""}. ` +
      `Pass it explicitly: Auth.${op}(${op === "user" ? "await cookies()" : "..., { cookieStore: await cookies() }"}) ` +
      `from a Server Action or Route Handler. If @seip/nextjs is listed in serverExternalPackages, ` +
      `remove it (it is no longer needed since 0.0.4) or always pass cookieStore.`
  );
}

const NEXT_INTERNAL_DIGESTS = new Set([
  "DYNAMIC_SERVER_USAGE", // cookies()/headers() during static generation → route is dynamic
  "HANGING_PROMISE_REJECTION", // cacheComponents: request data rejects when the prerender ends
  "NEXT_PRERENDER_INTERRUPTED",
  "BAILOUT_TO_CLIENT_SIDE_RENDERING",
]);
const REACT_POSTPONE = Symbol.for("react.postpone");

/**
 * True for the control-flow errors Next.js throws on purpose (dynamic bail-out, prerender abort,
 * redirect/notFound, PPR postpone). They must be rethrown untouched so Next can handle them:
 * catching them logged a false "[AUTH WARNING]" during `next build` with cacheComponents.
 * Same contract as `unstable_rethrow` from next/navigation, without depending on it.
 * @param {any} err
 * @returns {boolean}
 */
function isNextInternalError(err) {
  if (!err || (typeof err !== "object" && typeof err !== "function")) return false;
  if (err.$$typeof === REACT_POSTPONE) return true;
  const digest = typeof err.digest === "string" ? err.digest : "";
  if (!digest) return false;
  if (NEXT_INTERNAL_DIGESTS.has(digest)) return true;
  return (
    digest.startsWith("NEXT_REDIRECT") ||
    digest.startsWith("NEXT_HTTP_ERROR_FALLBACK") ||
    digest === "NEXT_NOT_FOUND"
  );
}

/** Rethrows Next.js internal errors; returns normally for anything else. */
function rethrowNextInternal(err) {
  if (isNextInternalError(err)) throw err;
  if (err?.cause && isNextInternalError(err.cause)) throw err.cause;
}

/** @returns {Promise<any|null>} next/headers cookie store for the current request, or null. */
async function requestCookieStore(op) {
  try {
    const { cookies } = await import("next/headers");
    return await cookies();
  } catch (err) {
    rethrowNextInternal(err);
    warnNoRequestContext(op, err);
    return null;
  }
}

/** Bearer token from next/headers headers() (silent: absence of a request is not an error here). */
async function requestBearerToken() {
  try {
    const { headers } = await import("next/headers");
    return bearerFrom(await headers());
  } catch (err) {
    rethrowNextInternal(err);
    return null;
  }
}

/**
 * Marks the render as request-time before reading the clock in verifyToken. With cacheComponents,
 * Next reports `Date.now()` used during a prerender unless request data or connection() came first.
 * Best effort: outside Next.js, inside "use cache" or in proxy.js it is a no-op.
 */
async function awaitConnection() {
  if (!process.env.NEXT_RUNTIME) return;
  try {
    const { connection } = await import("next/server");
    if (typeof connection === "function") await connection();
  } catch (err) {
    rethrowNextInternal(err);
  }
}

/** @param {{get: Function}} [headerStore] */
function bearerFrom(headerStore) {
  const auth = headerStore && typeof headerStore.get === "function" ? headerStore.get("authorization") : null;
  if (auth && /^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "").trim() || null;
  return null;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseDuration(duration) {
  if (typeof duration === "number" && Number.isFinite(duration) && duration > 0) return Math.floor(duration);
  const match = String(duration).trim().match(/^(\d+)\s*([smhdw])$/i);
  if (!match) {
    // A silent fallback would turn "30 days" or "1y" into a 1-day session without notice.
    throw new Error(
      `[AUTH ERROR] Invalid expiresIn '${duration}'. Use seconds (number) or a string like "15m", "12h", "7d", "2w".`
    );
  }
  const val = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  const factors = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };
  return val * factors[unit];
}

function matchesRoute(targetPath, pattern) {
  if (!pattern || typeof pattern !== "string") return false;
  if (pattern.endsWith("*")) {
    const base = pattern.slice(0, -1).replace(/\/+$/, "");
    if (!base) return true;
    return targetPath === base || targetPath.startsWith(`${base}/`);
  }
  const clean = pattern.replace(/\/+$/, "") || "/";
  if (clean === "/") return targetPath === "/";
  return targetPath === clean || targetPath.startsWith(`${clean}/`);
}

function matchPermission(granted, required) {
  if (granted === "*" || granted === required) return true;
  if (typeof granted === "string" && granted.endsWith(":*")) {
    const prefix = granted.slice(0, -1); // keeps trailing ":"
    return typeof required === "string" && required.startsWith(prefix);
  }
  return false;
}

/**
 * Writes the auth cookie on the given store or on next/headers cookies().
 * cookies().set() throws in Server Components (read-only) or without request context:
 * that is reported with console.warn instead of being swallowed.
 * @returns {Promise<boolean>} true when the cookie was written.
 */
async function writeCookie(op, cookieStore, cookieOptions) {
  const store =
    cookieStore && typeof cookieStore.set === "function" ? cookieStore : await requestCookieStore(op);
  if (!store) return false;
  try {
    await store.set(cookieOptions);
    return true;
  } catch (err) {
    rethrowNextInternal(err);
    warnNoRequestContext(op, err);
    return false;
  }
}

async function tryNextRedirect(url) {
  const { redirect } = await import("next/navigation");
  return redirect(url);
}

/**
 * Authentication, RBAC guards, and JWT management for Next.js 16 proxy.js,
 * Server Actions, Route Handlers, and Electron Desktop.
 */
class Auth {
  static encrypt(payload, secret = process.env.JWT_SECRET) {
    if (payload === undefined) {
      throw new Error("[AUTH ERROR] Cannot encrypt an undefined payload.");
    }
    const resolvedSecret = resolveSecret(secret);
    const iv = randomBytes(12);
    const key = getAesKey(resolvedSecret);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    let encrypted = cipher.update(JSON.stringify(payload), "utf8", "hex");
    encrypted += cipher.final("hex");
    const tag = cipher.getAuthTag().toString("hex");
    return `${iv.toString("hex")}:${tag}:${encrypted}`;
  }

  static decrypt(data, secret = process.env.JWT_SECRET) {
    if (!data || typeof data !== "string" || data.length > 16384) return null;
    try {
      const resolvedSecret = resolveSecret(secret);
      const parts = data.split(":");
      if (parts.length !== 3) return null;
      const [ivHex, tagHex, encryptedHex] = parts;
      if (!ivHex || !tagHex || !encryptedHex) return null;

      const iv = Buffer.from(ivHex, "hex");
      const tag = Buffer.from(tagHex, "hex");
      // Strictly enforce standard 96-bit IV and 128-bit GCM auth tag lengths.
      if (iv.length !== 12 || tag.length !== 16) return null;

      const key = getAesKey(resolvedSecret);
      const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
      decipher.setAuthTag(tag);

      let decrypted = decipher.update(encryptedHex, "hex", "utf8");
      decrypted += decipher.final("utf8");
      return JSON.parse(decrypted);
    } catch {
      return null;
    }
  }

  static generateToken(payload, secret = process.env.JWT_SECRET, expiresIn = "7d") {
    const resolvedSecret = resolveSecret(secret);
    const encrypted = this.encrypt(payload, resolvedSecret);
    const now = Math.floor(Date.now() / 1000);
    const ttl = parseDuration(expiresIn);

    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const body = Buffer.from(JSON.stringify({ data: encrypted, iat: now, exp: now + ttl })).toString("base64url");

    const signature = createHmac("sha256", resolvedSecret)
      .update(`${header}.${body}`)
      .digest("base64url");

    return `${header}.${body}.${signature}`;
  }

  static _verifyRawToken(token, secret = process.env.JWT_SECRET) {
    if (!token || typeof token !== "string" || token.length > 8192) return null;

    // Fail closed: without a secret there is no way to verify a token.
    // Log once per process instead of crashing every request.
    let resolvedSecret;
    try {
      resolvedSecret = resolveSecret(secret);
    } catch (err) {
      if (!warnedMissingSecret) {
        warnedMissingSecret = true;
        console.error(err.message);
      }
      return null;
    }

    try {
      const parts = token.split(".");
      if (parts.length !== 3) return null;
      const [header, body, signature] = parts;

      const expected = createHmac("sha256", resolvedSecret)
        .update(`${header}.${body}`)
        .digest("base64url");

      const sigBuf = Buffer.from(signature);
      const expBuf = Buffer.from(expected);
      if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;

      const decoded = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
      if (!decoded || !decoded.data) return null;
      if (typeof decoded.exp !== "number" || !Number.isFinite(decoded.exp)) return null;
      if (Math.floor(Date.now() / 1000) >= decoded.exp) return null;

      const payload = this.decrypt(decoded.data, resolvedSecret);
      if (payload && payload._sessionId) {
        syncRevocationsFromDisk();
        if (revokedSessions.has(payload._sessionId)) return null;
      }

      return payload;
    } catch {
      return null;
    }
  }

  /**
   * True when a session payload belongs to the given scope (`Auth.login(..., { scope })`).
   * Without a scope every payload matches (backward compatible). Used to keep separate login areas
   * (e.g. "admin" vs "user") from accepting each other's tokens even if both share JWT_SECRET.
   * @param {Object|null} payload
   * @param {string|null|undefined} scope
   * @returns {boolean}
   */
  static matchesScope(payload, scope) {
    if (scope === undefined || scope === null || scope === "") return Boolean(payload);
    return Boolean(payload) && payload._scope === scope;
  }

  static verifyToken(token, secret = process.env.JWT_SECRET) {
    const payload = this._verifyRawToken(token, secret);
    if (!payload || payload._purpose === "2fa_challenge") return null;
    return payload;
  }

  /**
   * Issues a short-lived challenge token for step 2 of 2FA login.
   * Deliberately rejected by `Auth.verifyToken()` so it cannot be used as a session cookie.
   * @param {Object} payload
   * @param {Object} [options={}]
   * @param {string|number} [options.expiresIn="5m"]
   * @param {string} [options.secret=process.env.JWT_SECRET]
   * @returns {string}
   */
  static createTwoFactorChallenge(payload, options = {}) {
    if (!payload || typeof payload !== "object") {
      throw new Error("[AUTH ERROR] createTwoFactorChallenge requires an object payload.");
    }
    const { expiresIn = "5m", secret = process.env.JWT_SECRET } = options;
    return this.generateToken(
      {
        ...payload,
        _purpose: "2fa_challenge",
        _sessionId: payload._sessionId || randomUUID(),
      },
      secret,
      expiresIn
    );
  }

  /**
   * Verifies a 2FA challenge token created by `createTwoFactorChallenge()`.
   * @param {string} token
   * @param {string} [secret=process.env.JWT_SECRET]
   * @returns {Object|null}
   */
  static verifyTwoFactorChallenge(token, secret = process.env.JWT_SECRET) {
    const payload = this._verifyRawToken(token, secret);
    if (!payload || payload._purpose !== "2fa_challenge") return null;
    const { _purpose: _ignored, ...rest } = payload;
    return rest;
  }

  /**
   * Sanitizes a post-login redirect target (`?from=...`) to prevent Open Redirect attacks.
   * Allows only clean same-origin relative paths starting with a single `/`.
   * Rejects protocol-relative URLs (`//evil.com`), absolute URLs (`https://...`),
   * backslashes (`/\evil.com`), control characters, and `javascript:` URIs.
   * @param {string|null|undefined} target
   * @param {string} [fallback="/"]
   * @returns {string}
   */
  static safeRedirect(target, fallback = "/") {
    const safeFallback = typeof fallback === "string" && fallback.startsWith("/") && !fallback.startsWith("//")
      ? fallback
      : "/";
    if (typeof target !== "string") return safeFallback;
    const trimmed = target.trim();
    if (!trimmed) return safeFallback;
    // Block control chars, whitespace inside URL, backslashes, or protocol-relative paths.
    if (/[\r\n\t\0\\]/.test(trimmed)) return safeFallback;
    if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return safeFallback;

    try {
      const parsed = new URL(trimmed, "http://seip.local");
      if (parsed.origin !== "http://seip.local") return safeFallback;
      if (!parsed.pathname.startsWith("/")) return safeFallback;
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
      return safeFallback;
    }
  }

  /**
   * Checks whether `user` holds at least one of the required roles.
   * Supports both `user.role` (string) and `user.roles` (string[]).
   * @param {Object|null|undefined} user
   * @param {string|string[]} roles
   * @returns {boolean}
   */
  static hasRole(user, roles) {
    if (!user || typeof user !== "object") return false;
    const required = (Array.isArray(roles) ? roles : [roles])
      .map((r) => String(r || "").trim())
      .filter(Boolean);
    if (required.length === 0) return true;

    const userRoles = new Set();
    if (typeof user.role === "string" && user.role.trim()) userRoles.add(user.role.trim());
    if (Array.isArray(user.roles)) {
      for (const r of user.roles) {
        if (typeof r === "string" && r.trim()) userRoles.add(r.trim());
      }
    }
    return required.some((r) => userRoles.has(r));
  }

  /**
   * Checks whether `user` has a specific permission (supports `"*"` and `"resource:*"` wildcards).
   * Inspects `user.permissions` and an optional `rolePermissions` map (`{ admin: ["*"], editor: ["posts:*"] }`).
   * @param {Object|null|undefined} user
   * @param {string} permission
   * @param {Record<string, string[]>} [rolePermissions]
   * @returns {boolean}
   */
  static can(user, permission, rolePermissions = null) {
    if (!user || typeof user !== "object" || !permission) return false;

    const granted = [];
    if (Array.isArray(user.permissions)) {
      granted.push(...user.permissions);
    }
    if (rolePermissions && typeof rolePermissions === "object") {
      const roles = [];
      if (typeof user.role === "string") roles.push(user.role);
      if (Array.isArray(user.roles)) roles.push(...user.roles);
      for (const r of roles) {
        if (Array.isArray(rolePermissions[r])) granted.push(...rolePermissions[r]);
      }
    }
    return granted.some((g) => matchPermission(g, permission));
  }

  /**
   * Helper for Next.js 16 proxy.js / proxy(request).
   * Validates authentication, optional roleRoutes, and handles automatic redirects.
   * @param {Request|Object} request - NextRequest or standard Web Request
   * @param {Object} options
   * @param {string[]} [options.protectedRoutes=[]]
   * @param {string[]} [options.guestOnlyRoutes=[]]
   * @param {Record<string, string|string[]>} [options.roleRoutes] - e.g. { "/admin": ["admin"] }
   * @param {string} [options.redirectToLogin="/login"]
   * @param {string} [options.redirectToDashboard="/dashboard"]
   * @param {string} [options.redirectToForbidden] - Defaults to redirectToDashboard
   * @param {string} [options.cookieKey="auth"]
   * @param {string} [options.secret]
   * @returns {Promise<Response|null>} Redirection/Error Response or null to proceed.
   */
  static async handleProxy(request, options = {}) {
    const {
      protectedRoutes = [],
      guestOnlyRoutes = [],
      roleRoutes = null,
      desktopOnlyRoutes = [],
      webOnlyRoutes = [],
      desktopFallback = null,
      webFallback = null,
      isDesktop = Config.isDesktop(),
      redirectToLogin = "/login",
      redirectToDashboard = "/dashboard",
      redirectToForbidden = redirectToDashboard,
      cookieKey = "auth",
      secret = process.env.JWT_SECRET,
      scope = null,
    } = options;

    let pathname = "/";
    let url = null;
    try {
      url = new URL(request.url);
      pathname = url.pathname;
    } catch {
      const rawPath = request.pathname || (typeof request.url === "string" ? request.url : "/");
      try {
        url = new URL(rawPath, "http://localhost");
        pathname = url.pathname;
      } catch {
        pathname = "/";
        url = new URL("http://localhost/");
      }
    }

    const baseUrl = url || new URL("http://localhost/");
    const isApi = pathname.startsWith("/api/");

    // Target-specific route guards (Desktop-only vs Web-only)
    const isDesktopOnly =
      Array.isArray(desktopOnlyRoutes) && desktopOnlyRoutes.some((route) => matchesRoute(pathname, route));
    const isWebOnly =
      Array.isArray(webOnlyRoutes) && webOnlyRoutes.some((route) => matchesRoute(pathname, route));

    if (isDesktopOnly && !isDesktop) {
      if (webFallback) {
        const fb = new URL(webFallback, baseUrl);
        if (fb.pathname !== pathname) return Response.redirect(fb.toString(), 307);
      }
      return isApi
        ? new Response(JSON.stringify({ error: "Not Found" }), {
            status: 404,
            headers: { "Content-Type": "application/json" },
          })
        : new Response("Not Found", { status: 404 });
    }

    if (isWebOnly && isDesktop) {
      if (desktopFallback) {
        const fb = new URL(desktopFallback, baseUrl);
        if (fb.pathname !== pathname) return Response.redirect(fb.toString(), 307);
      }
      return isApi
        ? new Response(JSON.stringify({ error: "Not Found" }), {
            status: 404,
            headers: { "Content-Type": "application/json" },
          })
        : new Response("Not Found", { status: 404 });
    }

    // Extract token from Cookie or Authorization header
    let token = null;
    if (request.cookies?.get) {
      token = request.cookies.get(cookieKey)?.value || null;
    } else if (typeof request.headers?.get === "function") {
      const cookieHeader = request.headers.get("cookie") || "";
      const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${escapeRegExp(cookieKey)}=([^;]+)`));
      if (match) {
        try {
          token = decodeURIComponent(match[1]);
        } catch {
          token = null; // Malformed percent-encoding must not crash the proxy.
        }
      }
    }
    // API clients send "Authorization: Bearer <token>" (also with NextRequest, which always has .cookies).
    if (!token && typeof request.headers?.get === "function") {
      const authHeader = request.headers.get("authorization");
      if (authHeader && /^Bearer\s+/i.test(authHeader)) {
        token = authHeader.replace(/^Bearer\s+/i, "").trim() || null;
      }
    }

    const resolveFromAdapter = async () => {
      if (!adapterState.adapter || typeof adapterState.adapter.getUser !== "function") return null;
      return adapterState.adapter.getUser({
        request,
        headers: request?.headers || null,
        cookies: request?.cookies || null,
        cookieKey,
        secret,
      });
    };

    // Native tokens from another login area (`scope`) are treated as anonymous here.
    const verifyScoped = (raw) => {
      const payload = raw ? this.verifyToken(raw, secret) : null;
      return payload && this.matchesScope(payload, scope) ? payload : null;
    };

    let user = null;
    if (adapterState.adapter && adapterState.mode === "primary") {
      user = await resolveFromAdapter();
      if (!user && !adapterState.strictPrimary && token) {
        user = verifyScoped(token);
      }
    } else {
      user = verifyScoped(token);
      if (!user && adapterState.adapter) {
        user = await resolveFromAdapter();
      }
    }
    const isProtected = protectedRoutes.some((route) => matchesRoute(pathname, route));
    const isGuestOnly = guestOnlyRoutes.some((route) => matchesRoute(pathname, route));

    const resolveRolePattern = (targetPath) => {
      if (!roleRoutes || typeof roleRoutes !== "object") return null;
      const entries = Object.entries(roleRoutes).sort(([a], [b]) => {
        const norm = (p) => String(p || "").replace(/\*$/, "").replace(/\/+$/, "");
        const lenA = norm(a).length;
        const lenB = norm(b).length;
        if (lenB !== lenA) return lenB - lenA;
        const wildA = String(a).endsWith("*") ? 1 : 0;
        const wildB = String(b).endsWith("*") ? 1 : 0;
        return wildA - wildB;
      });
      for (const [pattern, roles] of entries) {
        if (matchesRoute(targetPath, pattern)) {
          return Array.isArray(roles) ? roles : [roles];
        }
      }
      return null;
    };

    const loginPathname = (() => {
      try {
        return new URL(redirectToLogin, baseUrl).pathname;
      } catch {
        return redirectToLogin;
      }
    })();

    // Check roleRoutes (matches also imply authentication is required)
    const requiredRoles = resolveRolePattern(pathname);

    const skipAuthGuard = isGuestOnly || (!isApi && pathname === loginPathname);

    if (!skipAuthGuard && (isProtected || requiredRoles) && !user) {
      if (isApi) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      const targetUrl = new URL(redirectToLogin, baseUrl);
      const fromPath = `${pathname}${url?.search || ""}`;
      targetUrl.searchParams.set("from", fromPath);
      return Response.redirect(targetUrl.toString(), 307);
    }

    if (!isGuestOnly && requiredRoles && user && !this.hasRole(user, requiredRoles)) {
      if (isApi) {
        return new Response(JSON.stringify({ error: "Forbidden" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        });
      }
      const targetUrl = new URL(redirectToForbidden, baseUrl);
      if (targetUrl.pathname !== pathname) {
        return Response.redirect(targetUrl.toString(), 307);
      }
      return null;
    }

    if (isGuestOnly && user) {
      const targetUrl = new URL(redirectToDashboard, baseUrl);
      const dashRoles = resolveRolePattern(targetUrl.pathname);
      if (dashRoles && !this.hasRole(user, dashRoles)) {
        const forbiddenUrl = new URL(redirectToForbidden, baseUrl);
        if (forbiddenUrl.pathname === pathname) {
          return null;
        }
        return Response.redirect(forbiddenUrl.toString(), 307);
      }
      if (targetUrl.pathname === pathname) {
        return null;
      }
      return Response.redirect(targetUrl.toString(), 307);
    }

    return null;
  }

  /**
   * Registers an external auth adapter (e.g. `Auth.fromBetterAuth(auth)`).
   * @param {{ getUser: Function, logout?: Function } | Function} adapter
   * @param {Object} [options={}]
   * @param {"fallback"|"primary"} [options.mode="fallback"]
   * @param {boolean} [options.strictPrimary=false]
   */
  static useAdapter(adapter, options = {}) {
    if (!adapter) {
      this.clearAdapter();
      return this;
    }
    const normalized =
      typeof adapter === "function" ? { name: "custom", getUser: adapter } : adapter;
    if (typeof normalized.getUser !== "function") {
      throw new Error("[AUTH ERROR] Auth adapter must implement a getUser(context) method.");
    }
    adapterState.adapter = normalized;
    adapterState.mode = options.mode === "primary" ? "primary" : "fallback";
    adapterState.strictPrimary = Boolean(options.strictPrimary);
    return this;
  }

  /**
   * Clears any registered external auth adapter.
   */
  static clearAdapter() {
    adapterState.adapter = null;
    adapterState.mode = "fallback";
    adapterState.strictPrimary = false;
  }

  /**
   * Creates an Auth adapter wrapping a `better-auth` instance.
   * Usage: `Auth.useAdapter(Auth.fromBetterAuth(auth))`
   * @param {Object} betterAuthInstance - Instance exposing `.api.getSession({ headers })`
   * @param {Object} [options={}]
   * @param {string} [options.defaultRole="user"]
   * @param {boolean} [options.register=false]
   * @param {"fallback"|"primary"} [options.mode="fallback"]
   */
  static fromBetterAuth(betterAuthInstance, options = {}) {
    if (!betterAuthInstance?.api || typeof betterAuthInstance.api.getSession !== "function") {
      throw new Error("[AUTH ERROR] Auth.fromBetterAuth requires an instance with api.getSession({ headers }).");
    }
    const defaultRole = options.defaultRole || "user";

    const adapter = {
      name: "better-auth",
      async getUser(ctx = {}) {
        let hdrs = ctx.headers || ctx.request?.headers || null;
        if (!hdrs) {
          try {
            const nh = await import("next/headers");
            hdrs = await nh.headers();
          } catch (err) {
            rethrowNextInternal(err);
            hdrs = new Headers();
          }
        }
        const session = await betterAuthInstance.api.getSession({ headers: hdrs });
        if (!session || !session.user) return null;
        const u = session.user;
        const role = u.role || (Array.isArray(u.roles) && u.roles[0]) || defaultRole;
        return {
          ...u,
          id: u.id,
          email: u.email,
          name: u.name || "",
          role,
          ...(Array.isArray(u.roles) ? { roles: u.roles } : {}),
          provider: "better-auth",
          session: session.session || null,
        };
      },
    };

    if (options.register === true) {
      this.useAdapter(adapter, { mode: options.mode || "fallback", strictPrimary: options.strictPrimary });
    }
    return adapter;
  }

  /**
   * Retrieves current authenticated user in Server Actions or Route Handlers.
   * Compatible with next/headers cookies() or Request.
   * @param {Object} [cookiesOrRequest]
   * @param {string|Object} [cookieKeyOrOptions="auth"]
   * @param {Object} [options={}]
   * @returns {Promise<Object|null>}
   */
  static async user(cookiesOrRequest = null, cookieKeyOrOptions = "auth", options = {}) {
    let cookieKey = "auth";
    let secret = process.env.JWT_SECRET;
    let scope = null;
    if (typeof cookieKeyOrOptions === "object" && cookieKeyOrOptions !== null) {
      cookieKey = cookieKeyOrOptions.cookieKey || "auth";
      secret = cookieKeyOrOptions.secret ?? secret;
      scope = cookieKeyOrOptions.scope ?? null;
    } else {
      cookieKey = cookieKeyOrOptions || "auth";
      secret = options?.secret ?? secret;
      scope = options?.scope ?? null;
    }

    let token = null;
    let reqHeaders = cookiesOrRequest?.headers || null;

    if (cookiesOrRequest) {
      if (typeof cookiesOrRequest.get === "function") {
        // next/headers cookies() store (or NextRequest.cookies)
        const item = await cookiesOrRequest.get(cookieKey);
        token = item?.value || (typeof item === "string" ? item : null);
        // proxy.js accepts "Authorization: Bearer"; mirror it so API clients do not get a 401 here.
        if (!token) token = await requestBearerToken();
      } else if (cookiesOrRequest.headers?.get) {
        // Request / NextRequest
        if (cookiesOrRequest.cookies?.get) {
          token = cookiesOrRequest.cookies.get(cookieKey)?.value || null;
        }
        if (!token) {
          const cookieHeader = cookiesOrRequest.headers.get("cookie") || "";
          const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${escapeRegExp(cookieKey)}=([^;]+)`));
          if (match) {
            try {
              token = decodeURIComponent(match[1]);
            } catch {
              token = null;
            }
          }
        }
        if (!token) token = bearerFrom(cookiesOrRequest.headers);
      }
    } else {
      const store = await requestCookieStore("user");
      token = store?.get(cookieKey)?.value || null;
      if (!token) token = await requestBearerToken();
    }

    const resolveAdapter = async () => {
      if (!adapterState.adapter || typeof adapterState.adapter.getUser !== "function") return null;
      return adapterState.adapter.getUser({
        request: cookiesOrRequest?.headers?.get ? cookiesOrRequest : null,
        headers: reqHeaders,
        cookies: typeof cookiesOrRequest?.get === "function" ? cookiesOrRequest : null,
        cookieKey,
        secret,
      });
    };

    if (adapterState.adapter && adapterState.mode === "primary") {
      const adaptedUser = await resolveAdapter();
      if (adaptedUser) return adaptedUser;
      if (adapterState.strictPrimary) return null;
    }

    let nativeUser = null;
    if (token) {
      await awaitConnection();
      nativeUser = this.verifyToken(token, secret);
      if (nativeUser && this.matchesScope(nativeUser, scope)) return nativeUser;
    }

    if (adapterState.adapter && adapterState.mode !== "primary") {
      return resolveAdapter();
    }

    return null;
  }

  /**
   * Ensures a request/action is authenticated. Returns the user or throws `AuthError(401)`
   * (or calls Next.js `redirect(options.redirectTo)` when configured).
   * @param {Object} [cookiesOrRequest=null]
   * @param {Object} [options={}]
   * @returns {Promise<Object>}
   */
  static async requireAuth(cookiesOrRequest = null, options = {}) {
    const { cookieKey = "auth", secret, scope = null, redirectTo = null, message = "Unauthorized" } = options;
    const currentUser = await this.user(cookiesOrRequest, cookieKey, { secret, scope });
    if (!currentUser) {
      if (redirectTo) {
        await tryNextRedirect(redirectTo);
      }
      throw new AuthError(message, 401, "UNAUTHORIZED");
    }
    return currentUser;
  }

  /**
   * Ensures the current user is authenticated AND has one of the required roles.
   * Throws `AuthError(401)` if unauthenticated or `AuthError(403)` if role check fails.
   * @param {string|string[]} roles
   * @param {Object} [cookiesOrRequest=null]
   * @param {Object} [options={}]
   * @returns {Promise<Object>}
   */
  static async requireRole(roles, cookiesOrRequest = null, options = {}) {
    const { redirectToForbidden = null, forbiddenMessage = "Forbidden" } = options;
    const currentUser = await this.requireAuth(cookiesOrRequest, options);
    if (!this.hasRole(currentUser, roles)) {
      if (redirectToForbidden) {
        await tryNextRedirect(redirectToForbidden);
      }
      throw new AuthError(forbiddenMessage, 403, "FORBIDDEN");
    }
    return currentUser;
  }

  /**
   * Logs in a user by returning JWT token and cookie options.
   * Automatically sets cookie if cookieStore is provided.
   * @param {Object} data - Payload to store
   * @param {Object} [options={}]
   * @returns {Promise<{token: string, cookie: Object, cookieSet: boolean}>}
   */
  static async login(data, options = {}) {
    const {
      expiresIn = "7d",
      cookieKey = "auth",
      cookieStore = null,
      secret = process.env.JWT_SECRET,
      scope = null,
    } = options;

    const sessionId = randomUUID();
    const claims = { ...data, _sessionId: sessionId };
    if (scope) claims._scope = String(scope);
    const token = this.generateToken(claims, secret, expiresIn);
    const ttlSeconds = parseDuration(expiresIn);

    const isProd = process.env.NODE_ENV === "production" && !Config.isDesktop();
    const cookieOptions = {
      name: cookieKey,
      value: token,
      httpOnly: true,
      secure: isProd,
      sameSite: "lax",
      path: "/",
      maxAge: ttlSeconds,
    };

    const cookieSet = await writeCookie("login", cookieStore, cookieOptions);

    return { token, cookie: cookieOptions, cookieSet };
  }

  /**
   * Revokes a signed token server-side (in-memory + optional disk persistence) until it expires.
   * A revoked `_sessionId` makes `verifyToken` return null even if the cookie
   * is still presented (e.g. stolen token after logout).
   * @param {string} token
   * @param {string} [secret]
   * @returns {boolean} true when the session was revoked.
   */
  static revoke(token, secret = process.env.JWT_SECRET) {
    const payload = this._verifyRawToken(token, secret);
    if (!payload || !payload._sessionId) return false;
    const expMs = tokenExpiryMs(token) || Date.now() + 7 * 24 * 3600 * 1000;
    syncRevocationsFromDisk();
    revokedSessions.set(payload._sessionId, expMs);
    persistRevocations();
    return true;
  }

  /**
   * Logs out user and revokes session.
   * @param {Object} [options={}]
   * @returns {Promise<boolean>} false when the cookie could not be cleared (a warning is logged).
   */
  static async logout(options = {}) {
    const { cookieKey = "auth", cookieStore = null, secret = process.env.JWT_SECRET } = options;

    // Best effort: revoke the session server-side before deleting the cookie.
    try {
      let token = null;
      if (cookieStore && typeof cookieStore.get === "function") {
        const item = await cookieStore.get(cookieKey);
        token = item?.value || (typeof item === "string" ? item : null);
      } else {
        const store = await requestCookieStore("logout");
        token = store?.get(cookieKey)?.value || null;
      }
      if (token) this.revoke(token, secret);
    } catch (err) {
      rethrowNextInternal(err);
      // Cookie store unavailable: still clear the cookie below.
    }

    const isProd = process.env.NODE_ENV === "production" && !Config.isDesktop();
    const cookieOptions = {
      name: cookieKey,
      value: "",
      httpOnly: true,
      secure: isProd,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
      expires: new Date(0),
    };

    return writeCookie("logout", cookieStore, cookieOptions);
  }
}

export { Auth, AuthError, isNextInternalError };
export default Auth;
