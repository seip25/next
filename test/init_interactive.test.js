import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";

import { runInit } from "../core/cli/init.js";
import { createPrompter } from "../core/cli/prompt.js";

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** Prompter fed with canned answers (one per line), like piping into the CLI. */
function scriptedPrompter(answers) {
  const input = new PassThrough();
  const output = new PassThrough();
  output.resume();
  input.write(`${answers.join("\n")}\n`);
  return createPrompter({ interactive: true, input, output });
}

// Same shape as a folder where only `npm i @seip/nextjs` was run (no Next.js yet).
function bareFolder(prefix) {
  const dir = makeTmpDir(prefix);
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ dependencies: { "@seip/nextjs": "^0.0.9" } }, null, 2));
  return dir;
}

test("init on a bare folder adds Next.js scripts, layout, page, jsconfig and installs next/react", async () => {
  const dir = bareFolder("seip-init-bare-");
  const installs = [];
  try {
    const res = await runInit({
      cwd: dir,
      silent: true,
      install: true,
      installRunner: (_cwd, pkgs) => {
        installs.push(...pkgs);
        return true;
      },
    });

    const pkg = readJson(path.join(dir, "package.json"));
    assert.deepEqual(pkg.scripts, { dev: "next dev", build: "next build", start: "next start" });
    assert.equal(pkg.name, res.appName);
    assert.equal(pkg.private, true);
    assert.equal(Object.keys(pkg)[0], "name");
    assert.equal(pkg.dependencies["@seip/nextjs"], "^0.0.9");

    assert.ok(fs.existsSync(path.join(dir, "jsconfig.json")));
    const layout = fs.readFileSync(path.join(dir, "app", "layout.js"), "utf8");
    assert.match(layout, /import "\.\/globals\.css"/);
    assert.match(layout, /<UIProvider>\{children\}<\/UIProvider>/);
    assert.match(layout, /THEME_INIT_SCRIPT/);
    assert.ok(fs.existsSync(path.join(dir, "app", "page.js")));
    assert.match(fs.readFileSync(path.join(dir, ".gitignore"), "utf8"), /node_modules\//);

    for (const name of ["next", "react", "react-dom", "bootstrap", "@seip/bootstrap-material@^1.0.1"]) {
      assert.ok(installs.includes(name), `instala ${name}`);
    }
    assert.deepEqual(res.missingPackages, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("init never overwrites existing scripts or layout of a Next.js project", async () => {
  const dir = makeTmpDir("seip-init-next-");
  try {
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "mi-app", scripts: { dev: "next dev --turbopack", lint: "eslint" }, dependencies: { next: "16.5.2" } }, null, 2)
    );
    fs.mkdirSync(path.join(dir, "app"));
    const layoutSrc = `export default function RootLayout({ children }) {\n  return (\n    <html lang="en">\n      <body>{children}</body>\n    </html>\n  );\n}\n`;
    fs.writeFileSync(path.join(dir, "app", "layout.js"), layoutSrc);

    const res = await runInit({ cwd: dir, silent: true });
    const pkg = readJson(path.join(dir, "package.json"));
    assert.equal(pkg.scripts.dev, "next dev --turbopack");
    assert.equal(pkg.scripts.lint, "eslint");
    assert.equal(pkg.scripts.build, "next build");
    assert.equal(pkg.scripts.start, "next start");
    assert.equal(res.newProject, false);
    assert.equal(res.jsconfigCreated, false);
    assert.equal(fs.existsSync(path.join(dir, "app", "page.js")), false, "no crea página en un proyecto existente");
    assert.equal(res.layout.status, "patched");
    // Without install:true the library only reports what is missing.
    assert.deepEqual(res.missingPackages.sort(), ["@fontsource/roboto", "@seip/bootstrap-material@^1.0.1", "bootstrap", "material-icons"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("interactive init asks for name, src/, features and installation", async () => {
  const dir = bareFolder("seip-init-ask-");
  try {
    const prompter = scriptedPrompter([
      "Lepo Lepo", // nombre
      "3005", // puerto
      "s", // src/
      "", // UI kit (sí)
      "n", // auth
      "n", // admin
      "s", // SEO
      "n", // Electron
      "s", // guías IA
      "n", // instalar
      "", // continuar
    ]);
    const res = await runInit({ cwd: dir, silent: true, prompter });
    prompter.close();

    assert.equal(res.appName, "lepo-lepo");
    assert.equal(readJson(path.join(dir, "package.json")).name, "lepo-lepo");
    assert.match(fs.readFileSync(path.join(dir, ".env"), "utf8"), /^PORT=3005$/m);
    assert.ok(fs.existsSync(path.join(dir, "src", "app", "layout.js")));
    assert.ok(fs.existsSync(path.join(dir, "src", "models")));
    assert.deepEqual(readJson(path.join(dir, "jsconfig.json")).compilerOptions.paths["@/*"], ["./src/*"]);
    assert.ok(fs.existsSync(path.join(dir, "AGENTS.md")));
    assert.ok(fs.existsSync(path.join(dir, ".agents", "skills", "seip-nextjs", "SKILL.md")));
    assert.equal(res.seoCreated, true);
    assert.equal(res.auth, null);
    assert.equal(res.admin, null);
    assert.ok(res.missingPackages.includes("next"), "no instaló: lo informa");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("interactive init cancelled at the summary changes nothing", async () => {
  const dir = bareFolder("seip-init-cancel-");
  try {
    const before = fs.readdirSync(dir);
    const prompter = scriptedPrompter(["app", "", "n", "", "n", "n", "n", "n", "n", "n", "n"]);
    const res = await runInit({ cwd: dir, silent: true, prompter });
    prompter.close();
    assert.equal(res.aborted, true);
    assert.deepEqual(fs.readdirSync(dir), before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("prompter: defaults when not interactive, retries invalid yes/no", async () => {
  const quiet = createPrompter({ interactive: false });
  assert.equal(await quiet.ask("x", "def"), "def");
  assert.equal(await quiet.confirm("x", false), false);
  assert.equal(await quiet.secret("x"), "");

  const p = scriptedPrompter(["quizas", "si", "", "  hola  "]);
  assert.equal(await p.confirm("¿Seguro?", false), true);
  assert.equal(await p.ask("Nombre", "def"), "def");
  assert.equal(await p.ask("Nombre", "def"), "hola");
  p.close();
});

test("dashboard uses a sidebar shell, profile inputs are material and admin dates are hydration-safe", () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
  const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

  const layout = read("templates/auth/dashboard-layout.jsx");
  assert.match(layout, /import DashboardShell from "\.\/dashboard-shell"/);
  const shell = read("templates/auth/dashboard-shell.jsx");
  assert.match(shell, /export const DASHBOARD_NAV = \[/);
  assert.match(shell, /seip-admin-sidebar/, "sidebar persistente en escritorio");
  assert.match(shell, /d-lg-none/, "botón de drawer solo en móvil");
  assert.match(shell, /inDrawer/, "sin cabecera duplicada en drawer");
  assert.match(shell, /mdl-appbar/);
  assert.match(shell, /<Drawer/);
  assert.match(read("core/cli/auth.js"), /\["dashboard-shell\.jsx", path\.join\(appDir, "dashboard", "dashboard-shell\.jsx"\)\]/);

  const profile = read("templates/auth/profile-client.jsx");
  const inputs = profile.match(/<Input\b[\s\S]*?\/>/g) || [];
  assert.ok(inputs.length >= 6);
  for (const input of inputs) assert.match(input, /\bmaterial\b/, input);
  assert.match(profile, /variant="flat" loading=\{disablePending\}/);
  assert.doesNotMatch(profile, /variant="(primary|accent|secondary|danger|outline)"/);
  assert.equal((profile.match(/variant="tonal-accent"/g) || []).length, 1, "una sola acción tonal-accent");
  assert.match(read("templates/auth/login-page.jsx"), /variant: "tonal", size: "sm"/);
  const button = read("ui/button.jsx");
  for (const v of ["tonal", "tonal-secondary", "tonal-accent", "outline-primary", "outline-secondary", "outline-accent", "flat-secondary", "info"]) {
    assert.match(button, new RegExp(`"${v}": "|\\b${v}: "`), v);
  }

  for (const f of ["metrics-dashboard.jsx", "logs-viewer.jsx", "model-table.jsx"]) {
    const src = read(`templates/admin/${f}`);
    assert.match(src, /function LocalDate/, f);
    assert.doesNotMatch(src.replace(/function LocalDate[\s\S]*?\n}\n/, ""), /toLocale(Time|Date)?String\(/, f);
  }
});

test("init uses the chosen port in npm scripts and desktop/ gets a dev launcher that builds with Turbopack", async () => {
  const dir = bareFolder("seip-init-desk-");
  const installedDirs = [];
  try {
    const res = await runInit({
      cwd: dir,
      silent: true,
      port: "3004",
      desktop: true,
      install: true,
      installRunner: () => true,
      installDirRunner: (d) => {
        installedDirs.push(path.basename(d));
        return true;
      },
    });
    const pkg = readJson(path.join(dir, "package.json"));
    assert.equal(pkg.scripts.dev, "next dev -p 3004");
    assert.equal(pkg.scripts.start, "next start -p 3004");
    assert.match(fs.readFileSync(path.join(dir, "app", "layout.js"), "utf8"), /data-scroll-behavior="smooth"/);
    assert.equal(res.desktopCreated, true);
    assert.deepEqual(installedDirs, ["desktop"]);

    const desk = path.join(dir, "desktop");
    const dpkg = readJson(path.join(desk, "package.json"));
    assert.equal(dpkg.scripts.dev, "node scripts/dev.js");
    assert.match(dpkg.scripts["build:next"], /node scripts\/next\.js build/);
    assert.ok(dpkg.build.extraResources.some((r) => r.from === "server/node_modules"), "node_modules del servidor empaquetado");
    const cfg = fs.readFileSync(path.join(desk, "next.config.mjs"), "utf8");
    assert.match(cfg, /turbopack: \{\n\s+root: rootDir/);
    assert.match(cfg, /outputFileTracingRoot: rootDir/);
    for (const f of ["scripts/dev.js", "scripts/next.js", "scripts/prepare-server.js", "main/background.js", "main/seip-host.js", "main/hooks.js"]) {
      assert.ok(fs.existsSync(path.join(desk, f)), f);
    }
    assert.match(fs.readFileSync(path.join(desk, "main", "background.js"), "utf8"), /startSeipDesktop/);
    assert.match(fs.readFileSync(path.join(desk, "main", "seip-host.js"), "utf8"), /seip-server\.json/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
