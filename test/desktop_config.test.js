import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeDesktop, syncDesktopRoutes, loadDesktopEnv, matchesPattern } from "../core/cli/desktop.js";
import { renderMarkdown } from "../templates/desktop/main/markdown.js";

const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

test("matchesPattern: prefixes, wildcards and home", () => {
  assert.equal(matchesPattern("/admin/pagos", "/admin"), true);
  assert.equal(matchesPattern("/administrar", "/admin"), false);
  assert.equal(matchesPattern("/api/webhooks_paypal", "/api/webhooks*"), true);
  assert.equal(matchesPattern("/dashboard", "/"), false);
  assert.equal(matchesPattern("/", "/"), true);
});

test("desktop: start route, excluded routes, offline auto login and env allowlist", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "seip-desktop-cfg-"));
  try {
    write(path.join(tmp, "package.json"), JSON.stringify({ name: "conta", version: "1.2.0" }));
    write(path.join(tmp, ".env"), "APP_NAME=conta\nJWT_SECRET=super-secret-jwt-value\nMP_ACCESS_TOKEN=APP_USR-secret-token\nNEXT_PUBLIC_SITE=https://x.test\n");
    write(path.join(tmp, "models", "user.js"), "export class User {}\n");
    const app = path.join(tmp, "src", "app");
    write(path.join(app, "layout.jsx"), "export default function L({children}){return children}\n");
    write(path.join(app, "page.jsx"), "export default function Landing(){return null}\n");
    write(path.join(app, "(auth)", "auth", "login", "page.jsx"), "export default function Login(){return null}\n");
    write(path.join(app, "(dashboard)", "layout.jsx"), "export default function D({children}){return children}\n");
    write(path.join(app, "(dashboard)", "dashboard", "page.jsx"), "export default function Dash(){return null}\n");
    write(path.join(app, "admin", "pagos", "page.jsx"), "export default function Pagos(){return null}\n");
    write(path.join(app, "admin", "layout.jsx"), "export default function A({children}){return children}\n");
    write(path.join(app, "api", "pagos", "crear", "route.js"), "export async function POST(){}\n");
    write(path.join(app, "api", "webhooks_paypal", "route.js"), "export async function POST(){}\n");

    makeDesktop({ cwd: tmp, silent: true });
    for (const f of ["main/background.js", "main/preload.cjs", "main/markdown.js", "main/preferences.html", "docs/manual.md", "docs/about.md", "instrumentation.js"]) {
      assert.ok(fs.existsSync(path.join(tmp, "desktop", f)), f);
    }
    const cfgPath = path.join(tmp, "desktop", "seip.desktop.json");
    const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    cfg.startRoute = "/dashboard";
    cfg.routes.exclude = ["/", "(auth)", "/admin", "/api/pagos", "/api/webhooks*"];
    cfg.autoLogin.enabled = true;
    fs.writeFileSync(cfgPath, JSON.stringify(cfg));

    const res = syncDesktopRoutes({ cwd: tmp, silent: true });
    const dApp = path.join(tmp, "desktop", "app");
    assert.ok(fs.existsSync(path.join(dApp, "layout.jsx")), "root layout kept");
    assert.ok(fs.existsSync(path.join(dApp, "dashboard", "page.jsx")));
    assert.match(fs.readFileSync(path.join(dApp, "route.js"), "utf8"), /Location: "\/dashboard"/);
    assert.equal(fs.existsSync(path.join(dApp, "page.js")), false);
    assert.equal(fs.existsSync(path.join(dApp, "auth")), false);
    assert.equal(fs.existsSync(path.join(dApp, "admin")), false);
    assert.equal(fs.existsSync(path.join(dApp, "api", "pagos")), false);
    assert.equal(fs.existsSync(path.join(dApp, "api", "webhooks_paypal")), false);
    const session = fs.readFileSync(path.join(dApp, "desktop-session", "route.js"), "utf8");
    assert.match(session, /createDesktopSessionHandler/);
    assert.match(session, /\.\.\/\.\.\/\.\.\/models\/user/);
    assert.deepEqual(res.warnings, []);
    const runtime = JSON.parse(fs.readFileSync(path.join(tmp, "desktop", "main", "runtime.json"), "utf8"));
    assert.equal(runtime.startRoute, "/dashboard");
    assert.equal(runtime.autoLogin.enabled, true);

    const { env, excluded } = loadDesktopEnv(tmp);
    assert.equal(env.APP_NAME, "conta");
    assert.equal(env.NEXT_PUBLIC_SITE, "https://x.test");
    assert.equal(env.JWT_SECRET, undefined);
    assert.equal(env.MP_ACCESS_TOKEN, undefined);
    assert.ok(excluded.includes("MP_ACCESS_TOKEN"));

    // Re-running keeps edited files and merges package.json
    fs.writeFileSync(path.join(tmp, "desktop", "docs", "manual.md"), "# Mio\n");
    const again = makeDesktop({ cwd: tmp, silent: true });
    assert.equal(fs.readFileSync(path.join(tmp, "desktop", "docs", "manual.md"), "utf8"), "# Mio\n");
    assert.ok(Array.isArray(again.skipped));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("desktop markdown renderer escapes HTML and builds a table of contents", () => {
  const { html, toc } = renderMarkdown("# Título\n\n<script>x</script> **b** [l](javascript:alert(1))\n\n## Uno\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n");
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(html, /javascript:/);
  assert.match(html, /<h1 id="titulo">/);
  assert.match(html, /<table>/);
  assert.equal(toc.length, 2);
});

test("desktop next.config inherits cacheComponents from the web project and builds with an empty database", () => {
  const tpl = fs.readFileSync(new URL("../templates/desktop/next.config.mjs", import.meta.url), "utf8");
  assert.match(tpl, /"cacheComponents",/);
  assert.match(tpl, /"partialPrefetching",/);
  assert.doesNotMatch(tpl, /"env",\n\];/);
  const nextScript = fs.readFileSync(new URL("../templates/desktop/scripts/next.js", import.meta.url), "utf8");
  assert.match(nextScript, /\.build-data/);
  assert.match(nextScript, /prepareDesktopDatabase/);
});
