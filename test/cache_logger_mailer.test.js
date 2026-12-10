import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import {
  Auth,
  Cache,
  Database,
  Logger,
  Mailer,
  Model,
  apiHandler,
  safeAction,
} from "../index.js";

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function parseRespCommands(buffer) {
  const commands = [];
  let offset = 0;

  while (offset < buffer.length) {
    if (buffer[offset] !== 0x2a /* * */) break;
    const lineEnd = buffer.indexOf("\r\n", offset);
    if (lineEnd === -1) break;
    const argc = Number.parseInt(buffer.subarray(offset + 1, lineEnd).toString("utf8"), 10);
    let pos = lineEnd + 2;
    const args = [];
    let incomplete = false;
    for (let i = 0; i < argc; i++) {
      if (pos >= buffer.length || buffer[pos] !== 0x24 /* $ */) {
        incomplete = true;
        break;
      }
      const lenEnd = buffer.indexOf("\r\n", pos);
      if (lenEnd === -1) {
        incomplete = true;
        break;
      }
      const len = Number.parseInt(buffer.subarray(pos + 1, lenEnd).toString("utf8"), 10);
      pos = lenEnd + 2;
      if (pos + len + 2 > buffer.length) {
        incomplete = true;
        break;
      }
      args.push(buffer.subarray(pos, pos + len).toString("utf8"));
      pos += len + 2;
    }
    if (incomplete) break;
    commands.push(args);
    offset = pos;
  }

  return { commands, rest: buffer.subarray(offset) };
}

function globToRegex(pattern) {
  const escaped = String(pattern || "*").replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`);
}

function startMockRedisServer() {
  const kv = new Map();
  const sets = new Map();
  const sockets = new Set();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    let buf = Buffer.alloc(0);

    socket.on("data", (chunk) => {
      buf = buf.length === 0 ? chunk : Buffer.concat([buf, chunk]);
      const { commands, rest } = parseRespCommands(buf);
      buf = rest;

      for (const args of commands) {
        const cmd = String(args[0] || "").toUpperCase();
        if (cmd === "AUTH" || cmd === "SELECT") {
          socket.write("+OK\r\n");
        } else if (cmd === "PING") {
          socket.write("+PONG\r\n");
        } else if (cmd === "GET") {
          const val = kv.get(args[1]);
          if (val === undefined) {
            socket.write("$-1\r\n");
          } else {
            const b = Buffer.from(val, "utf8");
            socket.write(`$${b.length}\r\n${val}\r\n`);
          }
        } else if (cmd === "SET") {
          kv.set(args[1], args[2] ?? "");
          socket.write("+OK\r\n");
        } else if (cmd === "EXPIRE") {
          socket.write(":1\r\n");
        } else if (cmd === "DEL") {
          let deleted = 0;
          for (const k of args.slice(1)) {
            if (kv.delete(k)) deleted++;
            if (sets.delete(k)) deleted++;
          }
          socket.write(`:${deleted}\r\n`);
        } else if (cmd === "SADD") {
          let set = sets.get(args[1]);
          if (!set) {
            set = new Set();
            sets.set(args[1], set);
          }
          let added = 0;
          for (const member of args.slice(2)) {
            if (!set.has(member)) {
              set.add(member);
              added++;
            }
          }
          socket.write(`:${added}\r\n`);
        } else if (cmd === "SMEMBERS") {
          const members = Array.from(sets.get(args[1]) || []);
          let out = `*${members.length}\r\n`;
          for (const m of members) {
            const b = Buffer.from(m, "utf8");
            out += `$${b.length}\r\n${m}\r\n`;
          }
          socket.write(out);
        } else if (cmd === "SCAN") {
          let pattern = "*";
          for (let i = 2; i < args.length - 1; i++) {
            if (String(args[i]).toUpperCase() === "MATCH") {
              pattern = args[i + 1];
            }
          }
          const re = globToRegex(pattern);
          const allKeys = [...kv.keys(), ...sets.keys()].filter((k) => re.test(k));
          let out = "*2\r\n$1\r\n0\r\n";
          out += `*${allKeys.length}\r\n`;
          for (const k of allKeys) {
            const b = Buffer.from(k, "utf8");
            out += `$${b.length}\r\n${k}\r\n`;
          }
          socket.write(out);
        } else {
          socket.write(`-ERR unknown command ${cmd}\r\n`);
        }
      }
    });
  });

  return {
    kv,
    sets,
    listen: () =>
      new Promise((resolve) => {
        server.listen(0, "127.0.0.1", () => {
          const addr = server.address();
          resolve(addr.port);
        });
      }),
    close: () =>
      new Promise((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}

test("Cache: prefix resolution precedence, idempotency, and Model.getCacheTag", async () => {
  const prevCachePrefix = process.env.CACHE_PREFIX;
  const prevAppName = process.env.APP_NAME;

  try {
    Cache.configure({ prefix: null, driver: "memory" });
    delete process.env.CACHE_PREFIX;
    delete process.env.APP_NAME;

    // package.json in repo root is "@seip/nextjs" -> sanitized "seip-nextjs"
    assert.equal(Cache.prefix(), "seip-nextjs");

    process.env.APP_NAME = "Mi Tienda Web";
    assert.equal(Cache.prefix(), "mi-tienda-web");

    process.env.CACHE_PREFIX = "store_prod";
    assert.equal(Cache.prefix(), "store_prod");

    Cache.setPrefix("explicit-app");
    assert.equal(Cache.prefix(), "explicit-app");

    assert.equal(Cache.tag("products"), "explicit-app:products");
    assert.equal(Cache.tag("explicit-app:products"), "explicit-app:products");
    assert.equal(Cache.key("products", 42), "explicit-app:products:42");

    class ProductTest extends Model {
      static table = "products";
    }

    assert.equal(ProductTest.getCacheTag(), "explicit-app:model:products");
    assert.equal(ProductTest.getCacheTag(7), "explicit-app:model:products:7");
    assert.deepEqual(Cache.tags([ProductTest, "catalog", "explicit-app:catalog"]), [
      "explicit-app:model:products",
      "explicit-app:catalog",
    ]);
  } finally {
    Cache.setPrefix(null);
    if (prevCachePrefix === undefined) delete process.env.CACHE_PREFIX;
    else process.env.CACHE_PREFIX = prevCachePrefix;
    if (prevAppName === undefined) delete process.env.APP_NAME;
    else process.env.APP_NAME = prevAppName;
  }
});

test("Cache: memory LRU eviction, TTL expiration, remember, and tag invalidation", async () => {
  await Cache.clear();
  Cache.configure({ prefix: "memapp", driver: "memory", maxEntries: 3 });

  try {
    await Cache.set("k1", { v: 1 }, { ttl: 60, tags: ["group-a"] });
    await Cache.set("k2", { v: 2 }, { ttl: 60, tags: ["group-a"] });
    await Cache.set("k3", { v: 3 }, { ttl: 60, tags: ["group-b"] });

    // Touch k1 so k2 becomes least-recently-used before adding k4
    assert.deepEqual(await Cache.get("k1"), { v: 1 });
    await Cache.set("k4", { v: 4 }, { ttl: 60, tags: ["group-b"] });

    assert.equal(await Cache.get("k2"), null, "oldest LRU entry should be evicted");
    assert.deepEqual(await Cache.get("k1"), { v: 1 });

    // invalidateTag clears only matching tag
    const invalidated = await Cache.invalidateTag("group-a");
    assert.equal(invalidated, 1);
    assert.equal(await Cache.get("k1"), null);
    assert.deepEqual(await Cache.get("k3"), { v: 3 });

    // remember runs factory once and caches result
    let runs = 0;
    const a = await Cache.remember("computed", 60, async () => {
      runs++;
      return { total: 99 };
    });
    const b = await Cache.remember("computed", 60, async () => {
      runs++;
      return { total: 100 };
    });
    assert.equal(runs, 1);
    assert.deepEqual(a, { total: 99 });
    assert.deepEqual(b, { total: 99 });

    // TTL expiration
    await Cache.set("short", "bye", { ttl: 0.05 });
    await new Promise((r) => setTimeout(r, 75));
    assert.equal(await Cache.get("short"), null);
  } finally {
    Cache.configure({ prefix: null, driver: null, maxEntries: 1000 });
    await Cache.clear();
  }
});

test("Cache: Model mutations invalidate prefixed cache tags automatically", async () => {
  const db = new Database(1, 0, { DB_TYPE: "sqlite", DB_FILE: ":memory:" });
  await db.init();
  Cache.configure({ prefix: "ormapp", driver: "memory" });

  class Item extends Model {
    static table = "cache_items";
    static schema = {
      id: { type: "int", primary: true, auto: true },
      title: { type: "string", required: true },
    };
  }
  Item.setDatabase(db);
  await db.query(Item.toDDL("sqlite"));

  try {
    await Cache.set("items-list", ["old"], { tags: [Item.getCacheTag()] });
    assert.deepEqual(await Cache.get("items-list"), ["old"]);

    const id = await Item.create({ title: "Widget" });
    assert.equal(await Cache.get("items-list"), null, "Model.create must invalidate table tag");

    await Cache.set(`item-${id}`, { title: "Widget" }, { tags: [Item.getCacheTag(id)] });
    await Item.update(id, { title: "Widget v2" });
    assert.equal(await Cache.get(`item-${id}`), null, "Model.update(id) must invalidate item tag");
  } finally {
    Cache.configure({ prefix: null, driver: null });
    await Cache.clear();
    await db.close();
  }
});

test("Cache: built-in RESP2 Redis driver namespaces keys/tags and prefix-scopes Cache.clear()", async () => {
  const mock = startMockRedisServer();
  const port = await mock.listen();

  try {
    // Seed an unrelated app key in the same Redis server
    mock.kv.set("otherapp:session:1", JSON.stringify({ user: "external" }));

    Cache.configure({
      prefix: "appuno",
      url: `redis://:secretpass@127.0.0.1:${port}/0`,
    });

    const ping = await Cache.ping();
    assert.equal(ping.ok, true);
    assert.equal(ping.driver, "redis");
    assert.equal(ping.prefix, "appuno");

    await Cache.set("catalog", [{ id: 1 }], { ttl: 120, tags: ["products"] });
    assert.ok(mock.kv.has("appuno:catalog"), "Redis key must use prefix");
    assert.deepEqual(await Cache.get("catalog"), [{ id: 1 }]);

    // Tag invalidation via SMEMBERS + DEL
    await Cache.invalidateTag("products");
    assert.equal(await Cache.get("catalog"), null);

    // Prefix-scoped Cache.clear() leaves otherapp:* intact
    await Cache.set("temp1", "a", { ttl: 60 });
    await Cache.set("temp2", "b", { ttl: 60 });
    const cleared = await Cache.clear();
    assert.equal(cleared.driver, "redis");
    assert.ok(cleared.cleared >= 2);
    assert.equal(mock.kv.has("appuno:temp1"), false);
    assert.equal(mock.kv.has("otherapp:session:1"), true, "Cache.clear() must NEVER delete other apps' keys");
  } finally {
    await Cache.disconnect();
    Cache.configure({ prefix: null, driver: null });
    await mock.close();
  }
});

test("Logger: date folders, redaction, filters, clearLogs, and safeAction/apiHandler auto-error logging", async () => {
  const dir = makeTempDir("seip-logs-");
  const prevDir = process.env.SEIP_LOG_DIR;
  Logger.setLogDir(dir);

  try {
    const err = new Error("Boom at /reset?token=supersecret123&code=999999&user=ok");
    await Logger.error(err, {
      password: "Password123!",
      authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.secret.sig",
      nested: { apiKey: "sk_live_1234", safe: "keep-me" },
    });
    await Logger.info("User signed in", { userId: 12 }, { type: "auth" });
    await Logger.request({ method: "GET", url: "/profile?token=abc&tab=security", status: 200 });

    const actionErr = safeAction(async () => {
      throw new Error("Unexpected action boom");
    });
    const actionRes = await actionErr({});
    assert.equal(actionRes.status, 500);

    const apiErr = apiHandler(async () => {
      throw new Error("Unexpected API boom");
    });
    const apiRes = await apiErr(new Request("http://localhost/api/orders?secret=topsecret&page=2"));
    assert.equal(apiRes.status, 500);

    const today = new Date().toISOString().slice(0, 10);
    const rawErrorFile = await fsp.readFile(path.join(dir, today, "error.log"), "utf8");
    assert.ok(!rawErrorFile.includes("supersecret123"), "token query param must be redacted");
    assert.ok(!rawErrorFile.includes("Password123!"), "password meta must be redacted");
    assert.ok(!rawErrorFile.includes("eyJhbGciOiJIUzI1NiJ9"), "Bearer token must be redacted");
    assert.ok(!rawErrorFile.includes("sk_live_1234"), "apiKey meta must be redacted");
    assert.ok(!rawErrorFile.includes("topsecret"), "apiHandler request URL secret must be redacted");
    assert.ok(rawErrorFile.includes("keep-me"), "non-sensitive fields remain intact");
    assert.ok(rawErrorFile.includes("Unexpected action boom"));
    assert.ok(rawErrorFile.includes("Unexpected API boom"));

    const filtered = await Logger.listLogs({ type: "error", search: "Unexpected API boom" });
    assert.equal(filtered.entries.length, 1);
    assert.equal(filtered.dates[0], today);

    const reqLogs = await Logger.listLogs({ type: "request" });
    assert.equal(reqLogs.entries.length, 1);
    assert.equal(reqLogs.entries[0].meta.url, "/profile?token=[REDACTED]&tab=security");

    // Clear only request logs first
    await Logger.clearLogs({ type: "request" });
    const afterReqClear = await Logger.listLogs({ type: "request" });
    assert.equal(afterReqClear.entries.length, 0);

    const errorsStillPresent = await Logger.listLogs({ type: "error" });
    assert.ok(errorsStillPresent.entries.length >= 3);

    // Clear all logs
    const clearedAll = await Logger.clearLogs();
    assert.ok(clearedAll.deletedFiles >= 2);
    const empty = await Logger.listLogs();
    assert.equal(empty.entries.length, 0);
  } finally {
    Logger.setLogDir(null);
    if (prevDir !== undefined) process.env.SEIP_LOG_DIR = prevDir;
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test("Mailer: falls back to console transport in dev when SMTP/Resend unconfigured", async () => {
  const prevEnv = process.env.NODE_ENV;
  const prevHost = process.env.SMTP_HOST;
  const prevKey = process.env.RESEND_API_KEY;
  const origLog = console.log;
  const captured = [];

  try {
    process.env.NODE_ENV = "development";
    delete process.env.SMTP_HOST;
    delete process.env.RESEND_API_KEY;
    console.log = (...args) => captured.push(args.join(" "));

    const mailer = new Mailer();
    assert.equal(mailer.config.transport, "console");

    const res = await mailer.send({
      to: "dev@example.com",
      subject: "Reset password",
      text: "Reset here: http://localhost:3000/reset-password?token=abc",
    });

    assert.equal(res.transport, "console");
    assert.deepEqual(res.accepted, ["dev@example.com"]);
    assert.ok(captured.join("\n").includes("dev@example.com"));
    assert.ok(captured.join("\n").includes("http://localhost:3000/reset-password?token=abc"));
  } finally {
    console.log = origLog;
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    if (prevHost !== undefined) process.env.SMTP_HOST = prevHost;
    if (prevKey !== undefined) process.env.RESEND_API_KEY = prevKey;
  }
});

test("Auth: useAdapter and fromBetterAuth bridge work in fallback & primary modes across user() and handleProxy()", async () => {
  const prevSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "0123456789abcdef0123456789abcdef";

  try {
    const mockBetterAuth = {
      api: {
        async getSession({ headers }) {
          const token = headers?.get?.("x-ba-session");
          if (token === "valid-ba-session") {
            return {
              user: { id: "ba_101", email: "ba@example.com", name: "Alice BA", role: "editor" },
              session: { id: "sess_1", token: "valid-ba-session" },
            };
          }
          return null;
        },
      },
    };

    const adapter = Auth.fromBetterAuth(mockBetterAuth);
    Auth.useAdapter(adapter, { mode: "fallback" });

    // Native JWT still takes precedence in fallback mode
    const nativeJwt = Auth.generateToken({ id: 1, email: "native@example.com", role: "admin" });
    const nativeReq = new Request("http://localhost/dashboard", {
      headers: {
        cookie: `auth=${encodeURIComponent(nativeJwt)}`,
        "x-ba-session": "valid-ba-session",
      },
    });
    const nativeResolved = await Auth.user(nativeReq);
    assert.equal(nativeResolved.email, "native@example.com");

    // Without native JWT, fallback adapter resolves better-auth session
    const baReq = new Request("http://localhost/dashboard", {
      headers: { "x-ba-session": "valid-ba-session" },
    });
    const baResolved = await Auth.user(baReq);
    assert.equal(baResolved.email, "ba@example.com");
    assert.equal(baResolved.provider, "better-auth");
    assert.equal(baResolved.role, "editor");

    // handleProxy honors adapter session for protectedRoutes & roleRoutes
    const allowRes = await Auth.handleProxy(baReq, {
      protectedRoutes: ["/dashboard"],
      roleRoutes: { "/dashboard": ["editor"] },
    });
    assert.equal(allowRes, null);

    // Primary mode puts better-auth ahead of native JWT
    Auth.useAdapter(adapter, { mode: "primary" });
    const primaryResolved = await Auth.user(nativeReq);
    assert.equal(primaryResolved.email, "ba@example.com");
    assert.equal(primaryResolved.provider, "better-auth");
  } finally {
    Auth.clearAdapter();
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  }
});
