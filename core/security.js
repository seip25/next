import { randomBytes } from "node:crypto";

const SAFE_HTTP_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function normalizeCspDirectives(csp, nonce = "") {
  if (typeof csp === "string") return csp;

  const base = {
    "default-src": ["'self'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    "object-src": ["'none'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'", "data:"],
    "style-src": ["'self'", "'unsafe-inline'"],
    "script-src": nonce
      ? ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"]
      : ["'self'", "'unsafe-inline'", ...(process.env.NODE_ENV !== "production" ? ["'unsafe-eval'"] : [])],
    "connect-src": ["'self'", ...(process.env.NODE_ENV !== "production" ? ["ws:", "wss:"] : [])],
  };

  if (csp && typeof csp === "object") {
    for (const [dir, val] of Object.entries(csp)) {
      if (val === false || val === null) {
        delete base[dir];
      } else if (Array.isArray(val)) {
        base[dir] = val;
      } else if (typeof val === "string") {
        base[dir] = [val];
      }
    }
  }

  return Object.entries(base)
    .map(([k, vals]) => (vals.length > 0 ? `${k} ${vals.join(" ")}` : k))
    .join("; ");
}

export class Security {
  /**
   * Generates a cryptographically secure random nonce suitable for CSP headers.
   * @param {number} [bytes=16]
   * @returns {string}
   */
  static generateNonce(bytes = 16) {
    return randomBytes(Math.max(8, Number(bytes) || 16)).toString("base64");
  }

  /**
   * Builds a map of standard OWASP security headers for Next.js routes/proxy.
   * @param {Object} [options={}]
   * @returns {Record<string, string>}
   */
  static headers(options = {}) {
    const {
      frameOptions = "DENY",
      referrerPolicy = "strict-origin-when-cross-origin",
      permissionsPolicy = "camera=(), microphone=(), geolocation=()",
      coop = "same-origin",
      hsts = process.env.NODE_ENV === "production",
      csp = true,
      cspReportOnly = false,
      nonce = "",
      xssProtection = "0",
      extra = null,
    } = options;

    const out = {
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": referrerPolicy,
      "Permissions-Policy": permissionsPolicy,
      "X-XSS-Protection": xssProtection,
    };

    if (frameOptions) {
      out["X-Frame-Options"] = String(frameOptions);
    }

    if (coop) {
      out["Cross-Origin-Opener-Policy"] = String(coop);
    }

    if (hsts) {
      out["Strict-Transport-Security"] =
        typeof hsts === "string" ? hsts : "max-age=31536000; includeSubDomains";
    }

    if (csp) {
      const policy = normalizeCspDirectives(csp === true ? {} : csp, nonce);
      const headerName = cspReportOnly
        ? "Content-Security-Policy-Report-Only"
        : "Content-Security-Policy";
      out[headerName] = policy;
    }

    if (extra && typeof extra === "object") {
      for (const [k, v] of Object.entries(extra)) {
        if (v !== undefined && v !== null) out[k] = String(v);
      }
    }

    return out;
  }

  /**
   * Returns headers formatted for `next.config.mjs` `async headers()`.
   * @param {Object} [options={}]
   * @returns {Array<{ key: string, value: string }>}
   */
  static toNextHeaders(options = {}) {
    const map = this.headers(options);
    return Object.entries(map).map(([key, value]) => ({ key, value }));
  }

  /**
   * Applies security headers to a Web Response or NextResponse instance.
   * @param {Response} response
   * @param {Object} [options={}]
   * @returns {Response}
   */
  static applyHeaders(response, options = {}) {
    if (!response || typeof response !== "object" || !response.headers) {
      return response;
    }
    const { overwrite = false, ...headerOpts } = options;
    const hdrs = this.headers(headerOpts);
    for (const [k, v] of Object.entries(hdrs)) {
      if (overwrite || !response.headers.has(k)) {
        response.headers.set(k, v);
      }
    }
    return response;
  }

  /**
   * Verifies Origin / Referer on mutating requests against Host / allowedOrigins (CSRF mitigation).
   * @param {Request|{ headers: Headers|Record<string,string>, method?: string }} request
   * @param {Object} [options={}]
   * @returns {{ ok: boolean, reason?: string, origin?: string, expected?: string }}
   */
  static verifyOrigin(request, options = {}) {
    const {
      allowedOrigins = null,
      allowMissingOrigin = false,
      checkSafeMethods = false,
    } = options;

    const method = String(request?.method || "POST").toUpperCase();
    if (!checkSafeMethods && SAFE_HTTP_METHODS.has(method)) {
      return { ok: true, reason: "SAFE_METHOD" };
    }

    const getHeader = (name) => {
      const hdrs = request?.headers;
      if (!hdrs) return "";
      if (typeof hdrs.get === "function") return hdrs.get(name) || "";
      return hdrs[name] || hdrs[name.toLowerCase()] || "";
    };

    let reqOrigin = getHeader("origin").trim();
    if (!reqOrigin || reqOrigin === "null") {
      const referer = getHeader("referer").trim();
      if (referer) {
        try {
          reqOrigin = new URL(referer).origin;
        } catch {
          reqOrigin = "";
        }
      }
    }

    if (!reqOrigin || reqOrigin === "null") {
      if (allowMissingOrigin) {
        return { ok: true, reason: "MISSING_ORIGIN_ALLOWED" };
      }
      return { ok: false, reason: "MISSING_ORIGIN" };
    }

    let normalizedOrigin;
    try {
      normalizedOrigin = new URL(reqOrigin).origin;
    } catch {
      return { ok: false, reason: "INVALID_ORIGIN", origin: reqOrigin };
    }

    if (Array.isArray(allowedOrigins) && allowedOrigins.length > 0) {
      const normalizedAllowed = allowedOrigins.map((o) => {
        try {
          return new URL(String(o)).origin;
        } catch {
          return String(o).replace(/\/+$/, "");
        }
      });
      if (normalizedAllowed.includes(normalizedOrigin)) {
        return { ok: true, origin: normalizedOrigin };
      }
      return { ok: false, reason: "ORIGIN_NOT_ALLOWED", origin: normalizedOrigin };
    }

    const host = (getHeader("x-forwarded-host") || getHeader("host")).split(",")[0].trim();
    if (!host) {
      return { ok: false, reason: "MISSING_HOST", origin: normalizedOrigin };
    }

    const proto = (getHeader("x-forwarded-proto") || "").split(",")[0].trim();
    const expectedCandidates = proto
      ? [`${proto}://${host}`]
      : [`https://${host}`, `http://${host}`];

    if (expectedCandidates.includes(normalizedOrigin)) {
      return { ok: true, origin: normalizedOrigin, expected: expectedCandidates[0] };
    }

    return {
      ok: false,
      reason: "ORIGIN_MISMATCH",
      origin: normalizedOrigin,
      expected: expectedCandidates[0],
    };
  }
}

export default Security;
