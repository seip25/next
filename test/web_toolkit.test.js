import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  ApiKey,
  Backup,
  Database,
  Health,
  I18n,
  Logger,
  Model,
  Queue,
  Security,
  Sse,
  Webhooks,
} from "../index.js";
import { setupAdmin } from "../core/cli/admin.js";
import { makeAuth } from "../core/cli/auth.js";
import { makeCrud } from "../core/cli/crud.js";
import { makeGo } from "../core/cli/go.js";
import { runDoctor } from "../core/cli/doctor.js";

const execFileAsync = promisify(execFile);
const REPO_ROOT = process.cwd();

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("Security: headers, toNextHeaders, applyHeaders, and verifyOrigin CSRF check", () => {
  const nonce = Security.generateNonce();
  assert.ok(nonce.length >= 16);

  const hdrs = Security.headers({ nonce, hsts: true });
  assert.equal(hdrs["X-Content-Type-Options"], "nosniff");
  assert.equal(hdrs["X-Frame-Options"], "DENY");
  assert.ok(hdrs["Content-Security-Policy"].includes(`'nonce-${nonce}'`));
  assert.ok(hdrs["Strict-Transport-Security"].includes("max-age="));

  const nextHdrs = Security.toNextHeaders({ hsts: false });
  assert.ok(Array.isArray(nextHdrs));
  assert.ok(nextHdrs.some((h) => h.key === "X-Frame-Options" && h.value === "DENY"));

  const resp = new Response("ok", { headers: { "X-Frame-Options": "SAMEORIGIN" } });
  Security.applyHeaders(resp, { hsts: false });
  assert.equal(resp.headers.get("X-Frame-Options"), "SAMEORIGIN", "should preserve existing header by default");
  assert.equal(resp.headers.get("X-Content-Type-Options"), "nosniff");

  // verifyOrigin
  const safeGet = new Request("https://app.test/api/data", { method: "GET" });
  assert.equal(Security.verifyOrigin(safeGet).ok, true);

  const validPost = new Request("https://app.test/api/orders", {
    method: "POST",
    headers: {
      origin: "https://app.test",
      host: "app.test",
      "x-forwarded-proto": "https",
    },
  });
  assert.equal(Security.verifyOrigin(validPost).ok, true);

  const badOrigin = new Request("https://app.test/api/orders", {
    method: "POST",
    headers: {
      origin: "https://evil.example",
      host: "app.test",
      "x-forwarded-proto": "https",
    },
  });
  const badRes = Security.verifyOrigin(badOrigin);
  assert.equal(badRes.ok, false);
  assert.equal(badRes.reason, "ORIGIN_MISMATCH");
});

test("Webhooks & ApiKey: HMAC signing, replay window, retries on send, and scope checking", async () => {
  const secret = "whsec_super_secret_key";
  const payload = JSON.stringify({ event: "order.paid", amount: 500 });
  const now = Math.floor(Date.now() / 1000);
  const sig = Webhooks.sign(payload, secret, { timestamp: now });

  assert.equal(Webhooks.verify(payload, sig, secret, { nowSeconds: now }).valid, true);
  assert.equal(Webhooks.verify(payload, sig, secret, { nowSeconds: now + 600 }).reason, "TIMESTAMP_EXPIRED");
  assert.equal(Webhooks.verify('{"tampered":true}', sig, secret, { nowSeconds: now }).valid, false);

  const ghSig = Webhooks.sign(payload, secret, { format: "sha256" });
  assert.ok(ghSig.startsWith("sha256="));
  assert.equal(Webhooks.verify(payload, ghSig, secret).valid, true);

  // Delivery with retries against mock HTTP server
  let hits = 0;
  let capturedSig = "";
  const srv = http.createServer((req, res) => {
    hits++;
    capturedSig = req.headers["x-webhook-signature"] || "";
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      if (hits < 3) {
        res.statusCode = 500;
        res.end("retry");
      } else {
        res.statusCode = 200;
        res.end("ok");
      }
    });
  });

  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const port = srv.address().port;
    const sendRes = await Webhooks.send(`http://127.0.0.1:${port}/hook`, { orderId: 7 }, {
      secret,
      event: "order.paid",
      retries: 3,
      backoffMs: 10,
    });
    assert.equal(sendRes.ok, true);
    assert.equal(sendRes.attempts, 3);
    assert.ok(capturedSig.includes("t=") && capturedSig.includes("v1="));
  } finally {
    await new Promise((r) => srv.close(r));
  }

  // ApiKey tests
  const gen = ApiKey.generate({ prefix: "seip_test" });
  assert.ok(gen.key.startsWith("seip_test_"));
  assert.equal(ApiKey.verify(gen.key, gen.hash), true);
  assert.equal(ApiKey.verify("seip_test_wrong", gen.hash), false);

  const extracted1 = ApiKey.extract({ headers: { "x-api-key": gen.key } });
  const extracted2 = ApiKey.extract(new Request("http://localhost", { headers: { authorization: `Bearer ${gen.key}` } }));
  assert.equal(extracted1, gen.key);
  assert.equal(extracted2, gen.key);

  assert.equal(ApiKey.hasScope({ scopes: ["orders:read", "products:*"] }, "orders:read"), true);
  assert.equal(ApiKey.hasScope({ scopes: ["orders:read", "products:*"] }, "products:write"), true);
  assert.equal(ApiKey.hasScope({ scopes: ["orders:read"] }, "orders:write"), false);
  assert.equal(ApiKey.hasScope({ scopes: ["*"] }, "anything:delete"), true);
});

test("Queue: persistent jobs, retries, failure logging, stats, list, and manual retry", async () => {
  const db = new Database(1, 0, { DB_TYPE: "sqlite", DB_FILE: ":memory:" });
  await db.init();
  const logDir = makeTempDir("seip-queue-logs-");
  Logger.setLogDir(logDir);

  try {
    Queue.useDatabase(db);
    Queue.clearHandlers();

    let flakyCount = 0;
    Queue.define("flaky-email", async () => {
      flakyCount++;
      if (flakyCount === 1) throw new Error("Transient failure");
    });
    Queue.define("always-fails", async () => {
      throw new Error("Fatal worker error");
    });

    const job1 = await Queue.enqueue("flaky-email", { to: "a@test.com" }, { maxAttempts: 2 });
    assert.ok(job1.id);

    // Attempt 1 fails -> schedules retry
    const step1 = await Queue.processNext({ db, backoffMs: 0 });
    assert.equal(step1.status, "retrying");

    // Attempt 2 succeeds
    const step2 = await Queue.processNext({ db, now: Date.now() + 100 });
    assert.equal(step2.status, "completed");

    // Always-fails exhausts maxAttempts = 1 -> status "failed" & logs error
    const job2 = await Queue.enqueue("always-fails", { id: 2 }, { maxAttempts: 1 });
    const stepFail = await Queue.processNext({ db });
    assert.equal(stepFail.status, "failed");

    const stats = await Queue.stats({ db });
    assert.equal(stats.completed, 1);
    assert.equal(stats.failed, 1);

    const listFailed = await Queue.list({ db, status: "failed" });
    assert.equal(listFailed.length, 1);
    assert.deepEqual(listFailed[0].payload, { id: 2 });

    await Queue.retry(job2.id, { db });
    const afterRetryStats = await Queue.stats({ db });
    assert.equal(afterRetryStats.pending, 1);
  } finally {
    Queue.stop();
    Queue.clearHandlers();
    Queue.useDatabase(null);
    Logger.setLogDir(null);
    await fsp.rm(logDir, { recursive: true, force: true });
    await db.close();
  }
});

test("I18n: loadDir, nested keys, interpolation, pluralization, fallback, and detectLocale", async () => {
  const dir = makeTempDir("seip-i18n-");
  try {
    await fsp.writeFile(
      path.join(dir, "es.json"),
      JSON.stringify({
        greeting: "Hola {{name}}",
        items: { zero: "Sin artículos", one: "1 artículo", other: "{{count}} artículos" },
      })
    );
    await fsp.writeFile(
      path.join(dir, "en.json"),
      JSON.stringify({
        greeting: "Hello {{name}}",
        onlyEn: "English fallback",
      })
    );

    I18n.clear();
    I18n.loadDir(dir);
    I18n.setLocale("es");
    I18n.setFallbackLocale("en");

    assert.equal(I18n.t("greeting", { name: "Carlos" }), "Hola Carlos");
    assert.equal(I18n.t("items", { count: 0 }), "Sin artículos");
    assert.equal(I18n.t("items", { count: 1 }), "1 artículo");
    assert.equal(I18n.t("items", { count: 5 }), "5 artículos");
    assert.equal(I18n.t("onlyEn"), "English fallback");

    const req = new Request("http://localhost/home", {
      headers: { "accept-language": "fr-FR,en-US;q=0.8,es;q=0.5" },
    });
    assert.equal(I18n.detectLocale(req, ["es", "en"], "es"), "en");
    assert.equal(I18n.detectLocale(new Request("http://localhost/home?lang=es"), ["es", "en"], "en"), "es");
  } finally {
    I18n.clear();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test("Sse: formatEvent, stream, and channelResponse pub/sub delivery", async () => {
  const frame = Sse.formatEvent({ ok: true }, { event: "ping", id: 10, retry: 3000 });
  assert.ok(frame.includes("id: 10\n"));
  assert.ok(frame.includes("event: ping\n"));
  assert.ok(frame.includes("retry: 3000\n"));
  assert.ok(frame.includes('data: {"ok":true}\n\n'));

  const ac = new AbortController();
  const fakeReq = { signal: ac.signal };
  const res = Sse.channelResponse("orders-test", fakeReq, {
    heartbeatMs: 0,
    initialEvent: { event: "ready", data: { connected: true } },
  });

  assert.equal(res.headers.get("content-type"), "text/event-stream; charset=utf-8");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();

  const firstChunk = await reader.read();
  assert.ok(decoder.decode(firstChunk.value).includes("event: ready"));

  const count = Sse.publish("orders-test", "order.created", { id: 55 });
  assert.equal(count, 1);

  const secondChunk = await reader.read();
  const decodedSecond = decoder.decode(secondChunk.value);
  assert.ok(decodedSecond.includes("event: order.created"));
  assert.ok(decodedSecond.includes('"id":55'));

  ac.abort();
  await reader.cancel();
});

test("Health: check & handler report 200 ok and 503 error states", async () => {
  const db = new Database(1, 0, { DB_TYPE: "sqlite", DB_FILE: ":memory:" });
  await db.init();
  try {
    const okHandler = Health.handler({ db, checkCache: true, includeSystem: true });
    const res = await okHandler();
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.checks.database.ok, true);
    assert.ok(body.system?.memory);

    const errHandler = Health.handler({
      db,
      checks: {
        redisCritical: async () => ({ ok: false, error: "Down" }),
      },
    });
    const errRes = await errHandler();
    assert.equal(errRes.status, 503);
    const errBody = await errRes.json();
    assert.equal(errBody.status, "error");
  } finally {
    await db.close();
  }
});

test("Backup: create gzipped SQLite snapshot, mutate DB, restore original rows, and prune retention", async () => {
  const tmpDir = makeTempDir("seip-backup-");
  const dbPath = path.join(tmpDir, "app.db");
  const backupDir = path.join(tmpDir, "backups");
  const db = new Database(1, 0, { DB_TYPE: "sqlite", DB_FILE: dbPath });

  try {
    await db.init();
    await db.query("CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL)");
    await db.query("INSERT INTO notes (body) VALUES (?)", ["snapshot-one"]);

    const snap1 = await Backup.create({ dir: backupDir, db, keep: 2, prefix: "b" });
    assert.ok(snap1.filename.endsWith(".sqlite.gz"));
    assert.ok(snap1.size > 0);

    // Delete data after snapshot
    await db.query("DELETE FROM notes");
    const emptyRows = await db.query("SELECT * FROM notes");
    assert.equal(emptyRows.length, 0);

    // Create 2 more backups to trigger keep: 2 rotation check
    await new Promise((r) => setTimeout(r, 15));
    await Backup.create({ dir: backupDir, db, keep: 2, prefix: "b" });
    await new Promise((r) => setTimeout(r, 15));
    const snap3 = await Backup.create({ dir: backupDir, db, keep: 2, prefix: "b" });
    assert.equal(snap3.pruned.length, 1);

    // Note: restore using snap3 vs creating fresh snap with row
    await db.query("INSERT INTO notes (body) VALUES (?)", ["restorable"]);
    const snapWithData = await Backup.create({ dir: backupDir, db, keep: 10, prefix: "good" });
    await db.query("DELETE FROM notes");
    await Backup.restore(snapWithData.path, { db });

    const restoredRows = await db.query("SELECT * FROM notes");
    assert.equal(restoredRows.length, 1);
    assert.equal(restoredRows[0].body, "restorable");
  } finally {
    await db.close();
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});

test("CLIs: setupAdmin (with logs/cache & no CSV), makeAuth (JS/TS + better-auth), makeCrud, runDoctor, and Go cache/webhooks tests", async () => {
  // 1. CLI Scaffolding in isolated temp Next app
  const appDir = makeTempDir("seip-cli-e2e-");
  const db = new Database(1, 0, { DB_TYPE: "sqlite", DB_FILE: path.join(appDir, "app.db") });

  try {
    await fsp.writeFile(path.join(appDir, "package.json"), JSON.stringify({ name: "cli-test-app" }));
    await fsp.writeFile(
      path.join(appDir, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } })
    );
    await fsp.mkdir(path.join(appDir, "src", "app"), { recursive: true });
    await fsp.mkdir(path.join(appDir, "src", "models"), { recursive: true });
    await fsp.mkdir(path.join(appDir, "node_modules", "@seip"), { recursive: true });
    try {
      await fsp.symlink(
        REPO_ROOT,
        path.join(appDir, "node_modules", "@seip", "nextjs"),
        process.platform === "win32" ? "junction" : "dir"
      );
    } catch {
      const pkgDir = path.join(appDir, "node_modules", "@seip", "nextjs");
      await fsp.mkdir(path.join(pkgDir, "core"), { recursive: true });
      const rootPkg = JSON.parse(await fsp.readFile(path.join(REPO_ROOT, "package.json"), "utf8"));
      await fsp.writeFile(path.join(pkgDir, "package.json"), JSON.stringify(rootPkg, null, 2));
      const rootIndexUrl = new URL("../index.js", import.meta.url).href;
      const rootModelUrl = new URL("../core/model.js", import.meta.url).href;
      await fsp.writeFile(path.join(pkgDir, "index.js"), `export * from ${JSON.stringify(rootIndexUrl)};\nexport { default } from ${JSON.stringify(rootIndexUrl)};\n`);
      await fsp.writeFile(path.join(pkgDir, "core", "model.js"), `export * from ${JSON.stringify(rootModelUrl)};\nexport { default } from ${JSON.stringify(rootModelUrl)};\n`);
    }

    const adminRes = await setupAdmin({
      cwd: appDir,
      db,
      user: "boss@example.com",
      password: "Password123!",
      silent: true,
    });
    assert.ok(adminRes.copied.includes("src/app/admin/logs/page.jsx"));
    assert.ok(adminRes.copied.includes("src/app/api/admin/logs/route.js"));
    assert.ok(adminRes.copied.includes("src/app/api/admin/cache/route.js"));

    // Verify NO CSV export in admin templates
    const logsPageSrc = await fsp.readFile(path.join(appDir, "src/app/admin/logs/logs-viewer.jsx"), "utf8");
    const adminModelTableSrc = await fsp.readFile(path.join(appDir, "src/app/admin/model-table.jsx"), "utf8");
    assert.ok(!logsPageSrc.toLowerCase().includes("csv"));
    assert.ok(adminModelTableSrc.includes("exportable={false}"));

    // 2. makeAuth with tsconfig.json -> proxy.ts & better-auth bridge
    const authRes = await makeAuth({
      cwd: appDir,
      db,
      betterAuth: true,
      silent: true,
    });
    assert.equal(authRes.proxyExt, "ts");
    assert.ok(fs.existsSync(path.join(appDir, "src/proxy.ts")));
    assert.ok(fs.existsSync(path.join(appDir, "src/lib/better-auth-bridge.js")));
    assert.ok(fs.existsSync(path.join(appDir, "src/app/auth/layout.jsx")));
    assert.ok(fs.existsSync(path.join(appDir, "src/app/auth/login/page.jsx")));
    assert.ok(fs.existsSync(path.join(appDir, "src/app/auth/register/page.jsx")));
    assert.ok(fs.existsSync(path.join(appDir, "src/app/auth/forgot-password/page.jsx")));
    assert.ok(fs.existsSync(path.join(appDir, "src/app/auth/reset-password/page.jsx")));
    assert.ok(fs.existsSync(path.join(appDir, "src/app/dashboard/layout.jsx")));
    assert.ok(fs.existsSync(path.join(appDir, "src/app/dashboard/page.jsx")));
    assert.ok(fs.existsSync(path.join(appDir, "src/app/dashboard/profile/page.jsx")));

    // 3. makeCrud for a Product model
    await fsp.writeFile(
      path.join(appDir, "src/models/product.js"),
      `import { Model } from "@seip/nextjs/model";
export default class Product extends Model {
  static table = "products";
  static schema = {
    id: { type: "int", primary: true, auto: true },
    name: { type: "string", required: true },
    price: { type: "float", required: true },
    active: { type: "boolean", default: true },
  };
}
`
    );
    const crudRes = await makeCrud("Product", { cwd: appDir, silent: true });
    assert.equal(crudRes.routePath, "/products");
    assert.ok(fs.existsSync(path.join(appDir, "src/app/products/actions.js")));
    assert.ok(fs.existsSync(path.join(appDir, "src/app/products/form.jsx")));
    assert.ok(fs.existsSync(path.join(appDir, "src/app/products/table.jsx")));
    assert.ok(fs.existsSync(path.join(appDir, "src/app/products/page.jsx")));
    assert.ok(fs.existsSync(path.join(appDir, "src/app/products/new/page.jsx")));
    assert.ok(fs.existsSync(path.join(appDir, "src/app/products/[id]/edit/page.jsx")));

    const crudTableSrc = await fsp.readFile(path.join(appDir, "src/app/products/table.jsx"), "utf8");
    assert.ok(crudTableSrc.includes("exportable={false}"));

    // 4. runDoctor
    const prevSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = "0123456789abcdef0123456789abcdef";
    const docReport = await runDoctor({ cwd: appDir, db, json: true, silent: true });
    assert.equal(docReport.ok, true);
    assert.ok(docReport.checks.some((c) => c.name === "database" && c.status === "ok"));
    assert.ok(docReport.checks.some((c) => c.name === "proxy" && c.status === "ok"));
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;

    // 5. Go templates (cache.go & webhooks.go) real compilation + tests
    await makeGo("init", null, { cwd: appDir, silent: true });
    const jsSigned = Webhooks.sign('{"ping":1}', "go-js-secret");
    await fsp.writeFile(
      path.join(appDir, "internal/seip/cache_webhooks_test.go"),
      `package seip

import "testing"

func TestCachePrefixAndTags(t *testing.T) {
	SetCachePrefix("MiApp")
	if got := CachePrefix(); got != "miapp" {
		t.Fatalf("expected miapp, got %s", got)
	}
	if got := CacheTag("products"); got != "miapp:products" {
		t.Fatalf("expected miapp:products, got %s", got)
	}
	if got := CacheTag("miapp:products"); got != "miapp:products" {
		t.Fatalf("expected idempotent miapp:products, got %s", got)
	}
	if got := ModelTag("orders", "42"); got != "miapp:model:orders:42" {
		t.Fatalf("unexpected model tag: %s", got)
	}
	SetCachePrefix("")
}

func TestWebhookInteroperabilityWithJS(t *testing.T) {
	payload := []byte(\`{"ping":1}\`)
	jsSig := ${JSON.stringify(jsSigned)}
	if err := VerifyWebhookSignature(payload, jsSig, "go-js-secret", 300); err != nil {
		t.Fatalf("expected JS signature to verify in Go, got: %v", err)
	}
	goSig := SignWebhook(payload, "go-js-secret")
	if err := VerifyWebhookSignature(payload, goSig, "go-js-secret", 300); err != nil {
		t.Fatalf("expected Go signature to verify, got: %v", err)
	}
	if err := VerifyWebhookSignature([]byte(\`{"ping":2}\`), jsSig, "go-js-secret", 300); err == nil {
		t.Fatal("expected tampered payload to fail verification")
	}
}
`
    );

    const goTestOut = await execFileAsync("go", ["test", "./internal/seip/..."], { cwd: appDir });
    assert.ok(goTestOut.stdout.includes("ok"));
  } finally {
    await db.close();
    await fsp.rm(appDir, { recursive: true, force: true });
  }
});
