import { createHmac, createHash, timingSafeEqual, randomBytes, randomUUID } from "node:crypto";

function toRawBody(payload) {
  if (Buffer.isBuffer(payload)) return payload.toString("utf8");
  if (typeof payload === "string") return payload;
  if (payload === null || payload === undefined) return "";
  return JSON.stringify(payload);
}

function safeTimingEqualHex(aHex, bHex) {
  if (typeof aHex !== "string" || typeof bHex !== "string") return false;
  const a = aHex.trim().toLowerCase();
  const b = bHex.trim().toLowerCase();
  if (!/^[a-f0-9]+$/.test(a) || !/^[a-f0-9]+$/.test(b)) return false;
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

function extractHeaderValue(headerOrRequest, headerNames) {
  if (typeof headerOrRequest === "string") return headerOrRequest;
  const hdrs = headerOrRequest?.headers || headerOrRequest;
  if (!hdrs) return "";
  for (const name of headerNames) {
    if (typeof hdrs.get === "function") {
      const val = hdrs.get(name);
      if (val) return val;
    } else if (typeof hdrs === "object") {
      const val = hdrs[name] || hdrs[name.toLowerCase()];
      if (val) return String(val);
    }
  }
  return "";
}

export class Webhooks {
  /**
   * Signs a webhook payload using HMAC-SHA256.
   * Returns `t=<unix>,v1=<hex>` by default (or `sha256=<hex>` when format === "sha256").
   * @param {string|Buffer|Object} payload
   * @param {string} secret
   * @param {Object} [options={}]
   * @returns {string}
   */
  static sign(payload, secret, options = {}) {
    if (!secret) {
      throw new Error("[WEBHOOK ERROR] Webhook secret is required.");
    }
    const raw = toRawBody(payload);
    if (options.format === "sha256") {
      const sig = createHmac("sha256", String(secret)).update(raw, "utf8").digest("hex");
      return `sha256=${sig}`;
    }
    const timestamp =
      options.timestamp !== undefined
        ? Number(options.timestamp)
        : Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", String(secret))
      .update(`${timestamp}.${raw}`, "utf8")
      .digest("hex");
    return `t=${timestamp},v1=${sig}`;
  }

  /**
   * Verifies a webhook signature supporting both `t=...,v1=...` (with replay window)
   * and `sha256=...` (or raw hex digest) formats using constant-time comparison.
   * @param {string|Buffer|Object} payload
   * @param {string|Request|Headers} signatureOrRequest
   * @param {string} secret
   * @param {Object} [options={}]
   * @returns {{ valid: boolean, timestamp?: number, scheme?: string, reason?: string }}
   */
  static verify(payload, signatureOrRequest, secret, options = {}) {
    if (!secret) {
      return { valid: false, reason: "MISSING_SECRET" };
    }
    const {
      toleranceSeconds = 300,
      nowSeconds = Math.floor(Date.now() / 1000),
      headerName = null,
    } = options;

    const headerNames = headerName
      ? [headerName]
      : ["x-webhook-signature", "x-hub-signature-256", "stripe-signature", "x-signature"];
    const header = extractHeaderValue(signatureOrRequest, headerNames).trim();
    if (!header) {
      return { valid: false, reason: "MISSING_SIGNATURE" };
    }

    const raw = toRawBody(payload);

    // Format 1: Stripe / SEIP timestamped `t=12345,v1=<hex>`
    if (header.includes("t=") && header.includes("v1=")) {
      const parts = header.split(",").map((s) => s.trim());
      let ts = NaN;
      const v1List = [];
      for (const part of parts) {
        const eq = part.indexOf("=");
        if (eq === -1) continue;
        const k = part.slice(0, eq).trim();
        const v = part.slice(eq + 1).trim();
        if (k === "t") ts = Number(v);
        else if (k === "v1") v1List.push(v);
      }
      if (!Number.isFinite(ts) || v1List.length === 0) {
        return { valid: false, reason: "MALFORMED_SIGNATURE" };
      }
      if (toleranceSeconds > 0 && Math.abs(nowSeconds - ts) > toleranceSeconds) {
        return { valid: false, timestamp: ts, scheme: "t-v1", reason: "TIMESTAMP_EXPIRED" };
      }
      const expected = createHmac("sha256", String(secret))
        .update(`${ts}.${raw}`, "utf8")
        .digest("hex");
      const matched = v1List.some((sig) => safeTimingEqualHex(sig, expected));
      return matched
        ? { valid: true, timestamp: ts, scheme: "t-v1" }
        : { valid: false, timestamp: ts, scheme: "t-v1", reason: "SIGNATURE_MISMATCH" };
    }

    // Format 2: GitHub `sha256=<hex>` or plain hex
    const rawHex = header.startsWith("sha256=") ? header.slice(7).trim() : header;
    const expectedSha256 = createHmac("sha256", String(secret))
      .update(raw, "utf8")
      .digest("hex");
    if (safeTimingEqualHex(rawHex, expectedSha256)) {
      return { valid: true, scheme: "sha256" };
    }
    return { valid: false, scheme: "sha256", reason: "SIGNATURE_MISMATCH" };
  }

  /**
   * Sends a signed JSON webhook POST with retries and exponential backoff.
   * @param {string} url
   * @param {Object} payload
   * @param {Object} [options={}]
   */
  static async send(url, payload, options = {}) {
    const parsedUrl = new URL(String(url));
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      throw new Error(`[WEBHOOK ERROR] Unsupported webhook URL protocol: ${parsedUrl.protocol}`);
    }

    const {
      secret = "",
      event = "webhook.event",
      id = randomUUID(),
      raw = false,
      retries = 3,
      backoffMs = 300,
      timeoutMs = 10000,
      headers: customHeaders = {},
      fetchImpl = globalThis.fetch,
    } = options;

    if (typeof fetchImpl !== "function") {
      throw new Error("[WEBHOOK ERROR] global fetch is not available.");
    }

    const envelope = raw
      ? payload
      : {
          id,
          event,
          created_at: new Date().toISOString(),
          data: payload,
        };
    const body = JSON.stringify(envelope);

    const headers = {
      "Content-Type": "application/json",
      "X-Webhook-Id": id,
      "X-Webhook-Event": event,
      ...customHeaders,
    };

    if (secret) {
      const ts = Math.floor(Date.now() / 1000);
      headers["X-Webhook-Timestamp"] = String(ts);
      headers["X-Webhook-Signature"] = this.sign(body, secret, { timestamp: ts });
    }

    let lastStatus = 0;
    let lastError = null;
    let responseText = "";
    const maxAttempts = Math.max(1, Number(retries) || 1);

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await fetchImpl(parsedUrl.toString(), {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.timeout(timeoutMs),
        });
        lastStatus = res.status;
        responseText = await res.text().catch(() => "");
        if (res.ok) {
          return { ok: true, status: res.status, attempts: attempt, id, responseText };
        }
        lastError = `HTTP ${res.status}`;
      } catch (err) {
        lastError = err?.message || "Network error";
      }

      if (attempt < maxAttempts) {
        const delay = backoffMs * Math.pow(2, attempt - 1);
        await new Promise((r) => setTimeout(r, delay));
      }
    }

    return {
      ok: false,
      status: lastStatus,
      attempts: maxAttempts,
      id,
      error: lastError || "Webhook delivery failed",
      responseText,
    };
  }
}

export class ApiKey {
  /**
   * Generates a new API key + lookup prefix + hashed secret for storage.
   * Store only `prefix` and `hash` in the database; return `key` once to the user.
   * @param {Object} [options={}]
   * @returns {{ key: string, prefix: string, hash: string }}
   */
  static generate(options = {}) {
    const {
      prefix = "seip_live",
      bytes = 24,
      pepper = process.env.API_KEY_PEPPER || "",
    } = options;
    const cleanPrefix = String(prefix || "seip_live").replace(/[^a-zA-Z0-9_-]/g, "_");
    const secretPart = randomBytes(Math.max(16, Number(bytes) || 24)).toString("base64url");
    const key = `${cleanPrefix}_${secretPart}`;
    const displayPrefix = key.slice(0, Math.min(key.length, cleanPrefix.length + 7));
    return {
      key,
      prefix: displayPrefix,
      hash: this.hash(key, pepper),
    };
  }

  /**
   * Hashes an API key with SHA-256 (or HMAC-SHA256 when pepper is configured).
   * @param {string} rawKey
   * @param {string} [pepper=""]
   * @returns {string}
   */
  static hash(rawKey, pepper = process.env.API_KEY_PEPPER || "") {
    const val = String(rawKey || "");
    if (!val) return "";
    if (pepper) {
      return createHmac("sha256", String(pepper)).update(val, "utf8").digest("hex");
    }
    return createHash("sha256").update(val, "utf8").digest("hex");
  }

  /**
   * Constant-time verification of a raw API key against a stored hash.
   * @param {string} rawKey
   * @param {string} storedHash
   * @param {string} [pepper]
   * @returns {boolean}
   */
  static verify(rawKey, storedHash, pepper = process.env.API_KEY_PEPPER || "") {
    if (!rawKey || !storedHash) return false;
    const computed = this.hash(rawKey, pepper);
    return safeTimingEqualHex(computed, String(storedHash));
  }

  /**
   * Extracts an API key from `X-Api-Key` or `Authorization: Bearer ...` headers.
   * @param {Request|Headers|Record<string,string>} requestOrHeaders
   * @returns {string|null}
   */
  static extract(requestOrHeaders) {
    const hdrs = requestOrHeaders?.headers || requestOrHeaders;
    if (!hdrs) return null;
    const get = (name) =>
      typeof hdrs.get === "function"
        ? hdrs.get(name)
        : hdrs[name] || hdrs[name.toLowerCase()] || null;

    const direct = get("x-api-key");
    if (direct && String(direct).trim()) return String(direct).trim();

    const auth = get("authorization");
    if (auth && /^Bearer\s+/i.test(String(auth))) {
      const token = String(auth).replace(/^Bearer\s+/i, "").trim();
      return token || null;
    }
    return null;
  }

  /**
   * Checks whether an API key record grants the required scope (supports `*` and `resource:*`).
   * @param {{ scopes?: string[]|string }} keyRecord
   * @param {string} requiredScope
   * @returns {boolean}
   */
  static hasScope(keyRecord, requiredScope) {
    if (!requiredScope) return true;
    const rawScopes = keyRecord?.scopes;
    let scopes = [];
    if (Array.isArray(rawScopes)) {
      scopes = rawScopes;
    } else if (typeof rawScopes === "string") {
      try {
        const parsed = JSON.parse(rawScopes);
        scopes = Array.isArray(parsed) ? parsed : rawScopes.split(/[,\s]+/);
      } catch {
        scopes = rawScopes.split(/[,\s]+/);
      }
    }
    const granted = scopes.map((s) => String(s).trim()).filter(Boolean);
    if (granted.includes("*")) return true;
    if (granted.includes(requiredScope)) return true;
    const [ns] = String(requiredScope).split(":");
    if (ns && granted.includes(`${ns}:*`)) return true;
    return false;
  }
}

export default { Webhooks, ApiKey };
