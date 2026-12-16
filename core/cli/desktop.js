import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import colors from "../util/colors.js";
import { parseEnv } from "./ecosystem.js";

const TEMPLATE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "templates", "desktop");
const AUTO_SHIM_BANNER = "// @seip-desktop-auto-generated (no editar; gestionado por `npx seip desktop:sync`)";
const ROUTE_FILE_RE = /^(page|layout|loading|error|not-found|template|default|route)\.(js|jsx|ts|tsx)$/;
const LEAF_FILE_RE = /^(page|route)\.(js|jsx|ts|tsx)$/;

/** Variables never shipped to the desktop app (generated per install or set by Electron). */
const BLOCKED_ENV = new Set([
  "JWT_SECRET",
  "PORT",
  "HOST",
  "HOSTNAME",
  "USER_DATA_PATH",
  "DESKTOP_MODE",
  "NEXT_PUBLIC_DESKTOP_MODE",
  "DESKTOP_SESSION_TOKEN",
  "DESKTOP_MIGRATIONS_DIR",
  "DESKTOP_SEEDS_DIR",
  "NODE_ENV",
]);
const DEFAULT_ENV_INCLUDE = ["APP_NAME", "CACHE_PREFIX", "NEXT_PUBLIC_*"];
/** The desktop app always uses its own SQLite database in userData (overridable in .env.desktop). */
const DESKTOP_ENV_DEFAULTS = { DB_TYPE: "sqlite", DB_FILE: "database/app.db" };

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

const toPosix = (p) => p.split(path.sep).join("/");

function normalizeUrlPath(p) {
  const cleaned = String(p || "/").trim().replace(/\\/g, "/");
  if (!cleaned || cleaned === "/") return "/";
  return `/${cleaned.replace(/^\/+|\/+$/g, "")}`;
}

/**
 * Route pattern matching for seip.desktop.json:
 * - "/admin"          → /admin and everything below it
 * - "/"               → only the home page
 * - "/api/webhooks*"  → any route starting with that text (/api/webhooks, /api/webhooks_paypal/...)
 * - "/reportes/*"     → everything below /reportes
 * - "(auth)"          → route groups (matched separately)
 */
export function matchesPattern(routePath, pattern) {
  const route = normalizeUrlPath(routePath);
  const raw = String(pattern || "").trim();
  if (!raw || raw.startsWith("(")) return false;
  if (raw.endsWith("*")) {
    const prefix = raw.slice(0, -1);
    if (prefix.endsWith("/")) {
      const base = normalizeUrlPath(prefix);
      return base === "/" || route === base || route.startsWith(`${base}/`);
    }
    return route.startsWith(normalizeUrlPath(prefix));
  }
  const pat = normalizeUrlPath(raw);
  if (pat === "/") return route === "/";
  return route === pat || route.startsWith(`${pat}/`);
}

const isGroupPattern = (p) => typeof p === "string" && /^\(.+\)$/.test(p.trim());

/**
 * Reads desktop/seip.desktop.json with defaults. Old keys (webOnly, exclude) keep working and are
 * merged into routes.exclude.
 */
export function loadDesktopConfig(cwd = process.cwd()) {
  const root = path.resolve(cwd);
  const raw = readJson(path.join(root, "desktop", "seip.desktop.json")) || {};
  const routes = raw.routes || {};
  const exclude = [...(routes.exclude || []), ...(raw.exclude || []), ...(raw.webOnly || [])].filter((x) => typeof x === "string");
  const include = (routes.include || []).filter((x) => typeof x === "string");
  const autoLogin = raw.autoLogin && typeof raw.autoLogin === "object" ? raw.autoLogin : { enabled: false };
  return {
    appDir: raw.appDir || (fs.existsSync(path.join(root, "src", "app")) ? "src/app" : "app"),
    desktopAppDir: raw.desktopAppDir || "app",
    productName: raw.productName || null,
    userDataName: raw.userDataName || null,
    startRoute: normalizeUrlPath(raw.startRoute || "/"),
    routes: { include, exclude: [...new Set(["(web)", ...exclude])] },
    links: raw.links || {},
    autoLogin: {
      enabled: Boolean(autoLogin.enabled),
      email: autoLogin.email || "usuario@local.desktop",
      name: autoLogin.name || "Usuario",
      role: autoLogin.role || "user",
      scope: autoLogin.scope || "user",
      cookieKey: autoLogin.cookieKey || "auth",
      expiresIn: autoLogin.expiresIn || "30d",
      model: autoLogin.model || null,
      loginRoutes: autoLogin.loginRoutes || ["/auth/login", "/auth/register"],
    },
    env: {
      include: Array.isArray(raw.env?.include) ? raw.env.include : DEFAULT_ENV_INCLUDE,
      file: raw.env?.file || ".env.desktop",
    },
    database: { seed: Boolean(raw.database?.seed), template: raw.database?.template || null },
    menu: { go: Array.isArray(raw.menu?.go) ? raw.menu.go : [] },
    window: raw.window || {},
    themeStorageKey: raw.themeStorageKey || "seip-ui-theme",
    updater: {
      enabled: Boolean(raw.updater?.enabled),
      provider: raw.updater?.provider || null,
      owner: raw.updater?.owner || "",
      repo: raw.updater?.repo || "",
      url: raw.updater?.url || "",
      channel: raw.updater?.channel || "latest",
      autoCheck: raw.updater?.autoCheck !== false,
      autoDownload: raw.updater?.autoDownload !== false,
    },
  };
}

function matchesEnvPattern(key, pattern) {
  const p = String(pattern || "").trim();
  if (!p) return false;
  return p.endsWith("*") ? key.startsWith(p.slice(0, -1)) : key === p;
}

/**
 * Variables for the desktop app: only the keys of the web `.env` allowed in
 * seip.desktop.json → env.include (default: APP_NAME, CACHE_PREFIX, NEXT_PUBLIC_*), plus every key
 * of `desktop/.env.desktop`. JWT_SECRET and runtime variables are never included.
 *
 * @returns {{ env: Record<string,string>, included: string[], excluded: string[], rootEnv: Record<string,string> }}
 */
export function loadDesktopEnv(cwd = process.cwd(), options = {}) {
  const root = path.resolve(cwd);
  const config = options.config || loadDesktopConfig(root);
  const rootEnv = parseEnv(path.join(root, ".env"));
  const desktopFileEnv = parseEnv(path.join(root, "desktop", config.env.file));
  const env = { ...DESKTOP_ENV_DEFAULTS };
  const included = [];
  const excluded = [];
  for (const [key, value] of Object.entries(rootEnv)) {
    if (!BLOCKED_ENV.has(key) && config.env.include.some((p) => matchesEnvPattern(key, p))) {
      env[key] = value;
      included.push(key);
    } else if (!(key in desktopFileEnv) && !(key in DESKTOP_ENV_DEFAULTS)) {
      excluded.push(key);
    }
  }
  for (const [key, value] of Object.entries(desktopFileEnv)) {
    if (BLOCKED_ENV.has(key)) continue;
    env[key] = value;
    if (!included.includes(key)) included.push(key);
  }
  return { env, included, excluded, rootEnv };
}
loadDesktopEnv.readRootEnv = (cwd = process.cwd()) => parseEnv(path.join(path.resolve(cwd), ".env"));

function buildReexportShim(fromFile, sourceFile) {
  const relRaw = toPosix(path.relative(path.dirname(fromFile), sourceFile));
  const relNoExt = relRaw.replace(/\.(jsx?|tsx?)$/, "");
  const spec = relNoExt.startsWith(".") ? relNoExt : `./${relNoExt}`;
  const srcText = fs.readFileSync(sourceFile, "utf8");
  const hasDefault = /export\s+default\b/.test(srcText);
  const isClient = /^\s*["']use client["']/.test(srcText);

  const lines = [];
  if (isClient) lines.push('"use client";');
  lines.push(AUTO_SHIM_BANNER);
  lines.push(`export * from ${JSON.stringify(spec)};`);
  if (hasDefault && !/^route\./.test(path.basename(sourceFile))) {
    lines.push(`export { default } from ${JSON.stringify(spec)};`);
  }
  lines.push("");
  return lines.join("\n");
}

function isAutoGeneratedShim(filePath) {
  try {
    return fs.readFileSync(filePath, "utf8").slice(0, 240).includes(AUTO_SHIM_BANNER);
  } catch {
    return false;
  }
}

function cleanupEmptyDirs(dir, stopAt) {
  if (!fs.existsSync(dir) || path.resolve(dir) === path.resolve(stopAt)) return;
  if (fs.readdirSync(dir).length === 0) {
    fs.rmdirSync(dir);
    cleanupEmptyDirs(path.dirname(dir), stopAt);
  }
}

/**
 * Walks the web App Router and returns the files the desktop app re-exports.
 * Pages/route handlers follow include/exclude; layouts, loading, error... are kept only when a
 * page below them is included (the root layout is always kept).
 */
function collectRoutes(rootAppDir, { include = [], exclude = [] } = {}) {
  if (!fs.existsSync(rootAppDir)) return [];
  const excludeGroups = new Set(exclude.filter(isGroupPattern).map((g) => g.trim().toLowerCase()));
  const includeGroups = new Set(include.filter(isGroupPattern).map((g) => g.trim().toLowerCase()));
  const includePaths = include.filter((p) => !isGroupPattern(p));
  const excludePaths = exclude.filter((p) => !isGroupPattern(p));
  const leaves = [];
  const structural = [];

  const walk = (dir, fsSegments, urlSegments) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith("_") || entry.name === "node_modules") continue;
        if (entry.name.startsWith("(") || entry.name.startsWith("@")) {
          if (excludeGroups.has(entry.name.toLowerCase())) continue;
          walk(fullPath, [...fsSegments, entry.name], urlSegments);
          continue;
        }
        const nextUrl = `/${[...urlSegments, entry.name].join("/")}`;
        if (excludePaths.some((p) => normalizeUrlPath(p) !== "/" && matchesPattern(nextUrl, p))) continue;
        walk(fullPath, [...fsSegments, entry.name], [...urlSegments, entry.name]);
      } else if (entry.isFile() && ROUTE_FILE_RE.test(entry.name)) {
        const urlPath = urlSegments.length === 0 ? "/" : `/${urlSegments.join("/")}`;
        const item = { sourceFile: fullPath, fileName: entry.name, fsSegments, urlPath };
        if (!LEAF_FILE_RE.test(entry.name)) {
          structural.push(item);
          continue;
        }
        if (excludePaths.some((p) => matchesPattern(urlPath, p))) continue;
        if (include.length > 0) {
          const inGroup = fsSegments.some((seg) => includeGroups.has(seg.toLowerCase()));
          if (!inGroup && !includePaths.some((p) => matchesPattern(urlPath, p))) continue;
        }
        leaves.push(item);
      }
    }
  };
  walk(rootAppDir, [], []);

  const keptStructural = structural.filter(
    (s) => s.fsSegments.length === 0 || leaves.some((l) => s.fsSegments.every((seg, i) => l.fsSegments[i] === seg))
  );
  return [...keptStructural, ...leaves];
}

/** Where the User model of the web project lives (for offline auto login). */
function findUserModel(cwd, config) {
  if (config.autoLogin.model) {
    const p = path.resolve(cwd, config.autoLogin.model);
    return fs.existsSync(p) ? p : null;
  }
  for (const base of ["src/models", "models"]) {
    for (const ext of ["js", "ts", "jsx", "tsx"]) {
      const p = path.join(cwd, base, `user.${ext}`);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

/** desktop/main/runtime.json: what the Electron main process needs from seip.desktop.json. */
export function writeDesktopRuntime(cwd = process.cwd(), config = loadDesktopConfig(cwd)) {
  const root = path.resolve(cwd);
  const pkg = readJson(path.join(root, "desktop", "package.json")) || {};
  const runtime = {
    productName: config.productName || pkg.build?.productName || pkg.name || "App",
    userDataName: config.userDataName || null,
    startRoute: config.startRoute,
    autoLogin: { enabled: config.autoLogin.enabled, loginRoutes: config.autoLogin.loginRoutes },
    menu: { go: config.menu.go.filter((i) => i && i.label && i.route) },
    window: config.window,
    themeStorageKey: config.themeStorageKey,
    updater: config.updater,
  };
  const file = path.join(root, "desktop", "main", "runtime.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(runtime, null, 2)}\n`, "utf8");
  return runtime;
}

/**
 * Synchronizes routes from the web App Router into `desktop/app/` with re-export shims (zero code
 * copying), following desktop/seip.desktop.json:
 * - `routes.include` / `routes.exclude`: URL paths, prefixes with `*` and route groups like "(auth)"
 * - `links`: `{ "/desktop/profile": "/dashboard/profile" }`
 * - `startRoute`: "/" redirects there when the home page is not part of the desktop app
 * - `autoLogin.enabled`: adds the /desktop-session route (offline local session)
 * Hand-written files in desktop/app/ are never overwritten.
 */
export function syncDesktopRoutes(options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const log = options.silent ? () => {} : console.log;
  const desktopDir = path.join(cwd, "desktop");
  const config = { ...loadDesktopConfig(cwd), ...(options.config || {}) };

  const rootAppDir = path.resolve(cwd, config.appDir);
  const desktopAppDir = path.resolve(desktopDir, config.desktopAppDir || "app");
  fs.mkdirSync(desktopAppDir, { recursive: true });

  const desired = new Map(); // destAbsPath -> content
  const shimFor = (dest, source) => desired.set(dest, buildReexportShim(dest, source));

  for (const item of collectRoutes(rootAppDir, config.routes)) {
    const segments = item.fsSegments.filter((seg) => !seg.startsWith("("));
    const dest = path.join(desktopAppDir, ...segments, item.fileName);
    if (!desired.has(dest)) shimFor(dest, item.sourceFile);
  }

  // Declarative links (can point to any route of the web app, even excluded ones)
  const byUrlPath = new Map();
  for (const entry of collectRoutes(rootAppDir, {})) {
    if (!byUrlPath.has(entry.urlPath)) byUrlPath.set(entry.urlPath, []);
    byUrlPath.get(entry.urlPath).push(entry);
  }
  const linked = [];
  for (const [targetRouteRaw, sourceRouteRaw] of Object.entries(config.links || {})) {
    const targetUrl = normalizeUrlPath(targetRouteRaw);
    const sourceUrl = normalizeUrlPath(sourceRouteRaw);
    const targetSegs = targetUrl === "/" ? [] : targetUrl.slice(1).split("/");
    for (const m of byUrlPath.get(sourceUrl) || []) {
      if (!LEAF_FILE_RE.test(m.fileName) && targetUrl !== sourceUrl) continue;
      const base = m.fileName.replace(/\.(jsx?|tsx?)$/, "");
      for (const ext of ["js", "jsx", "ts", "tsx"]) desired.delete(path.join(desktopAppDir, ...targetSegs, `${base}.${ext}`));
      shimFor(path.join(desktopAppDir, ...targetSegs, m.fileName), m.sourceFile);
      linked.push({ from: sourceUrl, to: targetUrl, file: m.fileName });
    }
  }

  const hasHomePage =
    [...desired.keys()].some((d) => path.dirname(d) === desktopAppDir && /^(page|route)\./.test(path.basename(d))) ||
    ["page", "route"].some((base) =>
      ["js", "jsx", "ts", "tsx"].some((ext) => {
        const f = path.join(desktopAppDir, `${base}.${ext}`);
        return fs.existsSync(f) && !isAutoGeneratedShim(f);
      })
    );

  // "/" → startRoute when the home page is not part of the desktop app. A route handler (not a
  // page calling redirect()) so nothing renders: clean with cacheComponents' prerender validation.
  if (config.startRoute !== "/" && !hasHomePage) {
    desired.set(
      path.join(desktopAppDir, "route.js"),
      `${AUTO_SHIM_BANNER}\nexport function GET() {\n  return new Response(null, { status: 307, headers: { Location: ${JSON.stringify(config.startRoute)} } });\n}\n`
    );
  }

  // Offline auto login route
  const warnings = [];
  if (config.autoLogin.enabled) {
    const modelFile = findUserModel(cwd, config);
    const dest = path.join(desktopAppDir, "desktop-session", "route.js");
    if (!modelFile) {
      warnings.push("autoLogin está activo pero no se encontró el modelo User (models/user.js): indica autoLogin.model en seip.desktop.json.");
    } else {
      let spec = toPosix(path.relative(path.dirname(dest), modelFile)).replace(/\.(jsx?|tsx?)$/, "");
      if (!spec.startsWith(".")) spec = `./${spec}`;
      const { email, name, role, scope, cookieKey, expiresIn } = config.autoLogin;
      const fields = { email, name, role, scope, cookieKey, expiresIn, startRoute: config.startRoute };
      desired.set(
        dest,
        `${AUTO_SHIM_BANNER}
// Offline auto login (seip.desktop.json → autoLogin). Only the Electron main process knows the
// per-launch token, so other programs cannot open a session here.
import { createDesktopSessionHandler } from "@seip/nextjs/core/desktop-runtime.js";
import * as userModule from ${JSON.stringify(spec)};

export const GET = createDesktopSessionHandler({
  User: userModule.User || userModule.default,
${Object.entries(fields).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`).join("\n")}
});
`
      );
    }
  }

  const created = [];
  const updated = [];
  const preservedManual = [];
  const removed = [];

  for (const [destPath, content] of desired.entries()) {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const rel = toPosix(path.relative(cwd, destPath));
    if (fs.existsSync(destPath)) {
      if (!isAutoGeneratedShim(destPath)) {
        preservedManual.push(rel);
        continue;
      }
      if (fs.readFileSync(destPath, "utf8") !== content) {
        fs.writeFileSync(destPath, content, "utf8");
        updated.push(rel);
      }
    } else {
      fs.writeFileSync(destPath, content, "utf8");
      created.push(rel);
    }
  }

  const cleanStale = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) cleanStale(full);
      else if (entry.isFile() && isAutoGeneratedShim(full) && !desired.has(full)) {
        fs.rmSync(full, { force: true });
        removed.push(toPosix(path.relative(cwd, full)));
        cleanupEmptyDirs(path.dirname(full), desktopAppDir);
      }
    }
  };
  cleanStale(desktopAppDir);

  if (fs.existsSync(path.join(desktopDir, "main"))) writeDesktopRuntime(cwd, config);

  log(colors.bold.green(`\n[OK] Rutas Desktop sincronizadas en ./${toPosix(path.relative(cwd, desktopAppDir))}/`));
  log(colors.gray(`  Shims creados: ${created.length} · actualizados: ${updated.length} · eliminados: ${removed.length} · manuales respetados: ${preservedManual.length}`));
  if (linked.length > 0) log(colors.cyan(`  Enlaces directos: ${linked.map((l) => `${l.from} -> ${l.to}`).join(", ")}`));
  if (config.startRoute !== "/" || config.autoLogin.enabled) {
    log(colors.gray(`  Inicio: ${config.startRoute}${config.autoLogin.enabled ? " · auto login offline activo" : ""}`));
  }
  for (const w of warnings) log(colors.yellow(`  [WARN] ${w}`));

  return { desktopAppDir, created, updated, removed, preservedManual, linked, warnings };
}

function renderTemplate(file, vars = {}) {
  let text = fs.readFileSync(path.join(TEMPLATE_DIR, file), "utf8");
  for (const [k, v] of Object.entries(vars)) text = text.split(`{{${k}}}`).join(v);
  return text;
}

/**
 * Scaffolds the Electron desktop edition in desktop/:
 * - Separate Next.js app that re-exports the web routes (`desktop:sync`, zero code copying)
 * - seip.desktop.json: start route, routes include/exclude, offline auto login, env allowlist,
 *   database seeds, "Ir" menu items, window size
 * - Native menu, context menu, Manual / Acerca de (desktop/docs/*.md) and Preferences
 * - Secure preload (`window.seipDesktop`), packaged server with migrations and no secrets
 * Existing files you can edit are kept unless `force` (then a .bak copy is written).
 */
export function makeDesktop(options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const log = options.silent ? () => {} : console.log;
  const force = Boolean(options.force);
  const env = parseEnv(path.join(cwd, ".env"));
  const pkg = readJson(path.join(cwd, "package.json")) || {};
  const appName = (env.APP_NAME || pkg.name || path.basename(cwd) || "next-app")
    .toLowerCase()
    .replace(/^@/, "")
    .replace(/[^a-z0-9_-]/g, "-");
  const productName =
    appName
      .split(/[-_]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ") || "App";

  const hasSrc = fs.existsSync(path.join(cwd, "src"));
  const isTs = fs.existsSync(path.join(cwd, "tsconfig.json"));
  const appDirRel = fs.existsSync(path.join(cwd, "src", "app")) ? "src/app" : "app";
  const desktopDir = path.join(cwd, "desktop");
  fs.mkdirSync(desktopDir, { recursive: true });

  const written = [];
  const skipped = [];
  const backedUp = [];
  const writeFile = (rel, content, { always = false } = {}) => {
    const dest = path.join(desktopDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (fs.existsSync(dest)) {
      const existing = fs.readFileSync(dest, "utf8");
      if (existing === content) return;
      if (!force && !always) {
        skipped.push(`desktop/${rel}`);
        return;
      }
      if (!always) {
        fs.writeFileSync(`${dest}.bak`, existing, "utf8");
        backedUp.push(`desktop/${rel}.bak`);
      }
    }
    fs.writeFileSync(dest, content, "utf8");
    written.push(`desktop/${rel}`);
  };

  // 1. seip.desktop.json (never overwritten: it is your configuration)
  const configPath = path.join(desktopDir, "seip.desktop.json");
  if (!fs.existsSync(configPath)) {
    const hasDashboard = fs.existsSync(path.join(cwd, appDirRel, "dashboard"));
    const config = {
      productName,
      userDataName: appName,
      appDir: appDirRel,
      desktopAppDir: "app",
      startRoute: hasDashboard ? "/dashboard" : "/",
      routes: { include: [], exclude: ["/admin", "/api/admin"] },
      autoLogin: { enabled: false, email: "usuario@local.desktop", name: "Usuario", role: "user" },
      env: { include: DEFAULT_ENV_INCLUDE },
      database: { seed: false, template: null },
      menu: { go: hasDashboard ? [{ label: "Panel", route: "/dashboard", accelerator: "CmdOrCtrl+1" }] : [] },
      window: { width: 1280, height: 800, minWidth: 900, minHeight: 600 },
      updater: { enabled: false, provider: "github", owner: "", repo: "", autoCheck: true, autoDownload: true },
      links: {},
    };
    fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
    written.push("desktop/seip.desktop.json");
  }

  // 2. Next.js app of desktop/
  writeFile("next.config.mjs", renderTemplate("next.config.mjs", { ROOT_SRC: JSON.stringify(hasSrc ? "src" : ".") }));
  writeFile("instrumentation.js", renderTemplate("instrumentation.js"));
  writeFile(
    isTs ? "tsconfig.json" : "jsconfig.json",
    `${JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": [hasSrc ? "../src/*" : "../*"] } } }, null, 2)}\n`
  );

  // 3. Scripts (managed by @seip/nextjs: always refreshed)
  for (const f of ["dev.js", "next.js", "prepare-server.js", "sync-routes.js"]) {
    writeFile(`scripts/${f}`, renderTemplate(`scripts/${f}`), { always: true });
  }

  // 4. Electron main process: seip-host.js is managed by @seip/nextjs; hooks.js & co. are yours.
  writeFile("main/seip-host.js", renderTemplate("main/seip-host.js"), { always: true });
  for (const f of ["background.js", "hooks.js", "preload.cjs", "markdown.js", "preferences.html", "preferences.js"]) {
    writeFile(`main/${f}`, renderTemplate(`main/${f}`));
  }
  const oldPreload = path.join(desktopDir, "main", "preload.js");
  if (fs.existsSync(oldPreload) && /background\.js/.test(written.join(" "))) {
    fs.renameSync(oldPreload, `${oldPreload}.bak`);
    backedUp.push("desktop/main/preload.js.bak");
  }

  // 5. Docs (Manual / Acerca de): created once, they are yours to edit
  const docVars = {
    PRODUCT_NAME: productName,
    DESCRIPTION: pkg.description || `${productName} — edición de escritorio.`,
    YEAR: String(new Date().getFullYear()),
  };
  for (const f of ["manual.md", "about.md"]) {
    const dest = path.join(desktopDir, "docs", f);
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, renderTemplate(`docs/${f}`, docVars), "utf8");
      written.push(`desktop/docs/${f}`);
    }
  }

  // 6. desktop/package.json (merged: your fields and dependencies are kept)
  const pkgPath = path.join(desktopDir, "package.json");
  const existingPkg = readJson(pkgPath) || {};
  const scripts = {
    "sync:routes": "node scripts/sync-routes.js",
    "build:next": "node scripts/sync-routes.js && node scripts/next.js build",
    "prepare:server": "node scripts/prepare-server.js",
    dev: "node scripts/dev.js",
    start: "node scripts/prepare-server.js && cross-env DESKTOP_SERVER=local electron .",
    build: "node scripts/prepare-server.js && electron-builder",
    "build:dir": "node scripts/prepare-server.js && electron-builder --dir",
    "build:win": "node scripts/prepare-server.js && electron-builder --win nsis --x64",
    "build:portable": "node scripts/prepare-server.js && electron-builder --win portable --x64",
    "build:mac": "node scripts/prepare-server.js && electron-builder --mac zip",
    "build:linux": "node scripts/prepare-server.js && electron-builder --linux AppImage tar.gz",
    "build:all": "node scripts/prepare-server.js && electron-builder --win --mac --linux",
  };
  const extraResources = [
    { from: "server", to: "server", filter: ["**/*", "!**/*-wal", "!**/*-shm", "!**/.env*"] },
    // electron-builder skips node_modules in extraResources unless they are listed on their own.
    { from: "server/node_modules", to: "server/node_modules", filter: ["**/*"] },
    { from: "database", to: "database", filter: ["**/*", "!**/*-wal", "!**/*-shm"] },
  ];
  const build = {
    appId: `com.seip.${appName}`,
    productName,
    directories: { output: "dist" },
    files: ["main/**/*", "docs/**/*", "package.json"],
    extraResources,
    win: { target: [{ target: "nsis", arch: ["x64"] }, { target: "portable", arch: ["x64"] }] },
    mac: { target: ["zip"] },
    linux: { target: ["AppImage", "tar.gz"], category: "Utility" },
    nsis: {
      oneClick: false,
      perMachine: false,
      allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true,
      createStartMenuShortcut: true,
      artifactName: "${productName}-Setup-${version}.${ext}",
    },
    portable: { artifactName: "${productName}-Portable-${version}.${ext}" },
    asar: true,
  };
  const currentCfg = loadDesktopConfig(cwd);
  let publishConfig = existingPkg.build?.publish;
  if (!publishConfig && currentCfg.updater?.enabled) {
    if (currentCfg.updater.provider === "github" && currentCfg.updater.owner && currentCfg.updater.repo) {
      publishConfig = [{ provider: "github", owner: currentCfg.updater.owner, repo: currentCfg.updater.repo }];
    } else if (currentCfg.updater.provider === "generic" && currentCfg.updater.url) {
      publishConfig = [{ provider: "generic", url: currentCfg.updater.url }];
    }
  }
  const mergedBuild = existingPkg.build
    ? {
        ...existingPkg.build,
        files: [...new Set([...(existingPkg.build.files || []), ...build.files])],
        extraResources: force || !existingPkg.build.extraResources ? extraResources : existingPkg.build.extraResources,
        ...(publishConfig ? { publish: publishConfig } : {}),
      }
    : { ...build, ...(publishConfig ? { publish: publishConfig } : {}) };
  const mergedPkg = {
    name: `${appName}-desktop`,
    version: pkg.version || "1.0.0",
    description: `${productName} — edición de escritorio`,
    private: true,
    ...existingPkg,
    main: "main/background.js",
    type: "module",
    scripts: force ? { ...existingPkg.scripts, ...scripts } : { ...scripts, ...existingPkg.scripts },
    build: mergedBuild,
    devDependencies: { electron: "^45.0.0", "electron-builder": "^26.0.0", "cross-env": "^10.0.0", ...existingPkg.devDependencies },
  };
  const pkgText = `${JSON.stringify(mergedPkg, null, 2)}\n`;
  if (!fs.existsSync(pkgPath) || fs.readFileSync(pkgPath, "utf8") !== pkgText) {
    fs.writeFileSync(pkgPath, pkgText, "utf8");
    written.push("desktop/package.json");
  }

  // 7. .gitignore of desktop/ and an example .env.desktop
  const gi = path.join(desktopDir, ".gitignore");
  if (!fs.existsSync(gi)) {
    fs.writeFileSync(gi, "node_modules/\n.next/\n.build-data/\nserver/\ndist/\ndatabase/\nmain/runtime.json\nnext-env.d.ts\n.env.desktop\n", "utf8");
    written.push("desktop/.gitignore");
  }
  const envExample = path.join(desktopDir, ".env.desktop.example");
  if (!fs.existsSync(envExample)) {
    fs.writeFileSync(
      envExample,
      `# Variables SOLO para la app de escritorio (cópialo a .env.desktop).
# Todo lo que pongas aquí se empaqueta en la app: NO pongas secretos de servidor
# (tokens de pago, claves privadas de API, credenciales SMTP...). Cualquiera puede extraerlos.
# Del .env de la web solo se copian las claves de seip.desktop.json → env.include.
# DB_TYPE=sqlite
# DB_FILE=database/app.db
# NEXT_PUBLIC_API_URL=https://api.tu-dominio.com
`,
      "utf8"
    );
    written.push("desktop/.env.desktop.example");
  }

  const syncResult = syncDesktopRoutes({ cwd, silent: true });

  log(colors.bold.green("\n[OK] Desktop (Electron) listo en ./desktop/"));
  if (written.length) log(colors.gray(`  Escritos: ${written.join(", ")}`));
  if (skipped.length) log(colors.yellow(`  Sin cambios (ya existían; usa --force para reemplazarlos con respaldo .bak): ${skipped.join(", ")}`));
  if (backedUp.length) log(colors.yellow(`  Respaldos: ${backedUp.join(", ")}`));
  log(colors.gray(`  Rutas sincronizadas en desktop/app/: ${syncResult.created.length} nuevas`));
  for (const w of syncResult.warnings) log(colors.yellow(`  [WARN] ${w}`));
  log("");
  log(colors.bold("Configura desktop/seip.desktop.json:"));
  log(colors.white("  startRoute       ruta inicial (p. ej. /dashboard)"));
  log(colors.white('  routes.exclude   rutas fuera de la app: "/", "/admin", "(auth)", "/api/pagos*"'));
  log(colors.white("  autoLogin        sesión local offline sin pantalla de login"));
  log(colors.white("  env.include      variables del .env que sí van a la app (nunca secretos)"));
  log("");
  log(colors.green("  cd desktop && npm install && npm run dev                 # desarrollo (abre Electron)"));
  log(colors.green("  cd desktop && npm run build:next && npm run build:win   # instalador\n"));

  return { desktopDir, syncResult, written, skipped, backedUp };
}
