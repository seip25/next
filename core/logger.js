import fs from "node:fs/promises";
import path from "node:path";
import Config from "./config.js";

const GLOBAL_KEY = "__seipLoggerState";

function getState() {
  if (!globalThis[GLOBAL_KEY]) {
    globalThis[GLOBAL_KEY] = {
      customLogDir: null,
      consoleEcho: false,
    };
  }
  return globalThis[GLOBAL_KEY];
}

const SENSITIVE_KEY_PATTERNS = [
  "password",
  "passwd",
  "pwd",
  "secret",
  "token",
  "apikey",
  "api_key",
  "authorization",
  "cookie",
  "set-cookie",
  "jwt",
  "otp",
  "pin",
  "private_key",
  "privatekey",
  "client_secret",
  "credit_card",
  "card_number",
  "cvv",
  "cvc",
  "ssn",
  "recovery_code",
  "two_factor",
];

const SAFE_EXACT_KEYS = new Set([
  "status",
  "statuscode",
  "code",
  "type",
  "level",
  "method",
  "path",
  "pathname",
  "date",
  "limit",
  "page",
  "pagesize",
  "perpage",
  "sort",
  "search",
  "durationms",
]);

function isSensitiveKey(key) {
  if (!key) return false;
  const lower = String(key).toLowerCase().trim();
  if (SAFE_EXACT_KEYS.has(lower)) return false;
  for (const pattern of SENSITIVE_KEY_PATTERNS) {
    if (lower.includes(pattern)) return true;
  }
  if (lower === "code" || lower === "pass") return true;
  return false;
}

function redactInlineString(str) {
  if (typeof str !== "string") return str;
  let out = str;
  // Redact Bearer / Basic tokens in header-like strings
  out = out.replace(/(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi, "$1 [REDACTED]");
  // Redact sensitive query params embedded in strings or URLs
  out = out.replace(/([?&])([^=&#\s]+)=([^&#\s]*)/gi, (full, sep, rawKey) => {
    let decodedKey = rawKey;
    try {
      decodedKey = decodeURIComponent(rawKey);
    } catch {
      // keep rawKey
    }
    if (isSensitiveKey(decodedKey) || decodedKey.toLowerCase() === "code") {
      return `${sep}${rawKey}=[REDACTED]`;
    }
    return full;
  });
  return out;
}

function serializeError(err, seen) {
  const result = {
    name: err.name || "Error",
    message: redactInlineString(err.message || ""),
  };
  if (err.code !== undefined) result.code = err.code;
  if (err.status !== undefined) result.status = err.status;
  if (err.statusCode !== undefined) result.statusCode = err.statusCode;
  if (typeof err.stack === "string") {
    result.stack = redactInlineString(err.stack);
  }
  if (err.cause !== undefined && !seen.has(err.cause)) {
    result.cause = redactValue(err.cause, seen);
  }
  for (const key of Object.keys(err)) {
    if (key in result) continue;
    result[key] = isSensitiveKey(key) ? "[REDACTED]" : redactValue(err[key], seen);
  }
  return result;
}

function redactValue(value, seen = new WeakSet(), depth = 0) {
  if (value === null || value === undefined) return value;
  const t = typeof value;
  if (t === "string") return redactInlineString(value);
  if (t === "number" || t === "boolean") return value;
  if (t === "bigint") return value.toString();
  if (t === "function") return "[Function]";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof URL) return redactUrl(value.toString());
  if (Buffer.isBuffer(value)) return `[Buffer(${value.length})]`;

  if (depth > 8) return "[MaxDepth]";

  if (typeof value === "object") {
    if (seen.has(value)) return "[Circular]";
    seen.add(value);

    if (value instanceof Error) {
      return serializeError(value, seen);
    }

    if (Array.isArray(value)) {
      return value.map((item) => redactValue(item, seen, depth + 1));
    }

    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (isSensitiveKey(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactValue(v, seen, depth + 1);
      }
    }
    return out;
  }

  return String(value);
}

function redactUrl(urlInput) {
  if (!urlInput) return "";
  const raw = String(urlInput);
  try {
    const isRelative = !/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(raw);
    const parsed = new URL(raw, "http://localhost");
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (isSensitiveKey(key) || key.toLowerCase() === "code") {
        parsed.searchParams.set(key, "[REDACTED]");
      }
    }
    if (isRelative) {
      const search = parsed.search ? parsed.search : "";
      const hash = parsed.hash ? parsed.hash : "";
      return `${parsed.pathname}${search}${hash}`;
    }
    return parsed.toString();
  } catch {
    return redactInlineString(raw);
  }
}

function sanitizeType(type) {
  const cleaned = String(type || "app")
    .trim()
    .toLowerCase()
    .replace(/\.log$/i, "")
    .replace(/[^a-z0-9._-]/g, "_")
    .replace(/^\.+/, "");
  if (!cleaned || cleaned === "." || cleaned === "..") return "app";
  return cleaned;
}

function isValidDateFolder(name) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(name || ""));
}

function getDateFolder(ts) {
  const d = ts instanceof Date ? ts : new Date(ts || Date.now());
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return d.toISOString().slice(0, 10);
}

export class Logger {
  static getLogDir() {
    const state = getState();
    if (state.customLogDir) return state.customLogDir;
    const envDir = process.env.SEIP_LOG_DIR || process.env.LOG_DIR;
    if (envDir && envDir.trim()) return path.resolve(envDir.trim());
    if (Config.isDesktop()) {
      return path.join(Config.userDataDir(), "logs");
    }
    return path.join(process.cwd(), "logs");
  }

  static setLogDir(dir) {
    const state = getState();
    state.customLogDir = dir ? path.resolve(String(dir)) : null;
    return this.getLogDir();
  }

  static setConsoleEcho(enabled) {
    getState().consoleEcho = Boolean(enabled);
  }

  static redact(value) {
    return redactValue(value);
  }

  static redactUrl(urlInput) {
    return redactUrl(urlInput);
  }

  static async write(type = "app", levelOrEntry = "info", message = "", meta = undefined, options = {}) {
    let level = "info";
    let msgText = "";
    let metaPayload = meta;
    let opts = options || {};
    let timestamp = new Date();

    if (typeof levelOrEntry === "object" && levelOrEntry !== null && !(levelOrEntry instanceof Error)) {
      level = String(levelOrEntry.level || "info").toLowerCase();
      msgText = String(levelOrEntry.message || "");
      metaPayload = levelOrEntry.meta;
      if (levelOrEntry.ts) {
        const parsedTs = new Date(levelOrEntry.ts);
        if (!Number.isNaN(parsedTs.getTime())) timestamp = parsedTs;
      }
      if (typeof message === "object" && message !== null) {
        opts = message;
      }
    } else {
      level = String(levelOrEntry || "info").toLowerCase();
      if (message instanceof Error) {
        msgText = message.message || message.name || "Error";
        const errMeta = redactValue(message);
        metaPayload =
          metaPayload && typeof metaPayload === "object" && !(metaPayload instanceof Error)
            ? { error: errMeta, ...redactValue(metaPayload) }
            : { error: errMeta };
      } else {
        msgText = String(message ?? "");
      }
    }

    if (metaPayload instanceof Error) {
      metaPayload = { error: redactValue(metaPayload) };
    }

    const safeType = sanitizeType(type);
    const dateFolder = opts.date && isValidDateFolder(opts.date) ? opts.date : getDateFolder(timestamp);
    const baseDir = opts.logDir ? path.resolve(String(opts.logDir)) : this.getLogDir();
    const targetDir = path.join(baseDir, dateFolder);
    const targetFile = path.join(targetDir, `${safeType}.log`);

    const entry = {
      ts: timestamp.toISOString(),
      level,
      type: safeType,
      message: redactInlineString(msgText),
    };

    if (metaPayload !== undefined && metaPayload !== null) {
      const redactedMeta = redactValue(metaPayload);
      if (
        typeof redactedMeta !== "object" ||
        Array.isArray(redactedMeta) ||
        Object.keys(redactedMeta).length > 0
      ) {
        entry.meta = redactedMeta;
      }
    }

    if (getState().consoleEcho || opts.console === true) {
      const prefix = `[${entry.ts}] [${entry.level.toUpperCase()}] [${entry.type}]`;
      if (entry.level === "error") console.error(prefix, entry.message);
      else if (entry.level === "warn") console.warn(prefix, entry.message);
      else console.log(prefix, entry.message);
    }

    try {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.appendFile(targetFile, `${JSON.stringify(entry)}\n`, "utf8");
    } catch (ioErr) {
      // Logging must never throw an unhandled error that crashes request handling
      if (opts.throwOnError) throw ioErr;
    }

    return {
      ...entry,
      date: dateFolder,
      file: targetFile,
    };
  }

  static async info(message, meta = undefined, options = {}) {
    const type = options?.type || "app";
    return this.write(type, "info", message, meta, options);
  }

  static async warn(message, meta = undefined, options = {}) {
    const type = options?.type || "app";
    return this.write(type, "warn", message, meta, options);
  }

  static async error(messageOrErr, meta = undefined, options = {}) {
    const type = options?.type || "error";
    if (messageOrErr instanceof Error) {
      const baseMeta =
        meta && typeof meta === "object" && !(meta instanceof Error)
          ? { error: redactValue(messageOrErr), ...redactValue(meta) }
          : { error: redactValue(messageOrErr) };
      return this.write(type, "error", messageOrErr.message || "Unhandled error", baseMeta, options);
    }
    return this.write(type, "error", messageOrErr, meta, options);
  }

  static async audit(event, meta = undefined, options = {}) {
    const type = options?.type || "audit";
    return this.write(type, "audit", String(event || "audit"), meta, options);
  }

  static async request(reqOrInfo, meta = undefined, options = {}) {
    const type = options?.type || "request";
    let method = "GET";
    let rawUrl = "/";
    let ip = null;
    let userAgent = null;
    let status = undefined;
    let durationMs = undefined;

    if (typeof reqOrInfo === "string") {
      rawUrl = reqOrInfo;
    } else if (reqOrInfo && typeof reqOrInfo === "object") {
      method = String(reqOrInfo.method || "GET").toUpperCase();
      rawUrl = reqOrInfo.url || reqOrInfo.path || reqOrInfo.pathname || "/";
      status = reqOrInfo.status ?? reqOrInfo.statusCode;
      durationMs = reqOrInfo.durationMs;
      ip = reqOrInfo.ip || null;
      userAgent = reqOrInfo.userAgent || null;

      if (reqOrInfo.headers) {
        if (typeof reqOrInfo.headers.get === "function") {
          ip = ip || reqOrInfo.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || reqOrInfo.headers.get("x-real-ip") || null;
          userAgent = userAgent || reqOrInfo.headers.get("user-agent") || null;
        } else if (typeof reqOrInfo.headers === "object") {
          const xff = reqOrInfo.headers["x-forwarded-for"];
          ip = ip || (typeof xff === "string" ? xff.split(",")[0].trim() : null) || reqOrInfo.headers["x-real-ip"] || null;
          userAgent = userAgent || reqOrInfo.headers["user-agent"] || null;
        }
      }
    }

    const safeUrl = redactUrl(rawUrl);
    const reqMeta = {
      method,
      url: safeUrl,
      ...(status !== undefined ? { status } : {}),
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(ip ? { ip } : {}),
      ...(userAgent ? { userAgent } : {}),
      ...(meta && typeof meta === "object" ? meta : {}),
    };

    const statusSuffix = status !== undefined ? ` -> ${status}` : "";
    return this.write(type, "info", `${method} ${safeUrl}${statusSuffix}`, reqMeta, options);
  }

  static async listLogs(options = {}) {
    const baseDir = options.logDir ? path.resolve(String(options.logDir)) : this.getLogDir();
    const filterDate = options.date && isValidDateFolder(options.date) ? options.date : null;
    const filterType = options.type ? sanitizeType(options.type) : null;
    const filterLevel = options.level ? String(options.level).toLowerCase().trim() : null;
    const search = options.search ? String(options.search).toLowerCase().trim() : "";
    const limit = Math.max(1, Math.min(2000, Number(options.limit) || 200));

    let dirEntries = [];
    try {
      dirEntries = await fs.readdir(baseDir, { withFileTypes: true });
    } catch {
      return { logDir: baseDir, dates: [], files: [], entries: [], total: 0 };
    }

    const dates = dirEntries
      .filter((d) => d.isDirectory() && isValidDateFolder(d.name))
      .map((d) => d.name)
      .sort((a, b) => b.localeCompare(a));

    const targetDates = filterDate ? dates.filter((d) => d === filterDate) : dates;
    const files = [];
    const collected = [];

    for (const dateName of targetDates) {
      const dateDir = path.join(baseDir, dateName);
      let logFiles = [];
      try {
        logFiles = await fs.readdir(dateDir, { withFileTypes: true });
      } catch {
        continue;
      }

      const sortedFiles = logFiles
        .filter((f) => f.isFile() && f.name.endsWith(".log"))
        .map((f) => f.name)
        .sort();

      for (const filename of sortedFiles) {
        const fileType = sanitizeType(filename);
        if (filterType && fileType !== filterType) continue;

        const fullPath = path.join(dateDir, filename);
        let stat;
        try {
          stat = await fs.stat(fullPath);
        } catch {
          continue;
        }

        files.push({
          date: dateName,
          type: fileType,
          filename,
          path: fullPath,
          size: stat.size,
          updatedAt: stat.mtime.toISOString(),
        });

        let content = "";
        try {
          content = await fs.readFile(fullPath, "utf8");
        } catch {
          continue;
        }

        const rawLines = content.split(/\r?\n/);
        for (let i = rawLines.length - 1; i >= 0; i--) {
          const line = rawLines[i].trim();
          if (!line) continue;

          let parsed;
          try {
            parsed = JSON.parse(line);
          } catch {
            parsed = {
              ts: stat.mtime.toISOString(),
              level: fileType === "error" ? "error" : "info",
              type: fileType,
              message: redactInlineString(line),
            };
          }

          const entry = {
            ts: parsed.ts || stat.mtime.toISOString(),
            date: dateName,
            type: parsed.type || fileType,
            level: String(parsed.level || "info").toLowerCase(),
            message: String(parsed.message || ""),
            ...(parsed.meta !== undefined ? { meta: parsed.meta } : {}),
          };

          if (filterLevel && entry.level !== filterLevel) continue;
          if (search) {
            const haystack = `${entry.level} ${entry.type} ${entry.message} ${
              entry.meta ? JSON.stringify(entry.meta) : ""
            }`.toLowerCase();
            if (!haystack.includes(search)) continue;
          }

          collected.push(entry);
        }
      }
    }

    collected.sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
    const total = collected.length;
    const entries = collected.slice(0, limit);

    return {
      logDir: baseDir,
      dates,
      files,
      entries,
      total,
    };
  }

  static async clearLogs(options = {}) {
    const baseDir = options.logDir ? path.resolve(String(options.logDir)) : this.getLogDir();
    const filterDate = options.date && isValidDateFolder(options.date) ? options.date : null;
    const filterType = options.type ? sanitizeType(options.type) : null;

    let deletedFiles = 0;
    let deletedDates = 0;

    let dirEntries = [];
    try {
      dirEntries = await fs.readdir(baseDir, { withFileTypes: true });
    } catch {
      return { logDir: baseDir, deletedFiles: 0, deletedDates: 0 };
    }

    const dates = dirEntries
      .filter((d) => d.isDirectory() && isValidDateFolder(d.name))
      .map((d) => d.name);

    const targetDates = filterDate ? dates.filter((d) => d === filterDate) : dates;

    for (const dateName of targetDates) {
      const dateDir = path.join(baseDir, dateName);
      if (filterType) {
        const targetFile = path.join(dateDir, `${filterType}.log`);
        try {
          await fs.unlink(targetFile);
          deletedFiles++;
        } catch {
          // file not found
        }
        try {
          const remaining = await fs.readdir(dateDir);
          if (remaining.length === 0) {
            await fs.rmdir(dateDir);
            deletedDates++;
          }
        } catch {
          // ignore
        }
      } else {
        let logFiles = [];
        try {
          logFiles = await fs.readdir(dateDir, { withFileTypes: true });
        } catch {
          continue;
        }
        deletedFiles += logFiles.filter((f) => f.isFile()).length;
        try {
          await fs.rm(dateDir, { recursive: true, force: true });
          deletedDates++;
        } catch {
          // ignore
        }
      }
    }

    return {
      logDir: baseDir,
      deletedFiles,
      deletedDates,
    };
  }
}

export default Logger;
