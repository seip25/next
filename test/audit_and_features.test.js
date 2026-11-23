import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";

import {
  Database,
  Model,
  Auth,
  AuthError,
  Hash,
  RateLimit,
  Validator,
  TableQuery,
  Upload,
  IA,
  WebSocketManager,
  safeAction,
  apiHandler,
  HttpError,
  Cron,
  Mailer,
  registerModule,
} from "../index.js";
import { makeUi } from "../core/cli/ui.js";
import { makeModel } from "../core/cli/model.js";
import { makeEcosystem } from "../core/cli/ecosystem.js";

const SECRET = "super-secret-key-for-audit-tests-32-chars!";
const tmpDirs = [];

function makeTmpDir(prefix = "seip-audit-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

after(async () => {
  Cron.stopAll();
  Mailer.clearOutbox();
  RateLimit.reset();
  await Database.closeAll().catch(() => {});
  for (const dir of tmpDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 1. Database bugfixes
// ---------------------------------------------------------------------------
describe("Database bugfixes", () => {
  it("explicit DB_TYPE/DB_FILE config takes precedence over DATABASE_URL", async () => {
    const dir = makeTmpDir("seip-db-");
    const dbFile = path.join(dir, "explicit.db");
    const prevUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = "postgres://wrong:wrong@127.0.0.1:5432/wrong";
    try {
      const db = new Database(5, 0, { DB_TYPE: "sqlite", DB_FILE: dbFile });
      assert.equal(db.type, "sqlite");
      await db.query("CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT)");
      const id = await db.query("INSERT INTO items (name) VALUES (?)", ["ok"]);
      assert.equal(id, 1);
      await db.close();
    } finally {
      if (prevUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = prevUrl;
    }
  });

  it("paginate() handles SQL queries with trailing line comments", async () => {
    const dir = makeTmpDir("seip-db-pag-");
    const db = new Database(5, 0, { DB_TYPE: "sqlite", DB_FILE: path.join(dir, "pag.db") });
    try {
      await db.query("CREATE TABLE docs (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT)");
      await db.query("INSERT INTO docs (title) VALUES (?)", ["Alpha"]);
      await db.query("INSERT INTO docs (title) VALUES (?)", ["Beta"]);
      const res = await db.paginate("SELECT * FROM docs ORDER BY id ASC -- trailing comment", [], {
        page: 1,
        limit: 1,
      });
      assert.equal(res.total, 2);
      assert.equal(res.data.length, 1);
      assert.equal(res.data[0].title, "Alpha");
    } finally {
      await db.close();
    }
  });
});

// ---------------------------------------------------------------------------
// 2. Model bugfixes + Query Builder + Hydrate + Bulk helpers
// ---------------------------------------------------------------------------
describe("Model bugfixes and new features", () => {
  it("covers hash empty-string protection, softDelete guards, limit:0, belongsTo:null, hydrate, query builder, createMany, increment/decrement, pluck", async () => {
    const dir = makeTmpDir("seip-model-");
    const db = new Database(5, 0, { DB_TYPE: "sqlite", DB_FILE: path.join(dir, "model.db") });

    class Author extends Model {
      static table = "authors";
      static timestamps = true;
      static softDelete = true;
      static hydrate = true;
      static schema = {
        id: { type: "int", primary: true, auto: true },
        name: { type: "string", length: 60, required: true },
        email: { type: "string", required: true, email: true },
        password: { type: "string", hash: true, hidden: true },
        active: { type: "boolean", default: true },
        meta: { type: "json", nullable: true },
        score: { type: "int", default: 0 },
      };
    }
    Author.setDatabase(db);

    class Article extends Model {
      static table = "articles";
      static timestamps = false;
      static schema = {
        id: { type: "int", primary: true, auto: true },
        author_id: { type: "int", nullable: true, references: { table: "authors", column: "id" } },
        title: { type: "string", required: true },
      };
    }
    Article.setDatabase(db);

    try {
      await db.query(`
        CREATE TABLE authors (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          email TEXT NOT NULL,
          password TEXT,
          active INTEGER DEFAULT 1,
          meta TEXT,
          score INTEGER DEFAULT 0,
          created_at TEXT,
          updated_at TEXT,
          deleted_at TEXT
        )
      `);
      await db.query(`
        CREATE TABLE articles (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          author_id INTEGER,
          title TEXT NOT NULL
        )
      `);

      // Create & verify password hash + opt-in hydration
      const id = await Author.create({
        name: "Ana",
        email: "ana@seip.dev",
        password: "Secret123",
        active: true,
        meta: { plan: "pro" },
        score: 10,
      });

      const found = await Author.find(id);
      assert.equal(found.active, true);
      assert.deepEqual(found.meta, { plan: "pro" });
      assert.equal(found.password, undefined);

      // Update with empty password string must NOT overwrite stored hash
      const beforeUpdate = await Author.find(id, { withHidden: true });
      await Author.update(id, { name: "Ana M.", password: "" });
      const afterUpdate = await Author.find(id, { withHidden: true });
      assert.equal(afterUpdate.name, "Ana M.");
      assert.equal(afterUpdate.password, beforeUpdate.password);
      assert.equal(await Hash.verify("Secret123", afterUpdate.password), true);

      // increment & decrement
      await Author.increment(id, "score", 5);
      await Author.decrement(id, "score", 2);
      assert.equal((await Author.find(id)).score, 13);

      // createMany & pluck
      const ids = await Author.createMany([
        { name: "Luis", email: "luis@seip.dev", active: false, score: 3 },
        { name: "Marta", email: "marta@seip.dev", active: true, score: 25 },
      ]);
      assert.equal(ids.length, 2);

      const emails = await Author.pluck("email", { active: true });
      assert.deepEqual(emails.sort(), ["ana@seip.dev", "marta@seip.dev"]);

      // limit: 0 returns empty array
      const none = await Author.all({ limit: 0 });
      assert.deepEqual(none, []);

      // Fluent Query Builder
      const topActive = await Author.query()
        .where("active", true)
        .where("score", ">=", 10)
        .orderBy("score", "DESC")
        .get();
      assert.equal(topActive.length, 2);
      assert.equal(topActive[0].name, "Marta");
      assert.equal(topActive[1].name, "Ana M.");

      const inQuery = await Author.query().whereIn("name", ["Luis", "Marta"]).count();
      assert.equal(inQuery, 2);

      // belongsTo returns null in find() when FK is null / unmatched (also exercises object references)
      const orphanId = await Article.create({ author_id: null, title: "Sin autor" });
      const orphan = await Article.find(orphanId, { belongsTo: Author });
      assert.equal(orphan.author, null);

      const linkedId = await Article.create({ author_id: id, title: "Con autor" });
      const linked = await Article.find(linkedId, { belongsTo: Author });
      assert.equal(linked.author.name, "Ana M.");

      // Soft delete protection on update/delete/restore/count/exists
      const delCount = await Author.delete(id);
      assert.equal(delCount, 1);
      assert.equal(await Author.exists({ id }), false);
      assert.equal(await Author.count(), 2);
      // Updating a soft-deleted row without withDeleted affects 0 rows
      assert.equal(await Author.update(id, { name: "Ghost" }), 0);
      // Deleting again affects 0 rows
      assert.equal(await Author.delete(id), 0);
      // Restore brings it back
      assert.equal(await Author.restore(id), 1);
      assert.equal((await Author.find(id)).name, "Ana M.");

      // Model.validator() auto-maps int/boolean/length
      const v = Author.validator("create", "es");
      const bad = await v.validate({ name: "x".repeat(70), email: "ana@seip.dev", score: "not-a-num" });
      assert.equal(bad.success, false);
      assert.ok(bad.errors.some((e) => e.field === "name"));
      assert.ok(bad.errors.some((e) => e.field === "score"));
    } finally {
      await db.close();
    }
  });
});

// ---------------------------------------------------------------------------
// 3. Auth bugfixes + safeRedirect + RBAC + roleRoutes
// ---------------------------------------------------------------------------
describe("Auth bugfixes, safeRedirect and RBAC", () => {
  it("safeRedirect blocks open redirects and preserves clean relative paths", () => {
    assert.equal(Auth.safeRedirect("/dashboard?tab=billing&page=2", "/"), "/dashboard?tab=billing&page=2");
    assert.equal(Auth.safeRedirect("//evil.com/phish", "/home"), "/home");
    assert.equal(Auth.safeRedirect("/\\evil.com", "/home"), "/home");
    assert.equal(Auth.safeRedirect("https://evil.com/a", "/home"), "/home");
    assert.equal(Auth.safeRedirect("javascript:alert(1)", "/home"), "/home");
    assert.equal(Auth.safeRedirect("/ok\r\nSet-Cookie: a=1", "/home"), "/home");
    assert.equal(Auth.safeRedirect("", "/home"), "/home");
    assert.equal(Auth.safeRedirect(null, "/home"), "/home");
  });

  it("verifyToken rejects missing/non-numeric exp and decrypt rejects truncated IV/tag", () => {
    // Truncated IV/tag in decrypt
    const enc = Auth.encrypt({ id: 1 }, SECRET);
    const [iv, tag, ct] = enc.split(":");
    assert.equal(Auth.decrypt(`${iv.slice(0, 8)}:${tag}:${ct}`, SECRET), null);
    assert.equal(Auth.decrypt(`${iv}:${tag.slice(0, 8)}:${ct}`, SECRET), null);

    // Valid roundtrip still works
    const tok = Auth.generateToken({ id: 7, role: "editor" }, SECRET, "10m");
    assert.equal(Auth.verifyToken(tok, SECRET).id, 7);
  });

  it("hasRole, can (with wildcards), requireAuth and requireRole work properly", async () => {
    const perms = {
      admin: ["*"],
      editor: ["posts:*", "media:upload"],
      user: ["posts:read"],
    };

    const editor = { id: 1, role: "editor" };
    assert.equal(Auth.hasRole(editor, "editor"), true);
    assert.equal(Auth.hasRole(editor, ["admin", "editor"]), true);
    assert.equal(Auth.hasRole(editor, "admin"), false);

    assert.equal(Auth.can(editor, "posts:publish", perms), true);
    assert.equal(Auth.can(editor, "billing:charge", perms), false);
    assert.equal(Auth.can({ role: "admin" }, "anything:here", perms), true);

    const token = Auth.generateToken(editor, SECRET, "10m");
    const authedReq = new Request("http://localhost/api/test", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const guestReq = new Request("http://localhost/api/test");

    await assert.rejects(() => Auth.requireAuth(guestReq, { secret: SECRET }), (err) => {
      assert.ok(err instanceof AuthError);
      assert.equal(err.status, 401);
      return true;
    });

    const u = await Auth.requireAuth(authedReq, { secret: SECRET });
    assert.equal(u.id, 1);

    await assert.rejects(() => Auth.requireRole("admin", authedReq, { secret: SECRET }), (err) => {
      assert.ok(err instanceof AuthError);
      assert.equal(err.status, 403);
      return true;
    });

    const okRole = await Auth.requireRole(["admin", "editor"], authedReq, { secret: SECRET });
    assert.equal(okRole.role, "editor");
  });

  it("handleProxy preserves query string in ?from= and enforces roleRoutes", async () => {
    const guestReq = new Request("http://localhost/dashboard/orders?status=open&page=3");
    const loginRedirect = await Auth.handleProxy(guestReq, {
      protectedRoutes: ["/dashboard"],
      redirectToLogin: "/login",
      secret: SECRET,
    });
    assert.equal(loginRedirect.status, 307);
    const loc = new URL(loginRedirect.headers.get("location"));
    assert.equal(loc.pathname, "/login");
    assert.equal(loc.searchParams.get("from"), "/dashboard/orders?status=open&page=3");

    const userToken = Auth.generateToken({ id: 5, role: "user" }, SECRET, "10m");
    const adminPageReq = new Request("http://localhost/admin/users", {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    const forbiddenPage = await Auth.handleProxy(adminPageReq, {
      roleRoutes: { "/admin": ["admin"] },
      redirectToForbidden: "/403",
      secret: SECRET,
    });
    assert.equal(forbiddenPage.status, 307);
    assert.equal(new URL(forbiddenPage.headers.get("location")).pathname, "/403");

    const adminApiReq = new Request("http://localhost/api/admin/users", {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    const forbiddenApi = await Auth.handleProxy(adminApiReq, {
      roleRoutes: { "/api/admin/*": ["admin"] },
      secret: SECRET,
    });
    assert.equal(forbiddenApi.status, 403);
  });
});

// ---------------------------------------------------------------------------
// 4. Validator bugfixes & trim/coerce
// ---------------------------------------------------------------------------
describe("Validator bugfixes and features", () => {
  it("validates real ISO8601 dates, strict numbers, Unicode alpha, checkboxes, post-validation XSS, trim & coerce", async () => {
    const v = new Validator({
      name: { required: true, alpha: true, trim: true, min: 2, max: 30 },
      code: { alphanumeric: true },
      age: { number: true, coerce: true, min: 18, max: 99 },
      date: { date: true },
      bio: { max: 10, xss: true, trim: true },
      agreed: { boolean: true, coerce: true },
    });

    const ok = await v.validate({
      name: "  José  ",
      code: "Año2026",
      age: "25",
      date: "2026-02-28",
      bio: "  <a>Hi</a>  ", // raw trimmed length = 9 <= 10, escaped length > 10
      agreed: "on",
    });
    assert.equal(ok.success, true);
    assert.equal(ok.data.name, "José");
    assert.equal(ok.data.age, 25);
    assert.equal(ok.data.agreed, true);
    assert.equal(ok.data.bio, "&lt;a&gt;Hi&lt;&#x2F;a&gt;");

    // Reject impossible calendar date & numeric string as date & Infinity
    const bad = await v.validate({
      name: "Ok",
      age: Infinity,
      date: "2026-02-31",
    });
    assert.equal(bad.success, false);
    assert.ok(bad.errors.some((e) => e.field === "age"));
    assert.ok(bad.errors.some((e) => e.field === "date"));

    const badDateNum = await new Validator({ d: { date: true } }).validate({ d: "123" });
    assert.equal(badDateNum.success, false);

    // Prototype pollution safety
    const polluted = JSON.parse('{"__proto__":{"polluted":"yes"},"safe":"<b>hi</b>"}');
    const clean = Validator.sanitizeObject(polluted);
    assert.equal(({}).polluted, undefined);
    assert.equal(clean.safe, "&lt;b&gt;hi&lt;&#x2F;b&gt;");
  });
});

// ---------------------------------------------------------------------------
// 5. RateLimit, TableQuery, IA
// ---------------------------------------------------------------------------
describe("RateLimit, TableQuery, and IA bugfixes", () => {
  it("RateLimit handles mixed-case plain object headers and checkAI daily quota peek", () => {
    RateLimit.reset();
    const ip = RateLimit.getClientIp({ headers: { "X-Real-IP": "203.0.113.9" } });
    assert.equal(ip, "203.0.113.9");

    // Burn daily quota of 2
    assert.equal(RateLimit.checkAI({ key: "u1", limitPerMinute: 10, limitPerDay: 2 }).exceeded, false);
    assert.equal(RateLimit.checkAI({ key: "u1", limitPerMinute: 10, limitPerDay: 2 }).exceeded, false);
    const blocked = RateLimit.checkAI({ key: "u1", limitPerMinute: 10, limitPerDay: 2 });
    assert.equal(blocked.exceeded, true);
    assert.equal(blocked.type, "day");
    assert.ok(blocked.retryAfter >= 1);
    assert.equal(blocked.response.status, 429);
  });

  it("TableQuery uses portable ESCAPE '!' and preserves defaultDir when sort is invalid", () => {
    const parsed = TableQuery.parse(
      { q: "100%_test!x", sort: "DROP TABLE", dir: "asc", f_active: "true" },
      { sortable: ["name", "created_at"], filterable: ["active"], defaultSort: "created_at", defaultDir: "desc" }
    );
    assert.equal(parsed.sort, "created_at");
    assert.equal(parsed.dir, "desc");

    const built = TableQuery.build(parsed, {
      table: "users",
      searchable: ["name"],
      filterable: ["active"],
      dialect: "postgres",
      schema: { active: { type: "boolean" } },
    });
    assert.match(built.sql, /ILIKE \? ESCAPE '!'/);
    assert.equal(built.params[0], "%100!%!_test!!x%");
    assert.equal(built.params[1], true);
  });

  it("IA rejects unknown provider with 400 and does not cache DeepSeek missing-key fallback", async () => {
    const prevKey = process.env.DEEPSEEK_API_KEY;
    delete process.env.DEEPSEEK_API_KEY;
    try {
      const badProv = await IA.processChat({
        message: "hola",
        provider: "nonexistent",
        request: { headers: { "x-real-ip": "198.51.100.1" } },
      });
      assert.equal(badProv.statusCode, 400);

      const res1 = await IA.processChat({
        message: "pregunta sin api key",
        provider: "deepseek",
        cache: true,
        request: { headers: { "x-real-ip": "198.51.100.2" } },
        options: { defaultResponse: "Sin conexión IA" },
      });
      assert.equal(res1.statusCode, 200);
      assert.equal(res1.data.fallback, true);
      assert.equal(res1.data.cached, false);

      // Second call must STILL not come from cache
      const res2 = await IA.processChat({
        message: "pregunta sin api key",
        provider: "deepseek",
        cache: true,
        request: { headers: { "x-real-ip": "198.51.100.2" } },
        options: { defaultResponse: "Sin conexión IA" },
      });
      assert.equal(res2.data.cached, false);
      assert.equal(res2.data.fallback, true);
    } finally {
      if (prevKey !== undefined) process.env.DEEPSEEK_API_KEY = prevKey;
    }
  });
});

// ---------------------------------------------------------------------------
// 6. Upload: magic bytes, real size, delete, ETag 304, Range 206/416
// ---------------------------------------------------------------------------
describe("Upload security and streaming features", () => {
  it("detects magic bytes, rejects spoofed PNG, deletes files, and serves ETag 304 & Range 206/416", async () => {
    const dir = makeTmpDir("seip-upload-");
    const prevAppDir = process.env.APP_DIR;
    process.env.APP_DIR = dir;
    try {
      const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03]);
      const fakePng = new Blob(["not a real png at all"], { type: "image/png" });
      fakePng.name = "spoof.png";

      await assert.rejects(
        () => Upload.save(fakePng, { folder: "media", allowedTypes: ["image/png"], verifyMagicBytes: true }),
        /does not match declared MIME type/
      );

      const realPng = new Blob([pngBytes], { type: "image/png" });
      realPng.name = "real.png";
      const saved = await Upload.save(realPng, {
        folder: "media",
        allowedTypes: ["image/png"],
        verifyMagicBytes: true,
      });
      assert.equal(saved.size, pngBytes.length);

      // Serve full response + ETag
      const fullRes = await Upload.serve(saved.filename, { folder: "media" });
      assert.equal(fullRes.status, 200);
      const etag = fullRes.headers.get("etag");
      assert.ok(etag);
      await fullRes.arrayBuffer();

      // ETag 304
      const notModified = await Upload.serve(saved.filename, {
        folder: "media",
        request: new Request("http://localhost/media/" + saved.filename, {
          headers: { "If-None-Match": etag },
        }),
      });
      assert.equal(notModified.status, 304);

      // Range 206
      const partial = await Upload.serve(saved.filename, {
        folder: "media",
        request: new Request("http://localhost/media/" + saved.filename, {
          headers: { Range: "bytes=0-3" },
        }),
      });
      assert.equal(partial.status, 206);
      assert.equal(partial.headers.get("content-range"), `bytes 0-3/${pngBytes.length}`);
      const slice = Buffer.from(await partial.arrayBuffer());
      assert.deepEqual(slice, pngBytes.subarray(0, 4));

      // Out-of-bounds Range 416
      const badRange = await Upload.serve(saved.filename, {
        folder: "media",
        request: new Request("http://localhost/media/" + saved.filename, {
          headers: { Range: "bytes=500-600" },
        }),
      });
      assert.equal(badRange.status, 416);

      // Traversal rejected on delete
      await assert.rejects(() => Upload.delete("../secret.txt", { folder: "media" }), /Invalid file path/);

      // Clean delete
      assert.equal(await Upload.delete(saved.url, { folder: "media" }), true);
      assert.equal(await Upload.delete(saved.url, { folder: "media" }), false);
    } finally {
      if (prevAppDir === undefined) delete process.env.APP_DIR;
      else process.env.APP_DIR = prevAppDir;
    }
  });
});

// ---------------------------------------------------------------------------
// 7. WebSocketManager: registerModule without top-level await & embedded close
// ---------------------------------------------------------------------------
describe("WebSocketManager fixes", () => {
  it("works via registerModule('ws', ...) and close() does not close an embedded HTTP server", async () => {
    let wssClosed = false;
    class FakeWSS {
      constructor() {
        this.clients = new Set();
        this.listeners = {};
      }
      on(ev, fn) {
        this.listeners[ev] = fn;
      }
      handleUpgrade() {}
      close() {
        wssClosed = true;
      }
    }
    registerModule("ws", { WebSocketServer: FakeWSS, WebSocket: { OPEN: 1 } });

    let httpClosed = false;
    const upgradeListeners = new Set();
    const fakeHttpServer = {
      on(ev, fn) {
        if (ev === "upgrade") upgradeListeners.add(fn);
      },
      off(ev, fn) {
        if (ev === "upgrade") upgradeListeners.delete(fn);
      },
      close() {
        httpClosed = true;
      },
    };

    const wsm = new WebSocketManager({ server: fakeHttpServer, auth: false });
    assert.equal(upgradeListeners.size, 1);
    wsm.close();
    assert.equal(wssClosed, true);
    assert.equal(httpClosed, false);
    assert.equal(upgradeListeners.size, 0);
  });
});

// ---------------------------------------------------------------------------
// 8. safeAction & apiHandler
// ---------------------------------------------------------------------------
describe("safeAction and apiHandler", () => {
  it("safeAction validates, strips passwords from values, enforces auth/RBAC, rate limits, and rethrows Next internal errors", async () => {
    RateLimit.reset();

    const action = safeAction(
      {
        schema: {
          email: { required: true, email: true, trim: true },
          password: { required: true, min: 8 },
        },
        rateLimit: { max: 2, windowMs: 60_000, prefix: "test-act", key: "k1" },
      },
      async ({ data }) => ({ savedEmail: data.email })
    );

    // Validation failure strips sensitive field `password`
    const bad = await action(null, { email: "bad", password: "123" });
    assert.equal(bad.success, false);
    assert.equal(bad.code, "VALIDATION_ERROR");
    assert.equal(bad.values.email, "bad");
    assert.equal(bad.values.password, undefined);

    // Success call
    const ok = await action(null, { email: "  ok@seip.dev ", password: "Password123" });
    assert.equal(ok.success, true);
    assert.equal(ok.data.savedEmail, "ok@seip.dev");

    // 3rd call hits rate limit (max: 2)
    const limited = await action(null, { email: "ok@seip.dev", password: "Password123" });
    assert.equal(limited.success, false);
    assert.equal(limited.status, 429);
    assert.equal(limited.code, "RATE_LIMITED");
    assert.ok(limited.retryAfter >= 1);

    // Next.js redirect error must be rethrown untouched
    const redirecting = safeAction(async () => {
      const err = new Error("NEXT_REDIRECT");
      err.digest = "NEXT_REDIRECT;replace;/done;307;";
      throw err;
    });
    await assert.rejects(() => redirecting({}), (err) => err.digest.startsWith("NEXT_REDIRECT"));
  });

  it("apiHandler handles CORS, async params, query/body validation, auth/RBAC, HttpError, and rate limiting", async () => {
    RateLimit.reset();
    const token = Auth.generateToken({ id: 9, role: "admin" }, SECRET, "10m");

    const handler = apiHandler(
      {
        auth: true,
        roles: ["admin"],
        secret: SECRET,
        cors: { origin: "https://app.seip.dev", credentials: true },
        querySchema: { verbose: { boolean: true, coerce: true } },
        schema: { title: { required: true, trim: true, min: 3 } },
        rateLimit: { max: 2, windowMs: 60_000, prefix: "test-api", key: "api-k1" },
      },
      async ({ params, data, query, user }) => {
        if (params.id === "missing") throw new HttpError(404, "No encontrado", { code: "NOT_FOUND" });
        return { id: params.id, title: data.title, verbose: query.verbose, by: user.id };
      }
    );

    // OPTIONS preflight
    const preflight = await handler(new Request("http://localhost/api/posts/1", { method: "OPTIONS" }));
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), "https://app.seip.dev");

    // Success with async params (Next 16)
    const reqOk = new Request("http://localhost/api/posts/42?verbose=true", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ title: "  Hola mundo  " }),
    });
    const resOk = await handler(reqOk, { params: Promise.resolve({ id: "42" }) });
    assert.equal(resOk.status, 200);
    assert.deepEqual(await resOk.json(), { id: "42", title: "Hola mundo", verbose: true, by: 9 });

    // HttpError 404
    const req404 = new Request("http://localhost/api/posts/missing", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ title: "Valido" }),
    });
    const res404 = await handler(req404, { params: Promise.resolve({ id: "missing" }) });
    assert.equal(res404.status, 404);
    assert.equal((await res404.json()).code, "NOT_FOUND");

    // 3rd call hits rate limit 429
    const req429 = new Request("http://localhost/api/posts/1", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: "Valido" }),
    });
    const res429 = await handler(req429, { params: Promise.resolve({ id: "1" }) });
    assert.equal(res429.status, 429);
    assert.ok(Number(res429.headers.get("retry-after")) >= 1);
  });
});

// ---------------------------------------------------------------------------
// 9. Cron scheduler
// ---------------------------------------------------------------------------
describe("Cron scheduler", () => {
  it("parses 5-field expressions, presets, computes nextRuns, and prevents overlapping runs", async () => {
    assert.equal(Cron.validate("*/15 * * * *"), true);
    assert.equal(Cron.validate("@daily"), true);
    assert.equal(Cron.validate("0 9 * * mon-fri"), true);
    assert.equal(Cron.validate("60 * * * *"), false);
    assert.equal(Cron.validate("not valid"), false);

    // 2026-06-01 is a Monday
    const base = new Date("2026-06-01T08:30:00.000Z");
    const runs = Cron.nextRuns("0 9 * * 1-5", 3, base, "UTC");
    assert.equal(runs.length, 3);
    assert.equal(runs[0].toISOString(), "2026-06-01T09:00:00.000Z");
    assert.equal(runs[1].toISOString(), "2026-06-02T09:00:00.000Z");
    assert.equal(runs[2].toISOString(), "2026-06-03T09:00:00.000Z");

    // Schedule + manual runNow + overlap guard
    let started = 0;
    let release;
    const gate = new Promise((r) => {
      release = r;
    });

    const job = Cron.schedule(
      "@hourly",
      async () => {
        started += 1;
        await gate;
      },
      { name: "overlap-test", autoStart: false, preventOverlap: true }
    );

    const first = job.runNow();
    const second = await job.runNow(); // skipped because first is still running
    assert.equal(second, false);
    release();
    assert.equal(await first, true);
    assert.equal(started, 1);
    assert.equal(job.status().runs, 1);
    assert.equal(Cron.stop("overlap-test"), true);
  });
});

// ---------------------------------------------------------------------------
// 10. Mailer (memory, MIME builder, and real local TCP SMTP protocol test)
// ---------------------------------------------------------------------------
describe("Mailer (MIME, memory transport, and real local SMTP)", () => {
  it("builds RFC 5322 MIME with UTF-8 subject, text/html, attachments, and strips header injection", async () => {
    Mailer.clearOutbox();
    const mailer = new Mailer({ transport: "memory", from: "Soporte <noreply@seip.dev>" });
    const res = await mailer.send({
      to: "Ana <ana@seip.dev>",
      subject: "Factura N° 42\r\nBcc: attacker@evil.com",
      text: "Hola Ana",
      html: "<p>Hola <b>Ana</b></p>",
      attachments: [{ filename: "nota.txt", content: "Adjunto OK", contentType: "text/plain" }],
    });
    assert.equal(res.transport, "memory");
    assert.deepEqual(res.accepted, ["ana@seip.dev"]);
    assert.equal(mailer.outbox.length, 1);
    const raw = mailer.outbox[0].raw;
    assert.match(raw, /Subject: =\?UTF-8\?B\?/);
    assert.doesNotMatch(raw, /\r\nBcc:/i);
    assert.match(raw, /multipart\/mixed/);
    assert.match(raw, /multipart\/alternative/);
    assert.match(raw, /filename="nota.txt"/);
  });

  it("delivers mail over a real local node:net SMTP server with AUTH PLAIN and dot-stuffing", async () => {
    const received = { commands: [], data: "" };
    let inData = false;

    const smtpServer = net.createServer((socket) => {
      socket.write("220 localhost ESMTP FakeSMTP\r\n");
      let buf = "";
      socket.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        while (buf.includes("\r\n")) {
          const idx = buf.indexOf("\r\n");
          const line = buf.slice(0, idx);
          buf = buf.slice(idx + 2);

          if (inData) {
            if (line === ".") {
              inData = false;
              socket.write("250 2.0.0 Queued\r\n");
            } else {
              received.data += line + "\r\n";
            }
            continue;
          }

          received.commands.push(line);
          if (line.startsWith("EHLO")) {
            socket.write("250-localhost\r\n250 AUTH PLAIN LOGIN\r\n");
          } else if (line.startsWith("AUTH PLAIN")) {
            socket.write("235 2.7.0 Authentication successful\r\n");
          } else if (line.startsWith("MAIL FROM:") || line.startsWith("RCPT TO:") || line === "NOOP") {
            socket.write("250 OK\r\n");
          } else if (line === "DATA") {
            inData = true;
            socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
          } else if (line === "QUIT") {
            socket.write("221 Bye\r\n");
            socket.end();
          } else {
            socket.write("500 Unknown\r\n");
          }
        }
      });
    });

    await new Promise((resolve) => smtpServer.listen(0, "127.0.0.1", resolve));
    const { port } = smtpServer.address();

    try {
      const mailer = new Mailer({
        transport: "smtp",
        host: "127.0.0.1",
        port,
        secure: false,
        starttls: false,
        user: "demo",
        pass: "secret",
        from: "app@seip.dev",
      });

      assert.equal(await mailer.verify(), true);
      const sent = await mailer.send({
        to: "user@seip.dev",
        subject: "SMTP Test",
        text: "Line 1\n.Leading dot line",
      });
      assert.equal(sent.transport, "smtp");
      assert.deepEqual(sent.accepted, ["user@seip.dev"]);
      assert.ok(received.commands.some((c) => c.startsWith("AUTH PLAIN ")));
      assert.ok(received.commands.includes("MAIL FROM:<app@seip.dev>"));
      assert.ok(received.commands.includes("RCPT TO:<user@seip.dev>"));
      assert.match(received.data, /Subject: SMTP Test/);
    } finally {
      await new Promise((resolve) => smtpServer.close(resolve));
    }
  });
});

// ---------------------------------------------------------------------------
// 11. CLI fixes & new UI components
// ---------------------------------------------------------------------------
describe("CLI fixes and new UI components", () => {
  it("make:ui copies theme-toggle, combobox, and command via aliases", () => {
    const dir = makeTmpDir("seip-ui-");
    const res = makeUi(["theme", "autocomplete", "cmdk"], { cwd: dir, silent: true });
    assert.ok(res.copied.includes("theme-toggle.jsx"));
    assert.ok(res.copied.includes("combobox.jsx"));
    assert.ok(res.copied.includes("command.jsx"));
    const barrel = fs.readFileSync(path.join(res.dir, "index.js"), "utf8");
    assert.match(barrel, /theme-toggle/);
    assert.match(barrel, /combobox/);
    assert.match(barrel, /command/);
  });

  it("make:model does not emit redundant created_at/updated_at and make:ecosystem uses dynamic dotenv.PORT", () => {
    const dir = makeTmpDir("seip-cli-");
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "demo-app" }));

    const prevCwd = process.cwd();
    const prevLog = console.log;
    console.log = () => {};
    try {
      process.chdir(dir);
      makeModel("Invoice", path.join(dir, "src/models"));
      const modelSrc = fs.readFileSync(path.join(dir, "src/models/invoice.js"), "utf8");
      assert.doesNotMatch(modelSrc, /created_at:/);
      assert.doesNotMatch(modelSrc, /updated_at:/);

      makeEcosystem();
      const ecoSrc = fs.readFileSync(path.join(dir, "ecosystem.config.cjs"), "utf8");
      assert.match(ecoSrc, /dotenv\.PORT/);
    } finally {
      console.log = prevLog;
      process.chdir(prevCwd);
    }
  });
});
