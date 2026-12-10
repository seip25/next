import fs from "node:fs";
import net from "node:net";
import tls from "node:tls";
import path from "node:path";

const GLOBAL_KEY = "__seipCacheState";

function getState() {
  if (!globalThis[GLOBAL_KEY]) {
    globalThis[GLOBAL_KEY] = {
      customPrefix: null,
      pkgNameCache: new Map(),
      store: new Map(),
      tagIndex: new Map(),
      inflight: new Map(),
      maxEntries: 1000,
      defaultTtlSeconds: 300,
      hits: 0,
      misses: 0,
      driverOverride: null, // "memory" | "redis" | null
      redisConfig: null,
      redisClient: null,
    };
  }
  return globalThis[GLOBAL_KEY];
}

function sanitizePrefix(raw) {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/^@/, "")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function readPackageNameFromCwd(cwd) {
  const state = getState();
  if (state.pkgNameCache.has(cwd)) {
    return state.pkgNameCache.get(cwd);
  }
  let resolved = "";
  try {
    const pkgPath = path.join(cwd, "package.json");
    if (fs.existsSync(pkgPath)) {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      if (parsed && typeof parsed.name === "string") {
        resolved = sanitizePrefix(parsed.name);
      }
    }
  } catch {
    resolved = "";
  }
  state.pkgNameCache.set(cwd, resolved);
  return resolved;
}

function parseRedisUrl(urlStr) {
  const parsed = new URL(urlStr);
  const useTls = parsed.protocol === "rediss:";
  const dbPath = parsed.pathname ? parsed.pathname.replace(/^\//, "") : "";
  const db = dbPath ? Number.parseInt(dbPath, 10) || 0 : 0;
  return {
    url: urlStr,
    host: parsed.hostname || "127.0.0.1",
    port: Number(parsed.port) || (useTls ? 6380 : 6379),
    username: parsed.username ? decodeURIComponent(parsed.username) : "",
    password: parsed.password ? decodeURIComponent(parsed.password) : "",
    db,
    tls: useTls,
  };
}

function redactRedisUrl(urlStr) {
  if (!urlStr) return "";
  try {
    const u = new URL(urlStr);
    if (u.password) u.password = "***";
    return u.toString();
  } catch {
    return "[redis]";
  }
}

function encodeRespCommand(args) {
  const chunks = [Buffer.from(`*${args.length}\r\n`, "utf8")];
  for (const arg of args) {
    const buf = Buffer.isBuffer(arg) ? arg : Buffer.from(String(arg ?? ""), "utf8");
    chunks.push(Buffer.from(`$${buf.length}\r\n`, "utf8"));
    chunks.push(buf);
    chunks.push(Buffer.from("\r\n", "utf8"));
  }
  return Buffer.concat(chunks);
}

/**
 * Parses one complete RESP2 value from buffer starting at offset 0.
 * Returns { value, restOffset } or { value: null, isError: true, error, restOffset } or null if incomplete.
 */
function tryParseResp(buf) {
  if (buf.length < 3) return null;
  const lineEnd = buf.indexOf("\r\n");
  if (lineEnd === -1) return null;

  const prefix = String.fromCharCode(buf[0]);
  const header = buf.subarray(1, lineEnd).toString("utf8");
  let offset = lineEnd + 2;

  if (prefix === "+") {
    return { value: header, restOffset: offset };
  }

  if (prefix === "-") {
    const err = new Error(header);
    err.name = "RedisError";
    return { error: err, restOffset: offset };
  }

  if (prefix === ":") {
    return { value: Number.parseInt(header, 10), restOffset: offset };
  }

  if (prefix === "$") {
    const len = Number.parseInt(header, 10);
    if (len === -1) {
      return { value: null, restOffset: offset };
    }
    if (Number.isNaN(len) || len < 0) {
      return { error: new Error(`Invalid RESP bulk length: ${header}`), restOffset: offset };
    }
    if (buf.length < offset + len + 2) return null;
    const value = buf.subarray(offset, offset + len).toString("utf8");
    return { value, restOffset: offset + len + 2 };
  }

  if (prefix === "*") {
    const count = Number.parseInt(header, 10);
    if (count === -1) {
      return { value: null, restOffset: offset };
    }
    if (Number.isNaN(count) || count < 0) {
      return { error: new Error(`Invalid RESP array count: ${header}`), restOffset: offset };
    }
    const items = [];
    for (let i = 0; i < count; i++) {
      const parsed = tryParseResp(buf.subarray(offset));
      if (!parsed) return null;
      if (parsed.error) return { error: parsed.error, restOffset: offset + parsed.restOffset };
      items.push(parsed.value);
      offset += parsed.restOffset;
    }
    return { value: items, restOffset: offset };
  }

  return { error: new Error(`Unsupported RESP prefix: ${prefix}`), restOffset: offset };
}

class RespRedisClient {
  constructor(config) {
    this.config = config;
    this.socket = null;
    this.connecting = null;
    this.buffer = Buffer.alloc(0);
    this.queue = [];
    this.timeoutMs = Number(config.timeoutMs) || 5000;
  }

  async connect() {
    if (this.socket && !this.socket.destroyed && this.socket.writable) {
      return this.socket;
    }
    if (this.connecting) return this.connecting;

    this.connecting = new Promise((resolve, reject) => {
      const { host, port, useTls, tls: tlsFlag, username, password, db } = this.config;
      const isTls = Boolean(useTls || tlsFlag);
      const sock = isTls
        ? tls.connect({ host, port, servername: host })
        : net.createConnection({ host, port });

      let settled = false;
      const connectTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          sock.destroy();
          this.connecting = null;
          reject(new Error(`Redis connection timed out (${host}:${port})`));
        }
      }, this.timeoutMs);

      const onError = (err) => {
        clearTimeout(connectTimer);
        if (!settled) {
          settled = true;
          this.connecting = null;
          reject(err);
        } else {
          this.failPending(err);
        }
      };

      sock.on("error", onError);

      sock.on("data", (chunk) => {
        this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
        this.drainBuffer();
      });

      sock.on("close", () => {
        if (this.socket === sock) {
          this.socket = null;
          this.buffer = Buffer.alloc(0);
        }
        this.failPending(new Error("Redis connection closed"));
      });

      sock.once(isTls ? "secureConnect" : "connect", async () => {
        clearTimeout(connectTimer);
        try {
          if (password) {
            if (username) {
              await this.sendDirect(sock, ["AUTH", username, password]);
            } else {
              await this.sendDirect(sock, ["AUTH", password]);
            }
          }
          if (db > 0) {
            await this.sendDirect(sock, ["SELECT", String(db)]);
          }
          this.socket = sock;
          this.connecting = null;
          if (this.queue.length === 0) sock.unref();
          settled = true;
          resolve(sock);
        } catch (authErr) {
          this.connecting = null;
          sock.destroy();
          this.socket = null;
          settled = true;
          reject(authErr);
        }
      });
    });

    return this.connecting;
  }

  drainBuffer() {
    while (this.queue.length > 0 && this.buffer.length > 0) {
      const parsed = tryParseResp(this.buffer);
      if (!parsed) break;
      this.buffer = this.buffer.subarray(parsed.restOffset);
      const pending = this.queue.shift();
      if (pending.timer) clearTimeout(pending.timer);
      if (parsed.error) pending.reject(parsed.error);
      else pending.resolve(parsed.value);
    }
    if (this.queue.length === 0 && this.socket && !this.socket.destroyed) {
      this.socket.unref();
    }
  }

  failPending(err) {
    while (this.queue.length > 0) {
      const pending = this.queue.shift();
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(err);
    }
  }

  sendDirect(sock, args) {
    return new Promise((resolve, reject) => {
      sock.ref();
      const timer = setTimeout(() => {
        const idx = this.queue.findIndex((p) => p.resolve === resolve);
        if (idx !== -1) this.queue.splice(idx, 1);
        reject(new Error(`Redis command ${args[0]} timed out`));
      }, this.timeoutMs);

      this.queue.push({ resolve, reject, timer });
      try {
        sock.write(encodeRespCommand(args));
      } catch (err) {
        clearTimeout(timer);
        const idx = this.queue.findIndex((p) => p.resolve === resolve);
        if (idx !== -1) this.queue.splice(idx, 1);
        reject(err);
      }
    });
  }

  async command(args) {
    const sock = await this.connect();
    return this.sendDirect(sock, args);
  }

  close() {
    if (this.socket && !this.socket.destroyed) {
      this.socket.destroy();
    }
    this.socket = null;
    this.connecting = null;
    this.buffer = Buffer.alloc(0);
    this.failPending(new Error("Redis client disconnected"));
  }
}

function getEffectiveRedisConfig() {
  const state = getState();
  if (state.driverOverride === "memory") return null;
  if (state.redisConfig) return state.redisConfig;
  const envUrl = process.env.REDIS_URL;
  if (envUrl && envUrl.trim()) {
    return parseRedisUrl(envUrl.trim());
  }
  return null;
}

function getRedisClient() {
  const cfg = getEffectiveRedisConfig();
  if (!cfg) return null;
  const state = getState();
  const currentKey = `${cfg.host}:${cfg.port}:${cfg.db}:${cfg.tls ? 1 : 0}:${cfg.password || ""}`;
  if (!state.redisClient || state.redisClient._cfgKey !== currentKey) {
    if (state.redisClient) state.redisClient.close();
    const client = new RespRedisClient(cfg);
    client._cfgKey = currentKey;
    state.redisClient = client;
  }
  return state.redisClient;
}

function cleanupExpiredFromMemory(state) {
  const now = Date.now();
  for (const [k, entry] of state.store.entries()) {
    if (entry.expiresAt !== null && now >= entry.expiresAt) {
      deleteFromMemory(state, k);
    }
  }
}

function deleteFromMemory(state, fullKey) {
  const existing = state.store.get(fullKey);
  if (!existing) return false;
  state.store.delete(fullKey);
  if (Array.isArray(existing.tags)) {
    for (const tag of existing.tags) {
      const set = state.tagIndex.get(tag);
      if (set) {
        set.delete(fullKey);
        if (set.size === 0) state.tagIndex.delete(tag);
      }
    }
  }
  return true;
}

function evictIfNeeded(state) {
  if (state.store.size < state.maxEntries) return;
  cleanupExpiredFromMemory(state);
  while (state.store.size >= state.maxEntries) {
    const oldestKey = state.store.keys().next().value;
    if (oldestKey === undefined) break;
    deleteFromMemory(state, oldestKey);
  }
}

async function tryNextRevalidate(tags, mode = "revalidate", profile = "max") {
  if (!tags || tags.length === 0) return;
  try {
    const nextCache = await import("next/cache");
    for (const t of tags) {
      if (mode === "update" && typeof nextCache.updateTag === "function") {
        nextCache.updateTag(t);
      } else if (typeof nextCache.revalidateTag === "function") {
        nextCache.revalidateTag(t, profile);
      }
    }
  } catch {
    // Safe fallback outside Next.js request context / CLI / tests
  }
}

export class Cache {
  static prefix() {
    const state = getState();
    if (state.customPrefix) return state.customPrefix;
    const envPrefix = process.env.CACHE_PREFIX || process.env.APP_NAME;
    const sanitizedEnv = sanitizePrefix(envPrefix);
    if (sanitizedEnv) return sanitizedEnv;
    const pkgName = readPackageNameFromCwd(process.cwd());
    if (pkgName) return pkgName;
    return "seip";
  }

  static setPrefix(prefix) {
    const state = getState();
    const cleaned = sanitizePrefix(prefix);
    state.customPrefix = cleaned || null;
    return this.prefix();
  }

  static configure(options = {}) {
    const state = getState();
    if (options.prefix !== undefined) {
      this.setPrefix(options.prefix);
    }
    if (options.maxEntries !== undefined) {
      state.maxEntries = Math.max(1, Number(options.maxEntries) || 1000);
    }
    if (options.defaultTtl !== undefined) {
      state.defaultTtlSeconds = Math.max(0, Number(options.defaultTtl) || 300);
    }
    if (options.driver === "memory") {
      state.driverOverride = "memory";
      if (state.redisClient) {
        state.redisClient.close();
        state.redisClient = null;
      }
      state.redisConfig = null;
    } else if (options.url || options.host || options.driver === "redis") {
      state.driverOverride = "redis";
      if (state.redisClient) {
        state.redisClient.close();
        state.redisClient = null;
      }
      if (options.url) {
        state.redisConfig = { ...parseRedisUrl(options.url), timeoutMs: options.timeoutMs };
      } else if (options.host) {
        state.redisConfig = {
          url: `redis://${options.host}:${options.port || 6379}/${options.db || 0}`,
          host: options.host,
          port: Number(options.port) || 6379,
          username: options.username || "",
          password: options.password || "",
          db: Number(options.db) || 0,
          tls: Boolean(options.tls),
          timeoutMs: options.timeoutMs,
        };
      }
    } else if (options.driver === null) {
      state.driverOverride = null;
      state.redisConfig = null;
      if (state.redisClient) {
        state.redisClient.close();
        state.redisClient = null;
      }
    }
    return this.stats();
  }

  static driver() {
    return getEffectiveRedisConfig() ? "redis" : "memory";
  }

  static tag(name) {
    const p = this.prefix();
    const raw = String(name || "").trim();
    if (!raw) return p;
    if (raw === p || raw.startsWith(`${p}:`)) return raw;
    return `${p}:${raw}`;
  }

  static tags(...items) {
    const out = [];
    const seen = new Set();
    const pushItem = (item) => {
      if (!item) return;
      if (Array.isArray(item)) {
        for (const sub of item) pushItem(sub);
        return;
      }
      let resolved = "";
      if (typeof item === "function" && typeof item.getCacheTag === "function") {
        resolved = item.getCacheTag();
      } else if (typeof item === "string") {
        resolved = this.tag(item);
      } else if (typeof item === "object" && typeof item.tag === "string") {
        resolved = this.tag(item.tag);
      }
      if (resolved && !seen.has(resolved)) {
        seen.add(resolved);
        out.push(resolved);
      }
    };
    for (const item of items) pushItem(item);
    return out;
  }

  static key(...parts) {
    const p = this.prefix();
    const clean = parts
      .flat()
      .map((part) => String(part ?? "").trim())
      .filter(Boolean);
    if (clean.length === 0) return p;
    if (clean[0] === p || clean[0].startsWith(`${p}:`)) {
      return clean.join(":");
    }
    return `${p}:${clean.join(":")}`;
  }

  static async applyTags(...tagsInput) {
    const resolved = this.tags(...tagsInput);
    if (resolved.length === 0) return [];
    try {
      const nextCache = await import("next/cache");
      if (typeof nextCache.cacheTag === "function") {
        nextCache.cacheTag(...resolved);
      }
    } catch {
      // Safe fallback outside Next.js "use cache" context
    }
    return resolved;
  }

  static async life(profile) {
    if (!profile) return;
    try {
      const nextCache = await import("next/cache");
      if (typeof nextCache.cacheLife === "function") {
        nextCache.cacheLife(profile);
      }
    } catch {
      // Safe fallback outside Next.js "use cache" context
    }
  }

  static async get(key) {
    const state = getState();
    const fullKey = this.key(key);
    const redis = getRedisClient();

    if (redis) {
      const raw = await redis.command(["GET", fullKey]);
      if (raw === null || raw === undefined) {
        state.misses++;
        return null;
      }
      state.hits++;
      try {
        return JSON.parse(raw);
      } catch {
        return raw;
      }
    }

    const entry = state.store.get(fullKey);
    if (!entry) {
      state.misses++;
      return null;
    }
    if (entry.expiresAt !== null && Date.now() >= entry.expiresAt) {
      deleteFromMemory(state, fullKey);
      state.misses++;
      return null;
    }
    // Refresh LRU order
    state.store.delete(fullKey);
    state.store.set(fullKey, entry);
    state.hits++;
    return entry.value;
  }

  static async set(key, value, options = {}) {
    const state = getState();
    const fullKey = this.key(key);
    const opts = typeof options === "number" ? { ttl: options } : options || {};
    const ttl = opts.ttl !== undefined ? Number(opts.ttl) : state.defaultTtlSeconds;
    const tags = this.tags(opts.tags || []);
    const redis = getRedisClient();

    if (redis) {
      const serialized = JSON.stringify(value === undefined ? null : value);
      if (ttl > 0) {
        await redis.command(["SET", fullKey, serialized, "EX", String(Math.ceil(ttl))]);
      } else {
        await redis.command(["SET", fullKey, serialized]);
      }
      for (const tag of tags) {
        const tagSetKey = this.key("__tag", tag);
        await redis.command(["SADD", tagSetKey, fullKey]);
        if (ttl > 0) {
          await redis.command(["EXPIRE", tagSetKey, String(Math.ceil(ttl) + 60)]);
        }
      }
      return true;
    }

    evictIfNeeded(state);
    if (state.store.has(fullKey)) {
      deleteFromMemory(state, fullKey);
    }
    const expiresAt = ttl > 0 ? Date.now() + ttl * 1000 : null;
    state.store.set(fullKey, { value, expiresAt, tags });
    for (const tag of tags) {
      let set = state.tagIndex.get(tag);
      if (!set) {
        set = new Set();
        state.tagIndex.set(tag, set);
      }
      set.add(fullKey);
    }
    return true;
  }

  static async has(key) {
    const val = await this.get(key);
    return val !== null;
  }

  static async del(key) {
    const state = getState();
    const fullKey = this.key(key);
    const redis = getRedisClient();

    if (redis) {
      const deleted = await redis.command(["DEL", fullKey]);
      return Number(deleted) > 0;
    }
    return deleteFromMemory(state, fullKey);
  }

  static async remember(key, ttlOrOptions, factory, extraOptions = {}) {
    const state = getState();
    const fullKey = this.key(key);
    const cached = await this.get(key);
    if (cached !== null) return cached;

    if (state.inflight.has(fullKey)) {
      return state.inflight.get(fullKey);
    }

    const opts =
      typeof ttlOrOptions === "number"
        ? { ttl: ttlOrOptions, ...extraOptions }
        : { ...(ttlOrOptions || {}), ...extraOptions };

    const promise = (async () => {
      try {
        const value = await factory();
        if (value !== undefined) {
          await this.set(key, value, opts);
        }
        return value;
      } finally {
        state.inflight.delete(fullKey);
      }
    })();

    state.inflight.set(fullKey, promise);
    return promise;
  }

  static async _invalidateStoreTag(resolvedTag) {
    const state = getState();
    const redis = getRedisClient();
    let count = 0;

    if (redis) {
      const tagSetKey = this.key("__tag", resolvedTag);
      const members = await redis.command(["SMEMBERS", tagSetKey]);
      if (Array.isArray(members) && members.length > 0) {
        const deleted = await redis.command(["DEL", ...members, tagSetKey]);
        count = Number(deleted) || 0;
      } else {
        await redis.command(["DEL", tagSetKey]);
      }
      return count;
    }

    const set = state.tagIndex.get(resolvedTag);
    if (set) {
      for (const fullKey of Array.from(set)) {
        if (deleteFromMemory(state, fullKey)) count++;
      }
      state.tagIndex.delete(resolvedTag);
    }
    return count;
  }

  static async invalidateTag(tagInput) {
    const [resolvedTag] = this.tags(tagInput);
    if (!resolvedTag) return 0;
    const count = await this._invalidateStoreTag(resolvedTag);
    await tryNextRevalidate([resolvedTag], "revalidate", "max");
    return count;
  }

  static async revalidate(tagsOrModels, profile = "max") {
    const resolved = this.tags(tagsOrModels);
    if (resolved.length === 0) return [];
    for (const t of resolved) {
      await this._invalidateStoreTag(t);
    }
    await tryNextRevalidate(resolved, "revalidate", profile);
    return resolved;
  }

  static async update(tagsOrModels) {
    const resolved = this.tags(tagsOrModels);
    if (resolved.length === 0) return [];
    for (const t of resolved) {
      await this._invalidateStoreTag(t);
    }
    await tryNextRevalidate(resolved, "update", "max");
    return resolved;
  }

  static async clear() {
    const state = getState();
    const prefix = this.prefix();
    const redis = getRedisClient();

    if (redis) {
      let cursor = "0";
      let deleted = 0;
      const pattern = `${prefix}:*`;
      do {
        const res = await redis.command(["SCAN", cursor, "MATCH", pattern, "COUNT", "200"]);
        if (!Array.isArray(res) || res.length < 2) break;
        cursor = String(res[0]);
        const keys = Array.isArray(res[1]) ? res[1] : [];
        if (keys.length > 0) {
          const n = await redis.command(["DEL", ...keys]);
          deleted += Number(n) || 0;
        }
      } while (cursor !== "0");
      state.hits = 0;
      state.misses = 0;
      return { cleared: deleted, prefix, driver: "redis" };
    }

    const size = state.store.size;
    state.store.clear();
    state.tagIndex.clear();
    state.hits = 0;
    state.misses = 0;
    return { cleared: size, prefix, driver: "memory" };
  }

  static async ping() {
    const redis = getRedisClient();
    if (!redis) {
      return { ok: true, driver: "memory", prefix: this.prefix(), latencyMs: 0 };
    }
    const start = Date.now();
    try {
      const pong = await redis.command(["PING"]);
      return {
        ok: String(pong).toUpperCase() === "PONG" || Boolean(pong),
        driver: "redis",
        prefix: this.prefix(),
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        driver: "redis",
        prefix: this.prefix(),
        latencyMs: Date.now() - start,
        error: err.message,
      };
    }
  }

  static async disconnect() {
    const state = getState();
    if (state.redisClient) {
      state.redisClient.close();
      state.redisClient = null;
    }
  }

  static stats() {
    const state = getState();
    cleanupExpiredFromMemory(state);
    const redisCfg = getEffectiveRedisConfig();
    return {
      driver: redisCfg ? "redis" : "memory",
      prefix: this.prefix(),
      hits: state.hits,
      misses: state.misses,
      size: state.store.size,
      tagCount: state.tagIndex.size,
      maxEntries: state.maxEntries,
      ...(redisCfg ? { redisUrl: redactRedisUrl(redisCfg.url) } : {}),
    };
  }
}

export default Cache;
