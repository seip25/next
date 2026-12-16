import Auth, { AuthError, isNextInternalError } from "./auth.js";
import Validator from "./validate.js";
import RateLimit from "./ratelimit.js";
import Cache from "./cache.js";
import Logger from "./logger.js";

/**
 * Structured HTTP error for Server Actions and Route Handlers.
 */
class HttpError extends Error {
  /**
   * @param {number} status - HTTP status code (e.g. 400, 401, 403, 404, 409, 422)
   * @param {string} message - Human-readable error message
   * @param {Object} [options={}]
   * @param {string} [options.code]
   * @param {any} [options.details]
   */
  constructor(status = 500, message = "Internal Server Error", options = {}) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = options.code || `HTTP_${status}`;
    this.details = options.details ?? null;
  }
}

const SENSITIVE_FIELD_RE = /(password|passwd|secret|token|pin|cvv|credit_card)/i;

function stripSensitiveFields(obj) {
  if (!obj || typeof obj !== "object") return {};
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_FIELD_RE.test(k)) continue;
    // Skip File/Blob values so Server Action state stays JSON-serializable.
    if (v && typeof v === "object" && typeof v.arrayBuffer === "function") continue;
    out[k] = v;
  }
  return out;
}

function toValidator(schema, lang = "es") {
  if (!schema) return null;
  if (typeof schema.validate === "function") return schema;
  return new Validator(schema, lang);
}

async function getActionClientIp() {
  try {
    const { headers } = await import("next/headers");
    return RateLimit.getClientIp({ headers: await headers() });
  } catch (err) {
    if (isNextInternalError(err)) throw err;
    return "action";
  }
}

async function runRevalidations(paths, tags) {
  if ((!paths || paths.length === 0) && (!tags || tags.length === 0)) return;
  try {
    if (Array.isArray(paths) && paths.length > 0) {
      const nextCache = await import("next/cache");
      if (typeof nextCache.revalidatePath === "function") {
        for (const p of paths) {
          if (typeof p === "string" && p) nextCache.revalidatePath(p);
        }
      }
    }
    if (tags && (!Array.isArray(tags) || tags.length > 0)) {
      await Cache.revalidate(tags, "max");
    }
  } catch (err) {
    if (isNextInternalError(err)) throw err;
  }
}

let actionSeq = 0;
let apiSeq = 0;

function buildCorsHeaders(corsOption, request) {
  if (!corsOption) return {};
  const cfg = corsOption === true ? {} : corsOption;
  const reqOrigin = request?.headers?.get?.("origin") || "";
  let allowOrigin = "";
  let varyOrigin = false;

  if (typeof cfg.origin === "string") {
    if (cfg.origin === "*" && cfg.credentials) {
      if (reqOrigin) {
        allowOrigin = reqOrigin;
        varyOrigin = true;
      }
    } else {
      allowOrigin = cfg.origin;
    }
  } else if (Array.isArray(cfg.origin)) {
    varyOrigin = true;
    if (reqOrigin && cfg.origin.includes(reqOrigin)) {
      allowOrigin = reqOrigin;
    }
  } else if (cfg.credentials) {
    if (reqOrigin) {
      allowOrigin = reqOrigin;
      varyOrigin = true;
    }
  } else {
    allowOrigin = "*";
  }

  const headers = {};
  if (allowOrigin) headers["Access-Control-Allow-Origin"] = allowOrigin;
  if (varyOrigin) headers["Vary"] = "Origin";
  headers["Access-Control-Allow-Methods"] = Array.isArray(cfg.methods)
    ? cfg.methods.join(", ")
    : cfg.methods || "GET, POST, PUT, PATCH, DELETE, OPTIONS";
  headers["Access-Control-Allow-Headers"] = Array.isArray(cfg.headers)
    ? cfg.headers.join(", ")
    : cfg.headers || "Content-Type, Authorization";
  if (cfg.credentials && allowOrigin && allowOrigin !== "*") {
    headers["Access-Control-Allow-Credentials"] = "true";
  }
  return headers;
}

/**
 * Wraps a Next.js Server Action with validation, auth/RBAC, rate limiting,
 * cache revalidation, and safe error normalization.
 * Compatible with both React `useActionState(action, initialState)` `(prevState, formData)`
 * and direct calls `action(formDataOrObject)`.
 *
 * Always rethrows Next.js internal control-flow errors (`redirect()`, `notFound()`, etc.).
 *
 * @param {Object|Function} optionsOrHandler
 * @param {Function} [maybeHandler]
 * @returns {Function}
 */
function safeAction(optionsOrHandler, maybeHandler) {
  const options = typeof optionsOrHandler === "function" ? {} : optionsOrHandler || {};
  const handler = typeof optionsOrHandler === "function" ? optionsOrHandler : maybeHandler;
  if (typeof handler !== "function") {
    throw new Error("[ACTION ERROR] safeAction requires a handler function.");
  }

  const {
    schema = null,
    lang = "es",
    auth = false,
    roles = null,
    permission = null,
    rolePermissions = null,
    cookieKey = "auth",
    cookieStore = null,
    secret = undefined,
    scope = null,
    rateLimit = null,
    revalidatePaths = null,
    revalidateTags = null,
    onError = null,
    logErrors = true,
    unauthenticatedMessage = "No autorizado. Inicia sesión para continuar.",
    forbiddenMessage = "No tienes permisos para realizar esta acción.",
    errorMessage = "Ocurrió un error inesperado al procesar la solicitud.",
  } = options;

  const validator = toValidator(schema, lang);
  const needsAuth = Boolean(auth || roles || permission);
  const defaultRatePrefix = `action:${++actionSeq}`;

  return async function wrappedAction(...args) {
    const prevState = args.length >= 2 ? args[0] : null;
    const rawInput = args.length >= 2 ? args[1] : args[0] ?? {};
    let user = null;

    try {
      // 1. Optional Rate Limit
      if (rateLimit) {
        const key =
          typeof rateLimit.key === "function"
            ? await rateLimit.key({ input: rawInput, prevState })
            : rateLimit.key || (await getActionClientIp());
        const rl = RateLimit.check(
          { headers: {} },
          {
            max: rateLimit.max ?? 10,
            windowMs: rateLimit.windowMs ?? 60 * 1000,
            prefix: rateLimit.prefix || defaultRatePrefix,
            keyGenerator: () => key,
          }
        );
        if (rl.exceeded) {
          const retryAfter = Math.max(1, Math.ceil((rl.resetTime - Date.now()) / 1000));
          return {
            success: false,
            error: true,
            status: 429,
            code: "RATE_LIMITED",
            message: rateLimit.message || "Demasiadas solicitudes. Intenta nuevamente en unos segundos.",
            retryAfter,
          };
        }
      }

      // 2. Optional Authentication & RBAC
      if (needsAuth) {
        user = await Auth.user(cookieStore, cookieKey, { secret, scope });
        if (!user) {
          return {
            success: false,
            error: true,
            status: 401,
            code: "UNAUTHORIZED",
            message: unauthenticatedMessage,
          };
        }
        if (roles && !Auth.hasRole(user, roles)) {
          return {
            success: false,
            error: true,
            status: 403,
            code: "FORBIDDEN",
            message: forbiddenMessage,
          };
        }
        if (permission && !Auth.can(user, permission, rolePermissions)) {
          return {
            success: false,
            error: true,
            status: 403,
            code: "FORBIDDEN",
            message: forbiddenMessage,
          };
        }
      }

      // 3. Input parsing & validation
      let data;
      let raw;
      if (validator) {
        const res = await validator.validate(rawInput, lang);
        if (!res.success) {
          return {
            success: false,
            error: true,
            status: 400,
            code: "VALIDATION_ERROR",
            message: res.message[0] || "Datos inválidos.",
            messages: res.message,
            errors: res.errors,
            values: stripSensitiveFields(res.raw),
          };
        }
        data = res.data;
        raw = res.raw;
      } else {
        raw = await Validator.readInput(rawInput);
        data = raw;
      }

      // 4. Execute user handler
      const result = await handler({ data, raw, user, prevState, input: rawInput });

      // 5. Optional Next.js cache revalidation
      await runRevalidations(revalidatePaths, revalidateTags);

      // Preserve explicit { success: ... } shapes returned by the handler.
      if (result && typeof result === "object" && "success" in result) {
        return result;
      }

      return {
        success: true,
        error: false,
        data: result,
      };
    } catch (err) {
      if (isNextInternalError(err)) throw err;
      if (err?.cause && isNextInternalError(err.cause)) throw err.cause;

      if (typeof onError === "function") {
        try {
          await onError(err);
        } catch {}
      }

      if (err instanceof HttpError || err instanceof AuthError) {
        return {
          success: false,
          error: true,
          status: err.status || 400,
          code: err.code || "ACTION_ERROR",
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        };
      }

      if (logErrors !== false) {
        await Logger.error(err, {
          source: "safeAction",
          userId: user?.id ?? null,
        });
      }

      return {
        success: false,
        error: true,
        status: 500,
        code: "INTERNAL_ERROR",
        message: process.env.NODE_ENV === "development" && err?.message ? err.message : errorMessage,
      };
    }
  };
}

/**
 * Wraps a Next.js App Router Route Handler (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`)
 * with rate limiting, auth/RBAC, query/body validation, CORS headers, and structured error responses.
 *
 * @param {Object|Function} optionsOrHandler
 * @param {Function} [maybeHandler]
 * @returns {(request: Request, context?: any) => Promise<Response>}
 */
function apiHandler(optionsOrHandler, maybeHandler) {
  const options = typeof optionsOrHandler === "function" ? {} : optionsOrHandler || {};
  const handler = typeof optionsOrHandler === "function" ? optionsOrHandler : maybeHandler;
  if (typeof handler !== "function") {
    throw new Error("[API ERROR] apiHandler requires a handler function.");
  }

  const {
    schema = null,
    querySchema = null,
    lang = "es",
    auth = false,
    roles = null,
    permission = null,
    rolePermissions = null,
    cookieKey = "auth",
    secret = undefined,
    scope = null,
    rateLimit = null,
    cors = false,
    status: defaultStatus = 200,
    onError = null,
    logErrors = true,
    errorMessage = "Internal Server Error",
  } = options;

  const bodyValidator = toValidator(schema, lang);
  const queryValidator = toValidator(querySchema, lang);
  const needsAuth = Boolean(auth || roles || permission);
  const defaultRatePrefix = `api:${++apiSeq}`;

  return async function wrappedRouteHandler(request, context = {}) {
    const corsHeaders = buildCorsHeaders(cors, request);
    const jsonResponse = (body, status = 200, extraHeaders = {}) =>
      new Response(JSON.stringify(body), {
        status,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders,
          ...extraHeaders,
        },
      });

    if (cors && request?.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    let rateHeaders = {};

    try {
      // 1. Optional Rate Limit
      if (rateLimit) {
        const key =
          typeof rateLimit.key === "function"
            ? await rateLimit.key(request)
            : rateLimit.key || RateLimit.getClientIp(request);
        const rl = RateLimit.check(request, {
          max: rateLimit.max ?? 60,
          windowMs: rateLimit.windowMs ?? 60 * 1000,
          prefix: rateLimit.prefix || defaultRatePrefix,
          keyGenerator: () => key,
        });
        const retryAfter = Math.max(1, Math.ceil((rl.resetTime - Date.now()) / 1000));
        rateHeaders = {
          "X-RateLimit-Remaining": String(rl.remaining),
          "X-RateLimit-Reset": String(Math.ceil(rl.resetTime / 1000)),
        };
        if (rl.exceeded) {
          return jsonResponse(
            {
              error: true,
              code: "RATE_LIMITED",
              message: rateLimit.message || "Too Many Requests",
              retryAfter,
            },
            429,
            { ...rateHeaders, "Retry-After": String(retryAfter) }
          );
        }
      }

      // 2. Optional Auth & RBAC
      let user = null;
      if (needsAuth) {
        user = await Auth.user(request, cookieKey, { secret, scope });
        if (!user) {
          return jsonResponse({ error: true, code: "UNAUTHORIZED", message: "Unauthorized" }, 401, rateHeaders);
        }
        if (roles && !Auth.hasRole(user, roles)) {
          return jsonResponse({ error: true, code: "FORBIDDEN", message: "Forbidden" }, 403, rateHeaders);
        }
        if (permission && !Auth.can(user, permission, rolePermissions)) {
          return jsonResponse({ error: true, code: "FORBIDDEN", message: "Forbidden" }, 403, rateHeaders);
        }
      }

      // 3. Query params parsing & validation
      let query = {};
      try {
        const url = new URL(request.url, "http://localhost");
        query = await Validator.readInput(url.searchParams);
      } catch {
        query = {};
      }
      if (queryValidator) {
        const qRes = await queryValidator.validate(query, lang);
        if (!qRes.success) {
          return jsonResponse(
            {
              error: true,
              code: "VALIDATION_ERROR",
              message: qRes.message[0] || "Invalid query parameters",
              errors: qRes.errors,
            },
            400,
            rateHeaders
          );
        }
        query = qRes.data;
      }

      // 4. Body parsing & validation
      let data = {};
      let raw = {};
      const method = String(request?.method || "GET").toUpperCase();
      const hasBody = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
      if (bodyValidator) {
        const bRes = await bodyValidator.validate(request, lang);
        if (!bRes.success) {
          return jsonResponse(
            {
              error: true,
              code: "VALIDATION_ERROR",
              message: bRes.message[0] || "Validation failed",
              errors: bRes.errors,
            },
            400,
            rateHeaders
          );
        }
        data = bRes.data;
        raw = bRes.raw;
      } else if (hasBody) {
        raw = await Validator.readInput(request);
        data = raw;
      }

      // 5. Resolve Next.js 15/16 async route params transparently
      const params = context?.params ? await context.params : {};

      // 6. Execute handler
      const result = await handler({
        req: request,
        request,
        data,
        raw,
        query,
        params,
        user,
        context,
      });

      if (result instanceof Response) {
        const extra = { ...corsHeaders, ...rateHeaders };
        if (Object.keys(extra).length > 0) {
          const cloned = new Headers(result.headers);
          for (const [k, v] of Object.entries(extra)) {
            if (!cloned.has(k)) cloned.set(k, v);
          }
          return new Response(result.body, {
            status: result.status,
            statusText: result.statusText,
            headers: cloned,
          });
        }
        return result;
      }

      if (result === undefined || result === null) {
        return new Response(null, { status: 204, headers: { ...corsHeaders, ...rateHeaders } });
      }

      return jsonResponse(result, defaultStatus, rateHeaders);
    } catch (err) {
      if (isNextInternalError(err)) throw err;
      if (err?.cause && isNextInternalError(err.cause)) throw err.cause;

      if (typeof onError === "function") {
        try {
          await onError(err, request);
        } catch {}
      }

      if (err instanceof HttpError || err instanceof AuthError) {
        return jsonResponse(
          {
            error: true,
            code: err.code || `HTTP_${err.status}`,
            message: err.message,
            ...(err.details ? { details: err.details } : {}),
          },
          err.status || 400,
          rateHeaders
        );
      }

      if (logErrors !== false) {
        await Logger.error(err, {
          source: "apiHandler",
          method: request?.method || "UNKNOWN",
          url: Logger.redactUrl(request?.url || ""),
        });
      }

      return jsonResponse(
        {
          error: true,
          code: "INTERNAL_ERROR",
          message: process.env.NODE_ENV === "development" && err?.message ? err.message : errorMessage,
        },
        500,
        rateHeaders
      );
    }
  };
}

export { safeAction, apiHandler, HttpError };
export default { safeAction, apiHandler, HttpError };
