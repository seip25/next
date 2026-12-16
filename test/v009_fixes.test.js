import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Auth } from "../core/auth.js";
import { Database } from "../core/database.js";
import { Model } from "../core/model.js";
import { ensureAdminProxy } from "../core/cli/admin.js";
import { makeUi, isCreateNextAppGlobals } from "../core/cli/ui.js";
import { makeCrud } from "../core/cli/crud.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SECRET = "v009-test-secret-v009-test-secret-0123456789";

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

test("Auth scope: admin and user sessions never accept each other's tokens", async () => {
  const adminToken = (await Auth.login({ id: 1, email: "boss@x.com", role: "superadmin" }, { scope: "admin", secret: SECRET, cookieStore: { set() {} } })).token;
  const userToken = (await Auth.login({ id: 1, email: "ana@x.com", role: "user" }, { scope: "user", secret: SECRET, cookieStore: { set() {} } })).token;

  const reqWith = (cookie, token) => new Request("http://localhost/x", { headers: { cookie: `${cookie}=${encodeURIComponent(token)}` } });

  // Same id, same secret: only the matching scope is accepted.
  assert.equal((await Auth.user(reqWith("auth", userToken), { cookieKey: "auth", secret: SECRET, scope: "user" })).email, "ana@x.com");
  assert.equal(await Auth.user(reqWith("auth", adminToken), { cookieKey: "auth", secret: SECRET, scope: "user" }), null);
  assert.equal(await Auth.user(reqWith("admin_auth", userToken), { cookieKey: "admin_auth", secret: SECRET, scope: "admin" }), null);
  await assert.rejects(() => Auth.requireAuth(reqWith("auth", adminToken), { secret: SECRET, scope: "user" }), (err) => err.status === 401);
  // No scope option: backward compatible (any valid token).
  assert.ok(await Auth.user(reqWith("auth", adminToken), { cookieKey: "auth", secret: SECRET }));

  // Bearer header with an admin token cannot open /dashboard.
  const bearerReq = new Request("http://localhost/dashboard/profile", { headers: { Authorization: `Bearer ${adminToken}` } });
  const res = await Auth.handleProxy(bearerReq, {
    protectedRoutes: ["/dashboard"],
    redirectToLogin: "/auth/login",
    cookieKey: "auth",
    scope: "user",
    secret: SECRET,
  });
  assert.equal(res.status, 307);
  assert.equal(new URL(res.headers.get("location")).pathname, "/auth/login");

  // A "user" token with an admin-like role cannot open /admin either.
  const sneaky = Auth.generateToken({ id: 9, role: "admin", _scope: "user" }, SECRET, "10m");
  const adminReq = new Request("http://localhost/admin", { headers: { cookie: `admin_auth=${sneaky}` } });
  const adminRes = await Auth.handleProxy(adminReq, {
    roleRoutes: { "/admin": ["superadmin", "admin", "viewer"] },
    redirectToLogin: "/admin/login",
    cookieKey: "admin_auth",
    scope: "admin",
    secret: SECRET,
  });
  assert.equal(new URL(adminRes.headers.get("location")).pathname, "/admin/login");
});

test("templates: /admin uses its own cookie + scope everywhere, /dashboard uses the user scope", () => {
  const config = read("templates/admin/admin.config.js");
  assert.match(config, /ADMIN_COOKIE_KEY = "admin_auth"/);
  assert.match(config, /ADMIN_SCOPE = "admin"/);

  for (const f of ["api-cache-route.js", "api-logs-route.js", "api-metrics-route.js", "layout.jsx", "logs-page.jsx", "model-page.jsx", "page.jsx"]) {
    const src = read(`templates/admin/${f}`);
    const checks = (src.match(/cookieKey: ADMIN_COOKIE_KEY/g) || []).length;
    const scoped = (src.match(/scope: ADMIN_SCOPE/g) || []).length;
    assert.ok(checks > 0 && checks === scoped, `${f}: every admin auth check must carry ADMIN_SCOPE`);
  }
  const adminActions = read("templates/admin/actions.js");
  assert.equal((adminActions.match(/scope: ADMIN_SCOPE, cookieStore/g) || []).length, 2);
  assert.match(adminActions, /pending\.scope !== ADMIN_SCOPE/);

  const userActions = read("templates/auth/actions.js");
  assert.match(userActions, /pending\.scope !== AUTH_SCOPE/);
  assert.ok(!/Auth\.login\([^;]*\{ cookieKey: AUTH_COOKIE_KEY, cookieStore \}/.test(userActions), "user logins must be scoped");
  for (const f of ["dashboard-layout.jsx", "dashboard-page.jsx", "profile-page.jsx"]) {
    assert.match(read(`templates/auth/${f}`), /scope: AUTH_SCOPE/);
  }

  const proxy = read("templates/auth/proxy.tpl.js");
  assert.match(proxy, /const ADMIN_SESSION = \{ cookieKey: "admin_auth", scope: "admin" \};/);
  assert.match(proxy, /const USER_SESSION = \{ cookieKey: "auth", scope: "user" \};/);

  const goAuth = read("templates/go/auth.go");
  assert.match(goAuth, /Scope string/);
  assert.match(read("templates/go/metrics_stream_route.go"), /CookieKey: "admin_auth", Scope: "admin"/);
});

test("admin: ensureAdminProxy keeps proxy.js in sync with admin.config.js", () => {
  const tmp = makeTmpDir("seip-v009-proxy-");
  try {
    const appDir = path.join(tmp, "src", "app");
    writeFile(path.join(appDir, "admin", "admin.config.js"), read("templates/admin/admin.config.js"));

    // No proxy yet
    assert.equal(ensureAdminProxy(tmp, appDir).status, "missing");

    // Current make:auth template: already in sync
    writeFile(path.join(tmp, "src", "proxy.js"), read("templates/auth/proxy.tpl.js"));
    assert.equal(ensureAdminProxy(tmp, appDir).status, "ok");

    // Proxy generated by older versions (admin block on cookie "auth"): patched
    const legacy = `import { Auth } from "@seip/nextjs/auth";
export async function proxy(request) {
  if (request.nextUrl.pathname.startsWith("/admin")) {
    return Auth.handleProxy(request, {
      roleRoutes: { "/admin": ["superadmin", "admin", "viewer"] },
      redirectToLogin: "/admin/login",
      redirectToForbidden: "/admin/login",
      cookieKey: "auth",
    });
  }
}
`;
    writeFile(path.join(tmp, "src", "proxy.js"), legacy);
    const res = ensureAdminProxy(tmp, appDir);
    assert.equal(res.status, "patched");
    const patched = fs.readFileSync(path.join(tmp, "src", "proxy.js"), "utf8");
    assert.match(patched, /cookieKey: "admin_auth",\n\s+scope: "admin",/);
    assert.equal(ensureAdminProxy(tmp, appDir).status, "ok");

    // Custom proxy without /admin: reported as unprotected
    writeFile(path.join(tmp, "src", "proxy.js"), "export function proxy() {}\n");
    assert.equal(ensureAdminProxy(tmp, appDir).status, "unprotected");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("ui: the create-next-app example globals.css is replaced (with .bak), custom CSS is kept", () => {
  const cna = `:root {
  --background: #ffffff;
  --foreground: #171717;
}

@media (prefers-color-scheme: dark) {
  :root {
    --background: #0a0a0a;
    --foreground: #ededed;
  }
}

body {
  color: var(--foreground);
  background: var(--background);
  font-family: Arial, Helvetica, sans-serif;
}

a {
  color: inherit;
  text-decoration: none;
}
`;
  assert.equal(isCreateNextAppGlobals(cna), true);
  assert.equal(isCreateNextAppGlobals(".hero { color: red; }\n"), false);

  const tmp = makeTmpDir("seip-v009-ui-");
  try {
    writeFile(path.join(tmp, "package.json"), JSON.stringify({ name: "x", dependencies: { bootstrap: "5", "@seip/bootstrap-material": "1" } }));
    // Even when an older init already prepended the imports.
    const globals = path.join(tmp, "src", "app", "globals.css");
    writeFile(globals, `@import "bootstrap/dist/css/bootstrap.min.css";\n@import "@seip/bootstrap-material/css/min";\n@import "../ui/theme.css";\n${cna}`);
    const res = makeUi(["button"], { cwd: tmp, silent: true });
    assert.equal(res.globalCssStatus, "reset");
    const css = fs.readFileSync(globals, "utf8");
    assert.ok(!css.includes("--background"), "example CSS must be gone");
    assert.ok(!/font-family:\s*Arial/.test(css));
    assert.match(css, /@import "bootstrap\/dist\/css\/bootstrap\.min\.css";/);
    assert.match(css, /@import "\.\.\/ui\/theme\.css";/);
    assert.ok(fs.readFileSync(`${globals}.bak`, "utf8").includes("--background: #ffffff"));

    // Custom globals: only the imports are added
    writeFile(globals, ".hero { color: red; }\n");
    const res2 = makeUi(["button"], { cwd: tmp, silent: true });
    assert.equal(res2.globalCssStatus, "patched");
    assert.match(fs.readFileSync(globals, "utf8"), /\.hero \{ color: red; \}/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("ui: theme.css maps Bootstrap dark tokens for data-bs-theme=auto (no white boxes in system dark mode)", () => {
  const css = read("ui/theme.css");
  const autoBlock = css.slice(css.indexOf("@media (prefers-color-scheme: dark)"));
  for (const v of ["--bs-body-bg-rgb", "--bs-tertiary-bg-rgb", "--bs-secondary-bg-rgb", "--bs-emphasis-color-rgb", "--bs-border-color-translucent"]) {
    assert.ok(autoBlock.includes(v), `auto dark block must define ${v}`);
  }
  assert.match(css, /\[data-bs-theme="dark"\] \{\s*--bs-body-bg-rgb: 18, 18, 18;/);
  assert.match(autoBlock, /\[data-bs-theme="auto"\] \.form-select/);
});

test("crud: --auth checks the session in every page before reading data, and the table comes from a migration", async () => {
  const tmp = makeTmpDir("seip-v009-crud-");
  const db = new Database(1, 0, { DB_TYPE: "sqlite", DB_FILE: path.join(tmp, "app.db") });
  const prevDb = Model._dbInstance;
  try {
    writeFile(path.join(tmp, "package.json"), JSON.stringify({ name: "crud-app", type: "module" }));
    writeFile(path.join(tmp, "jsconfig.json"), JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }));
    fs.mkdirSync(path.join(tmp, "src", "app"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "node_modules", "@seip"), { recursive: true });
    fs.symlinkSync(REPO_ROOT, path.join(tmp, "node_modules", "@seip", "nextjs"), process.platform === "win32" ? "junction" : "dir");
    writeFile(
      path.join(tmp, "src", "models", "item.js"),
      `import { Model } from "@seip/nextjs/model";
export default class Item extends Model {
  static table = "items";
  static schema = {
    id: { type: "int", primary: true, auto: true },
    name: { type: "string", required: true },
  };
}
`
    );
    await db.init();
    Model.setDatabase(db);

    await makeCrud("Item", { cwd: tmp, auth: true, silent: true });
    const crud = (rel) => fs.readFileSync(path.join(tmp, "src", "app", "items", rel), "utf8");
    assert.match(crud("require-session.js"), /Auth\.requireAuth\(cookieStore, \{ redirectTo: "\/auth\/login\?from=%2Fitems" \}\)/);
    // A layout does not protect page data (Next renders both in parallel): every page checks before reading.
    assert.ok(!fs.existsSync(path.join(tmp, "src", "app", "items", "layout.jsx")));
    for (const page of ["page.jsx", "new/page.jsx", "[id]/edit/page.jsx"]) {
      const src = crud(page);
      assert.match(src, /await requireCrudSession\(\);/, `${page} must require a session`);
      assert.match(src, /<Suspense/, `${page} must read cookies inside <Suspense>`);
    }
    assert.ok(crud("page.jsx").indexOf("requireCrudSession();") < crud("page.jsx").indexOf("Model.all("));
    assert.ok(crud("[id]/edit/page.jsx").indexOf("requireCrudSession();") < crud("[id]/edit/page.jsx").indexOf("Model.find("));
    assert.match(crud("actions.js"), /auth: true/);

    const migrations = fs.readdirSync(path.join(tmp, "database", "migrations"));
    assert.equal(migrations.filter((f) => f.endsWith("_create_items.sql")).length, 1);
    const tracked = await db.query("SELECT name FROM _seip_migrations", []);
    assert.ok(tracked.some((r) => r.name.endsWith("_create_items.sql")));

    // Without --auth the pages stay public and no session helper is generated
    await makeCrud("Item", { cwd: tmp, route: "public-items", silent: true });
    assert.ok(!fs.existsSync(path.join(tmp, "src", "app", "public-items", "require-session.js")));
    assert.ok(!fs.readFileSync(path.join(tmp, "src", "app", "public-items", "page.jsx"), "utf8").includes("requireCrudSession"));
    assert.equal(fs.readdirSync(path.join(tmp, "database", "migrations")).length, 1, "migration is reused");
  } finally {
    Model._dbInstance = prevDb;
    await db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
