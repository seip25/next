import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { AdminKit, Auth, Database, Metrics, Model, Otp, Hash } from "../index.js";
import { setupAdmin } from "../core/cli/admin.js";
import { makeGo } from "../core/cli/go.js";

const SECRET = "go-interop-test-secret-key-32-characters!";
const tmpDirs = [];

function makeTmpDir(prefix = "seip-phase3-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

after(async () => {
  await Database.closeAll().catch(() => {});
  for (const dir of tmpDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Metrics, AdminKit, Admin CLI, and Go Route Handlers", () => {
  it("Metrics.collect returns real CPU, RAM, disk, process, and database ping telemetry", async () => {
    const dir = makeTmpDir("seip-metrics-");
    const db = new Database(1, 0, { DB_TYPE: "sqlite", DB_FILE: path.join(dir, "metrics.db") });
    await db.init();
    await db.query("CREATE TABLE ping_check (id INTEGER PRIMARY KEY)");

    try {
      const m = await Metrics.collect({ diskPath: dir, includeDb: true, db, sampleMs: 40 });
      assert.ok(m.timestamp);
      assert.ok(m.cpu.cores >= 1);
      assert.ok(m.cpu.usagePercent === null || (m.cpu.usagePercent >= 0 && m.cpu.usagePercent <= 100));
      assert.ok(m.memory.total > 0);
      assert.ok(m.memory.usedPercent >= 0 && m.memory.usedPercent <= 100);
      assert.ok(m.disk && m.disk.total > 0);
      assert.equal(m.process.runtime, "node");
      assert.ok(m.process.pid > 0);
      assert.ok(m.host.hostname);
      assert.equal(m.database.connected, true);
      assert.equal(m.database.type, "sqlite");
      assert.ok(m.database.latencyMs >= 0);
      assert.ok(m.database.sizeBytes > 0);
      assert.equal(Metrics.formatBytes(1536, 1), "1.5 KB");
      assert.equal(Metrics.formatBytes(null), "n/a");
    } finally {
      await db.close();
    }
  });

  it("AdminKit introspects models, omits sensitive fields, queries safely, and has no CSV export", async () => {
    assert.equal(AdminKit.exportCsv, undefined);

    const db = new Database(1, 0, { DB_TYPE: "sqlite", DB_FILE: ":memory:" });
    await db.init();

    class Account extends Model {
      static table = "accounts";
      static schema = {
        id: { type: "int", primary: true, auto: true },
        email: { type: "string", required: true },
        role: { type: "string", default: "viewer" },
        otp_enabled: { type: "boolean", default: true },
        password: { type: "string", hash: true, hidden: true },
        otp_secret: { type: "string", hidden: true },
        api_token: { type: "string" },
      };
    }
    Account.setDatabase(db);

    try {
      await db.query(Account.toDDL("sqlite"));
      await Account.create({
        email: "alice@example.com",
        role: "superadmin",
        otp_enabled: true,
        password: "Password123",
        otp_secret: "JBSWY3DPEHPK3PXP",
        api_token: "secret-tok",
      });
      await Account.create({
        email: "bob@example.com",
        role: "viewer",
        otp_enabled: false,
        password: "Password123",
      });

      const registry = AdminKit.registerModels([Account]);
      const entry = registry.bySlug.accounts;
      assert.ok(entry);
      const colKeys = entry.columns.map((c) => c.key);
      assert.ok(colKeys.includes("email"));
      assert.ok(colKeys.includes("role"));
      assert.ok(colKeys.includes("otp_enabled"));
      assert.ok(!colKeys.includes("password"));
      assert.ok(!colKeys.includes("otp_secret"));
      assert.ok(!colKeys.includes("api_token"));

      const res = await AdminKit.queryModel(entry, { q: "alice", f_otp_enabled: "true" });
      assert.equal(res.total, 1);
      assert.equal(res.data[0].email, "alice@example.com");
      assert.equal(res.data[0].password, undefined);
      assert.equal(res.data[0].otp_secret, undefined);
      assert.equal(res.data[0].api_token, undefined);
    } finally {
      await db.close();
    }
  });

  it("setupAdmin scaffolds src/ and root layouts, enables 2FA by default, and supports --no-2fa / --reset-2fa", async () => {
    const srcProj = makeTmpDir("seip-admin-src-");
    fs.mkdirSync(path.join(srcProj, "src", "app"), { recursive: true });
    fs.writeFileSync(path.join(srcProj, "src", "app", "globals.css"), '@import "tailwindcss";\n');
    fs.writeFileSync(
      path.join(srcProj, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } })
    );

    const db = new Database(1, 0, { DB_TYPE: "sqlite", DB_FILE: path.join(srcProj, "admin.db") });
    try {
      const res = await setupAdmin({
        cwd: srcProj,
        db,
        user: "admin@example.com",
        password: "password123",
        silent: true,
      });

      assert.ok(fs.existsSync(path.join(srcProj, "src", "models", "admin.js")));
      assert.ok(fs.existsSync(path.join(srcProj, "src", "app", "admin", "page.jsx")));
      assert.ok(fs.existsSync(path.join(srcProj, "src", "app", "admin", "login", "page.jsx")));
      assert.ok(fs.existsSync(path.join(srcProj, "src", "app", "admin", "models", "[slug]", "page.jsx")));
      assert.ok(fs.existsSync(path.join(srcProj, "src", "app", "api", "admin", "metrics", "route.js")));
      assert.ok(!fs.existsSync(path.join(srcProj, "src", "app", "api", "admin", "export")));
      assert.ok(fs.existsSync(path.join(srcProj, "src", "ui", "datatable.jsx")));

      // Ensure @/ imports resolved and no CSV export button enabled
      const configSrc = fs.readFileSync(path.join(srcProj, "src", "app", "admin", "admin.config.js"), "utf8");
      assert.match(configSrc, /@\/models\/admin/);
      const tableSrc = fs.readFileSync(path.join(srcProj, "src", "app", "admin", "model-table.jsx"), "utf8");
      assert.match(tableSrc, /exportable=\{false\}/);

      assert.equal(res.admin.email, "admin@example.com");
      assert.equal(res.admin.role, "superadmin");
      assert.equal(Boolean(res.admin.otp_enabled), true);
      assert.equal(res.otp.enabled, true);
      assert.ok(res.otp.secret);
      assert.equal(res.otp.recoveryCodes.length, 8);

      // Verify generated TOTP secret works against DB stored row
      const rowWithHidden = await db.query("SELECT * FROM admins WHERE email = ?", ["admin@example.com"], {
        return_row: true,
      });
      assert.equal(await Hash.verify("password123", rowWithHidden.password), true);
      const code = Otp.generate(rowWithHidden.otp_secret);
      assert.equal(Otp.verify(code, rowWithHidden.otp_secret).valid, true);

      // Reset 2FA rotates secret
      const oldSecret = rowWithHidden.otp_secret;
      const resetRes = await setupAdmin({
        cwd: srcProj,
        db,
        user: "admin@example.com",
        reset2fa: true,
        silent: true,
      });
      assert.notEqual(resetRes.otp.secret, oldSecret);

      // Root project (no src/, no tsconfig alias) uses relative paths and supports --no-2fa
      const rootProj = makeTmpDir("seip-admin-root-");
      fs.mkdirSync(path.join(rootProj, "app"), { recursive: true });
      const dbRoot = new Database(1, 0, { DB_TYPE: "sqlite", DB_FILE: path.join(rootProj, "root.db") });
      try {
        const rootRes = await setupAdmin({
          cwd: rootProj,
          db: dbRoot,
          user: "viewer@example.com",
          password: "password123",
          role: "viewer",
          twoFactor: false,
          silent: true,
        });
        assert.ok(fs.existsSync(path.join(rootProj, "models", "admin.js")));
        assert.ok(fs.existsSync(path.join(rootProj, "app", "admin", "page.jsx")));
        assert.equal(rootRes.otp.enabled, false);
        assert.equal(Boolean(rootRes.admin.otp_enabled), false);

        const loginSrc = fs.readFileSync(path.join(rootProj, "app", "admin", "login", "page.jsx"), "utf8");
        assert.match(loginSrc, /\.\.\/\.\.\/\.\.\/ui/);
      } finally {
        await dbRoot.close();
      }
    } finally {
      await db.close();
    }
  });

  it("CLI bin/cli.js executes `admin --user ... --password ...` end-to-end", () => {
    const cliProj = makeTmpDir("seip-admin-cli-");
    fs.mkdirSync(path.join(cliProj, "src", "app"), { recursive: true });
    const cliBin = path.resolve(import.meta.dirname, "..", "bin", "cli.js");

    const out = execFileSync(
      process.execPath,
      [cliBin, "admin", "--user", "cli@example.com", "--password", "password123"],
      { cwd: cliProj, encoding: "utf8" }
    );
    assert.match(out, /Panel Admin instalado/);
    assert.match(out, /cli@example\.com/);
    assert.match(out, /Secreto manual/);
    assert.ok(fs.existsSync(path.join(cliProj, "database", "app.db")));
  });

  it("make:go scaffolds route.go files and Go verifies Node @seip/nextjs tokens + SSE + Metrics", async () => {
    const goProj = makeTmpDir("seip-go-interop-");
    fs.mkdirSync(path.join(goProj, "src", "app"), { recursive: true });
    fs.mkdirSync(path.join(goProj, "src", "models"), { recursive: true });
    fs.writeFileSync(path.join(goProj, "package.json"), JSON.stringify({ name: "my-next-app" }));

    // Create a sample model for `make:go model`
    const modelUrl = pathToFileURL(path.resolve(import.meta.dirname, "..", "core", "model.js")).href;
    fs.writeFileSync(
      path.join(goProj, "src", "models", "product.js"),
      `import { Model } from "${modelUrl}";
       export default class Product extends Model {
         static table = "products";
         static schema = {
           id: { type: "int", primary: true, auto: true },
           name: { type: "string", required: true },
           secret_token: { type: "string", hidden: true }
         };
       }`
    );

    const initRes = await makeGo("init", null, { cwd: goProj, silent: true });
    assert.ok(fs.existsSync(path.join(goProj, "go.mod")));
    assert.ok(fs.existsSync(path.join(goProj, "internal", "seip", "auth.go")));
    assert.ok(fs.existsSync(path.join(goProj, "internal", "seip", "sse.go")));
    assert.ok(fs.existsSync(path.join(goProj, "internal", "seip", "metrics.go")));
    assert.ok(fs.existsSync(path.join(goProj, "src", "app", "api", "admin", "metrics", "stream", "route.go")));

    await makeGo("sse", "notifications", { cwd: goProj, silent: true });
    assert.ok(fs.existsSync(path.join(goProj, "src", "app", "api", "notifications", "route.go")));

    await makeGo("model", "Product", { cwd: goProj, silent: true });
    const modelRoutePath = path.join(goProj, "src", "app", "api", "products", "route.go");
    assert.ok(fs.existsSync(modelRoutePath));
    const modelRouteSrc = fs.readFileSync(modelRoutePath, "utf8");
    assert.doesNotMatch(modelRouteSrc, /secret_token/);
    assert.doesNotMatch(modelRouteSrc, /text\/csv/);

    // Generate real tokens from Node.js Auth and test Go decryption/verification via `go test ./...`
    const validToken = Auth.generateToken({ id: 42, email: "admin@example.com", role: "superadmin" }, SECRET, "10m");
    const viewerToken = Auth.generateToken({ id: 7, roles: ["viewer"] }, SECRET, "10m");
    const challengeToken = Auth.createTwoFactorChallenge({ id: 42, role: "superadmin" }, { secret: SECRET });
    const expiredToken = Auth.generateToken({ id: 42, role: "superadmin" }, SECRET, 1);

    // Tamper signature on validToken
    const parts = validToken.split(".");
    const tamperedSig = parts[2].slice(0, -1) + (parts[2].endsWith("A") ? "B" : "A");
    const tamperedToken = `${parts[0]}.${parts[1]}.${tamperedSig}`;

    // Wait >1s so expiredToken is expired before Go runs
    await new Promise((r) => setTimeout(r, 1100));

    const goTestCode = `package seip

import (
\t"net/http"
\t"net/http/httptest"
\t"testing"
\t"time"
)

func TestNodeAuthInterop(t *testing.T) {
\tsecret := ${JSON.stringify(SECRET)}

\tuser, err := VerifyToken(${JSON.stringify(validToken)}, secret)
\tif err != nil {
\t\tt.Fatalf("expected valid token to verify, got: %v", err)
\t}
\tif user["email"] != "admin@example.com" {
\t\tt.Fatalf("unexpected email: %v", user["email"])
\t}
\tif !HasRole(user, "superadmin", "admin") {
\t\tt.Fatalf("expected HasRole true for superadmin")
\t}
\tif HasRole(user, "editor") {
\t\tt.Fatalf("expected HasRole false for editor")
\t}

\t// Multi-role array support
\tviewer, err := VerifyToken(${JSON.stringify(viewerToken)}, secret)
\tif err != nil {
\t\tt.Fatalf("expected viewer token to verify, got: %v", err)
\t}
\tif !HasRole(viewer, "viewer") {
\t\tt.Fatalf("expected HasRole true for roles[] viewer")
\t}

\t// Reject 2FA challenge tokens
\tif _, err := VerifyToken(${JSON.stringify(challengeToken)}, secret); err == nil {
\t\tt.Fatalf("expected 2fa_challenge token to be rejected")
\t}

\t// Reject expired & tampered tokens
\tif _, err := VerifyToken(${JSON.stringify(expiredToken)}, secret); err == nil {
\t\tt.Fatalf("expected expired token to be rejected")
\t}
\tif _, err := VerifyToken(${JSON.stringify(tamperedToken)}, secret); err == nil {
\t\tt.Fatalf("expected tampered token to be rejected")
\t}

\t// RequireRole middleware over Cookie & Bearer
\th := RequireRoleWithOptions(func(w http.ResponseWriter, r *http.Request) {
\t\tu, ok := UserFromContext(r.Context())
\t\tif !ok || u["role"] != "superadmin" {
\t\t\tt.Fatalf("missing user in context")
\t\t}
\t\tw.WriteHeader(http.StatusOK)
\t}, RequestOptions{Secret: secret}, "superadmin")

\treqCookie := httptest.NewRequest("GET", "/api/admin/metrics/stream", nil)
\treqCookie.AddCookie(&http.Cookie{Name: "auth", Value: ${JSON.stringify(validToken)}})
\trecCookie := httptest.NewRecorder()
\th(recCookie, reqCookie)
\tif recCookie.Code != http.StatusOK {
\t\tt.Fatalf("expected 200 via cookie, got %d", recCookie.Code)
\t}

\treqForbidden := httptest.NewRequest("GET", "/api/admin/metrics/stream", nil)
\treqForbidden.Header.Set("Authorization", "Bearer "+${JSON.stringify(viewerToken)})
\trecForbidden := httptest.NewRecorder()
\th(recForbidden, reqForbidden)
\tif recForbidden.Code != http.StatusForbidden {
\t\tt.Fatalf("expected 403 for viewer, got %d", recForbidden.Code)
\t}
}

func TestSSEHubAndMetrics(t *testing.T) {
\thub := NewHub()
\tch, cancel := hub.Subscribe("updates")
\tdefer cancel()

\tdelivered := hub.Publish("updates", Event{Event: "ping", Data: map[string]int{"n": 1}})
\tif delivered != 1 {
\t\tt.Fatalf("expected 1 subscriber, got %d", delivered)
\t}
\tselect {
\tcase ev := <-ch:
\t\tif ev.Event != "ping" {
\t\t\tt.Fatalf("unexpected event: %s", ev.Event)
\t\t}
\tcase <-time.After(time.Second):
\t\tt.Fatalf("timed out waiting for SSE event")
\t}

\tm := CollectMetrics(".")
\tif m.CPU.Cores < 1 || m.Process.Runtime != "go" {
\t\tt.Fatalf("unexpected metrics: %+v", m)
\t}
}
`;

    fs.writeFileSync(path.join(goProj, "internal", "seip", "interop_test.go"), goTestCode, "utf8");

    // Compile all generated route packages and execute Go tests
    execFileSync("go", ["test", "./..."], { cwd: goProj, stdio: "pipe" });
    execFileSync("go", ["build", "./..."], { cwd: goProj, stdio: "pipe" });
    assert.ok(initRes.moduleName);
  });
});
