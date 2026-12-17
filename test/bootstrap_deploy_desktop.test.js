import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Config } from "../core/config.js";
import { Auth } from "../core/auth.js";
import { Seo } from "../core/seo.js";
import { AdminKit } from "../core/admin.js";
import { makeUi } from "../core/cli/ui.js";
import { runInit } from "../core/cli/init.js";
import { packDeployRelease, buildRemoteDeployScript, sanitizeVersion } from "../core/cli/deploy.js";
import { makeDesktop, syncDesktopRoutes } from "../core/cli/desktop.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("UI & Templates use Tailwind CSS v4 (shadcn-style) with configurable themes and zero Bootstrap classes", () => {
  const themeCss = fs.readFileSync(path.join(REPO_ROOT, "ui", "theme.css"), "utf8");
  assert.match(themeCss, /@custom-variant\s+dark/);
  assert.match(themeCss, /@theme\s+inline/);
  assert.match(themeCss, /\[data-theme="emerald"\]/);
  assert.doesNotMatch(themeCss, /@seip\/bootstrap-material/);

  const tmp = makeTmpDir("seip-tw-ui-");
  try {
    fs.mkdirSync(path.join(tmp, "src", "app"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ name: "tw-demo", devDependencies: { tailwindcss: "^4.1.0", "@tailwindcss/postcss": "^4.1.0" } }));
    fs.writeFileSync(path.join(tmp, "src", "app", "globals.css"), '@import "bootstrap/dist/css/bootstrap.min.css";\nbody { margin: 0; }\n');

    const res = makeUi(["button", "datatable", "theme-toggle"], { cwd: tmp, theme: "teal", silent: true });
    assert.ok(res.copied.includes("theme.css"));
    assert.ok(res.copied.includes("button.jsx"));
    assert.ok(res.copied.includes("datatable.jsx"));
    assert.equal(res.theme, "teal");

    // Creates postcss.config.mjs for @tailwindcss/postcss
    assert.equal(fs.existsSync(path.join(tmp, "postcss.config.mjs")), true);
    assert.match(fs.readFileSync(path.join(tmp, "postcss.config.mjs"), "utf8"), /@tailwindcss\/postcss/);

    // Bakes chosen theme preset into copied theme.css
    const copiedTheme = fs.readFileSync(path.join(tmp, "src", "ui", "theme.css"), "utf8");
    assert.match(copiedTheme, /--ui-primary:\s*#0d9488;/);

    // Rejects unknown theme preset
    assert.throws(() => makeUi(["button"], { cwd: tmp, theme: "neon-invalid", silent: true }), /Tema desconocido/);

    // globals.css imports tailwindcss + theme.css
    const css = fs.readFileSync(path.join(tmp, "src", "app", "globals.css"), "utf8");
    assert.match(css, /@import\s+["']tailwindcss["']/);
    assert.match(css, /theme\.css/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("runInit scaffolds .env with strong JWT_SECRET, standalone next.config, globals.css, and Tailwind v4 UI", async () => {
  const tmp = makeTmpDir("seip-init-");
  try {
    fs.mkdirSync(path.join(tmp, "src", "app"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ name: "mi-proyecto", version: "0.1.0" }));

    const res = await runInit({ cwd: tmp, agents: true, theme: "emerald", silent: true });
    assert.equal(res.appName, "mi-proyecto");
    assert.equal(res.env.created, true);
    assert.ok(res.agentFiles.includes("AGENTS.md"));
    assert.ok(res.agentFiles.includes("CLAUDE.md"));
    assert.ok(res.agentFiles.includes(".agents/skills/seip-nextjs/SKILL.md"));
    assert.ok(fs.existsSync(path.join(tmp, "AGENTS.md")));
    assert.ok(fs.existsSync(path.join(tmp, "CLAUDE.md")));
    assert.ok(fs.existsSync(path.join(tmp, ".agents", "skills", "seip-nextjs", "SKILL.md")));

    const envText = fs.readFileSync(path.join(tmp, ".env"), "utf8");
    const secretMatch = envText.match(/^JWT_SECRET=([a-f0-9]+)$/m);
    assert.ok(secretMatch && secretMatch[1].length >= 64, "Expected cryptographic JWT_SECRET in .env");
    assert.match(envText, /^CACHE_PREFIX=mi-proyecto$/m);

    const nextCfg = fs.readFileSync(path.join(tmp, "next.config.mjs"), "utf8");
    assert.match(nextCfg, /output:\s*["']standalone["']/);

    const globalsCss = fs.readFileSync(path.join(tmp, "src", "app", "globals.css"), "utf8");
    assert.match(globalsCss, /@import\s+["']tailwindcss["']/);
    assert.match(globalsCss, /theme\.css/);
    assert.match(fs.readFileSync(path.join(tmp, "src", "ui", "theme.css"), "utf8"), /--ui-primary:\s*#059669;/);

    assert.ok(fs.existsSync(path.join(tmp, "src", "models")));
    assert.ok(fs.existsSync(path.join(tmp, "src", "services")));
    assert.ok(fs.existsSync(path.join(tmp, "src", "ui", "datatable.jsx")));
    assert.ok(fs.existsSync(path.join(tmp, ".gitignore")));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("AdminKit supports custom read-only sources alongside Models and sanitizes sensitive columns", async () => {
  const registry = AdminKit.registerModels([
    {
      slug: "audit-feed",
      label: "Auditoría",
      table: "audit_view",
      columns: [
        { key: "id", header: "ID" },
        { key: "action", header: "Acción" },
        { key: "secret_token", header: "Secreto" },
      ],
      query: async () => ({
        data: [
          { id: 1, action: "login", secret_token: "SHOULD_NOT_LEAK" },
          { id: 2, action: "purge_cache", secret_token: "HIDDEN" },
        ],
        total: 2,
      }),
    },
  ]);

  assert.equal(registry.menu.length, 1);
  assert.equal(registry.menu[0].slug, "audit-feed");

  const result = await AdminKit.queryModel(registry.bySlug["audit-feed"], { page: "1", limit: "10" });
  assert.equal(result.total, 2);
  assert.equal(result.data[0].action, "login");
  assert.equal(result.data[0].secret_token, undefined);
});

test("Seo disallows /forgot-password, /desktop and skips (desktop) route groups in discoverRoutes", () => {
  assert.equal(Seo.isDisallowed("/forgot-password"), true);
  assert.equal(Seo.isDisallowed("/auth/login"), true);
  assert.equal(Seo.isDisallowed("/dashboard/profile"), true);
  assert.equal(Seo.isDisallowed("/desktop/pos"), true);

  const tmp = makeTmpDir("seip-seo-desktop-");
  try {
    fs.mkdirSync(path.join(tmp, "app", "(web)", "pricing"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "app", "(desktop)", "pos"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "app", "page.jsx"), "export default function Home() {}");
    fs.writeFileSync(path.join(tmp, "app", "(web)", "pricing", "page.jsx"), "export default function Pricing() {}");
    fs.writeFileSync(path.join(tmp, "app", "(desktop)", "pos", "page.jsx"), "export default function Pos() {}");

    const routes = Seo.discoverRoutes(path.join(tmp, "app"));
    assert.ok(routes.includes("/"));
    assert.ok(routes.includes("/pricing"));
    assert.equal(routes.includes("/pos"), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("packDeployRelease creates deploy/<version>/ with ecosystem, nginx.conf (/var/www/<app>/public), manifest, tarball, and POSIX remote script", () => {
  assert.equal(sanitizeVersion("v0.0.1"), "0.0.1");
  assert.equal(sanitizeVersion("..1.2.3.."), "1.2.3");

  const tmp = makeTmpDir("seip-deploy-");
  try {
    fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ name: "tienda-web", version: "0.0.1" }));
    fs.writeFileSync(path.join(tmp, ".env"), "APP_NAME=tienda-web\nPORT=3005\nAPP_URL=https://tienda.example.com\n");
    fs.mkdirSync(path.join(tmp, ".next", "standalone"), { recursive: true });
    fs.mkdirSync(path.join(tmp, ".next", "static", "chunks"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "public", "uploads"), { recursive: true });
    fs.writeFileSync(path.join(tmp, ".next", "standalone", "server.js"), "console.log('ok');\n");
    fs.writeFileSync(path.join(tmp, ".next", "static", "chunks", "app.js"), "// chunk\n");
    fs.writeFileSync(path.join(tmp, "public", "logo.svg"), "<svg></svg>");
    fs.writeFileSync(path.join(tmp, "public", "uploads", "dev-only.txt"), "ignore-me");

    const res = packDeployRelease({ cwd: tmp, skipBuild: true, silent: true });
    assert.equal(res.version, "0.0.1");
    assert.equal(res.mode, "standalone");
    assert.equal(res.remoteDir, "/var/www/tienda-web");
    assert.ok(fs.existsSync(path.join(tmp, "deploy", "0.0.1", "server.js")));
    assert.ok(fs.existsSync(path.join(tmp, "deploy", "0.0.1", ".next", "static", "chunks", "app.js")));
    assert.ok(fs.existsSync(path.join(tmp, "deploy", "0.0.1", "public", "logo.svg")));
    assert.equal(fs.existsSync(path.join(tmp, "deploy", "0.0.1", "public", "uploads", "dev-only.txt")), false);
    assert.ok(fs.existsSync(path.join(tmp, "deploy", "0.0.1", "ecosystem.config.cjs")));
    assert.ok(fs.existsSync(path.join(tmp, "deploy", "0.0.1", "nginx.conf")));
    assert.ok(fs.existsSync(path.join(tmp, "deploy", "0.0.1", "deploy-manifest.json")));
    assert.ok(res.archivePath && fs.existsSync(res.archivePath));

    const nginxConf = fs.readFileSync(path.join(tmp, "deploy", "0.0.1", "nginx.conf"), "utf8");
    assert.match(nginxConf, /root \/var\/www\/tienda-web\/public;/);
    assert.match(nginxConf, /server 127\.0\.0\.1:3005;/);

    const script = buildRemoteDeployScript({
      appName: res.appName,
      version: res.version,
      remoteDir: res.remoteDir,
      archiveName: res.archiveName,
      mode: res.mode,
      domain: res.domain,
      useNginx: true,
      nginxMode: "ask",
      useCertbot: true,
      certbotDomains: res.certbotDomains,
    });
    assert.equal(script.includes("\r\n"), false, "Remote deploy script must use LF line endings");
    assert.match(script, /\/etc\/nginx\/sites-available\/\$DOMAIN/);
    assert.match(script, /pm2 startOrReload/);
    assert.match(script, /certbot --nginx/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("Desktop mode: Config target helpers, Auth.handleProxy webOnly/desktopOnly guards, and desktop:sync route links without copying code", async () => {
  assert.equal(Config.isWeb(), !Config.isDesktop());
  assert.equal(Config.target(), Config.isDesktop() ? "desktop" : "web");

  // Proxy guards
  const webReqToDesktop = new Request("http://localhost:3000/desktop/pos");
  const blockedOnWeb = await Auth.handleProxy(webReqToDesktop, {
    desktopOnlyRoutes: ["/desktop/*"],
    isDesktop: false,
    secret: "0123456789abcdef0123456789abcdef",
  });
  assert.equal(blockedOnWeb?.status, 404);

  const desktopReqToWeb = new Request("http://localhost:3000/pricing");
  const redirectedOnDesktop = await Auth.handleProxy(desktopReqToWeb, {
    webOnlyRoutes: ["/pricing"],
    desktopFallback: "/dashboard",
    isDesktop: true,
    secret: "0123456789abcdef0123456789abcdef",
  });
  assert.equal(redirectedOnDesktop?.status, 307);
  assert.equal(redirectedOnDesktop?.headers.get("location"), "http://localhost:3000/dashboard");

  // makeDesktop + syncDesktopRoutes
  const tmp = makeTmpDir("seip-desktop-sync-");
  try {
    fs.writeFileSync(path.join(tmp, "package.json"), JSON.stringify({ name: "pos-suite", version: "1.0.0" }));
    fs.mkdirSync(path.join(tmp, "src", "app", "(web)", "pricing"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "src", "app", "dashboard", "profile"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "src", "app", "(web)", "pricing", "page.jsx"), "export default function Pricing() { return null; }\n");
    fs.writeFileSync(path.join(tmp, "src", "app", "dashboard", "page.jsx"), "export default function Dashboard() { return null; }\n");
    fs.writeFileSync(path.join(tmp, "src", "app", "dashboard", "profile", "page.jsx"), "export default function Profile() { return null; }\n");

    makeDesktop({ cwd: tmp, silent: true });
    assert.ok(fs.existsSync(path.join(tmp, "desktop", "main", "preload.cjs")));
    assert.ok(fs.existsSync(path.join(tmp, "desktop", "next.config.mjs")));
    assert.ok(fs.existsSync(path.join(tmp, "desktop", "seip.desktop.json")));

    // Add manual desktop-only page & declarative route links
    fs.mkdirSync(path.join(tmp, "desktop", "app", "pos"), { recursive: true });
    const manualPosPath = path.join(tmp, "desktop", "app", "pos", "page.jsx");
    fs.writeFileSync(manualPosPath, "export default function ManualPos() { return 'POS'; }\n");

    fs.writeFileSync(
      path.join(tmp, "desktop", "seip.desktop.json"),
      JSON.stringify({
        appDir: "src/app",
        desktopAppDir: "app",
        webOnly: ["(web)"],
        links: {
          "/": "/dashboard",
          "/desktop/profile": "/dashboard/profile",
        },
      })
    );

    const syncRes = syncDesktopRoutes({ cwd: tmp, silent: true });
    // Shared routes exist as lightweight re-export shims
    assert.ok(fs.existsSync(path.join(tmp, "desktop", "app", "dashboard", "page.jsx")));
    // Linked routes point directly to src/app/dashboard/*
    const rootLinkShim = fs.readFileSync(path.join(tmp, "desktop", "app", "page.jsx"), "utf8");
    assert.match(rootLinkShim, /src\/app\/dashboard\/page/);
    const profileLinkShim = fs.readFileSync(path.join(tmp, "desktop", "app", "desktop", "profile", "page.jsx"), "utf8");
    assert.match(profileLinkShim, /src\/app\/dashboard\/profile\/page/);
    // Web-only route is NOT synced into desktop/app
    assert.equal(fs.existsSync(path.join(tmp, "desktop", "app", "pricing")), false);
    // Manual desktop-only page untouched
    assert.match(fs.readFileSync(manualPosPath, "utf8"), /ManualPos/);
    assert.ok(syncRes.linked.length >= 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
