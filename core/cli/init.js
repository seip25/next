import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import colors from "../util/colors.js";
import { makeUi } from "./ui.js";
import { makeAuth } from "./auth.js";
import { setupAdmin } from "./admin.js";
import { makeSeo } from "./seo.js";
import { makeDesktop } from "./desktop.js";

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function sanitizeSlug(raw) {
  return String(raw || "seip-app")
    .trim()
    .toLowerCase()
    .replace(/^@/, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "seip-app";
}

function ensureGitignore(cwd, entries) {
  const gitignorePath = path.join(cwd, ".gitignore");
  let content = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, "utf8") : "";
  const existingLines = new Set(content.split(/\r?\n/).map((l) => l.trim()));
  const toAdd = entries.filter((e) => !existingLines.has(e));
  if (toAdd.length === 0) return false;
  const block = `${content && !content.endsWith("\n") ? "\n" : ""}\n# @seip/nextjs\n${toAdd.join("\n")}\n`;
  fs.writeFileSync(gitignorePath, content + block, "utf8");
  return true;
}

function ensureEnvFile(cwd, appName, port, force = false) {
  const envPath = path.join(cwd, ".env");
  const envExamplePath = path.join(cwd, ".env.example");
  const secret = randomBytes(48).toString("hex");

  const exampleContent = `# @seip/nextjs environment configuration
APP_NAME=${appName}
APP_URL=http://localhost:${port}
PORT=${port}
HOST=127.0.0.1

# Security (minimum 32 random chars in production)
JWT_SECRET=replace-with-at-least-32-random-characters

# Database (sqlite | postgres | mysql)
DB_TYPE=sqlite
DB_FILE=database/app.db

# Cache (prefixed automatically with CACHE_PREFIX / APP_NAME)
CACHE_PREFIX=${appName}
# REDIS_URL=redis://127.0.0.1:6379/0
`;

  if (!fs.existsSync(envExamplePath) || force) {
    fs.writeFileSync(envExamplePath, exampleContent, "utf8");
  }

  if (!fs.existsSync(envPath)) {
    const realContent = exampleContent.replace(
      "JWT_SECRET=replace-with-at-least-32-random-characters",
      `JWT_SECRET=${secret}`
    );
    fs.writeFileSync(envPath, realContent, "utf8");
    return { created: true, updatedSecret: true, path: ".env" };
  }

  let raw = fs.readFileSync(envPath, "utf8");
  let updatedSecret = false;
  if (!/^\s*JWT_SECRET\s*=\s*\S+/m.test(raw)) {
    raw += `${raw.endsWith("\n") ? "" : "\n"}JWT_SECRET=${secret}\n`;
    updatedSecret = true;
  }
  if (!/^\s*CACHE_PREFIX\s*=/m.test(raw)) {
    raw += `CACHE_PREFIX=${appName}\n`;
  }
  if (updatedSecret) {
    fs.writeFileSync(envPath, raw, "utf8");
  }
  return { created: false, updatedSecret, path: ".env" };
}

function ensureNextConfig(cwd) {
  const candidates = ["next.config.mjs", "next.config.ts", "next.config.js"];
  const existing = candidates.map((c) => path.join(cwd, c)).find((p) => fs.existsSync(p));

  if (!existing) {
    const target = path.join(cwd, "next.config.mjs");
    fs.writeFileSync(
      target,
      `/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
};

export default nextConfig;
`,
      "utf8"
    );
    return { status: "created", file: "next.config.mjs" };
  }

  const content = fs.readFileSync(existing, "utf8");
  if (/output\s*:\s*["']standalone["']/.test(content)) {
    return { status: "already-standalone", file: path.basename(existing) };
  }

  // Safely inject `output: "standalone"` into an empty or standard nextConfig object literal
  const patched = content.replace(
    /(const\s+nextConfig(?:\s*:\s*NextConfig)?\s*=\s*\{)/,
    '$1\n  output: "standalone",'
  );
  if (patched !== content) {
    fs.writeFileSync(existing, patched, "utf8");
    return { status: "patched", file: path.basename(existing) };
  }
  return { status: "manual", file: path.basename(existing) };
}

function ensureLayoutHints(cwd, hasSrc) {
  const appDir = path.join(cwd, hasSrc ? "src/app" : "app");
  const globalsPath = path.join(appDir, "globals.css");
  fs.mkdirSync(appDir, { recursive: true });
  if (!fs.existsSync(globalsPath)) {
    fs.writeFileSync(
      globalsPath,
      `@import "bootstrap/dist/css/bootstrap.min.css";\n@import "@seip/bootstrap-material/css/min";\n@import "../ui/theme.css";\n`,
      "utf8"
    );
    return { createdGlobals: true, path: path.relative(cwd, globalsPath).split(path.sep).join("/") };
  }
  return { createdGlobals: false, path: path.relative(cwd, globalsPath).split(path.sep).join("/") };
}

/**
 * Wires the UI kit into the root layout (UIProvider + anti-FOUC THEME_INIT_SCRIPT) when the layout
 * still has the standard create-next-app shape. Returns "patched" | "already" | "missing" | "manual".
 */
function ensureRootLayout(cwd, hasSrc, uiDir) {
  const appDir = path.join(cwd, hasSrc ? "src/app" : "app");
  const layoutPath = ["layout.tsx", "layout.jsx", "layout.js"].map((f) => path.join(appDir, f)).find((p) => fs.existsSync(p));
  if (!layoutPath) return { status: "missing" };
  const content = fs.readFileSync(layoutPath, "utf8");
  const file = path.relative(cwd, layoutPath).split(path.sep).join("/");
  if (content.includes("UIProvider")) return { status: "already", file };

  const bodyRe = /(<body[^>]*>)\s*\{children\}\s*(<\/body>)/;
  if (!bodyRe.test(content) || !/<html\b/.test(content)) return { status: "manual", file };

  let rel = path.relative(path.dirname(layoutPath), uiDir).split(path.sep).join("/");
  if (!rel.startsWith(".")) rel = `./${rel}`;
  const imports = `import { UIProvider } from "${rel}/provider";\nimport { THEME_INIT_SCRIPT } from "${rel}/theme-toggle";\n`;

  let patched = content.replace(bodyRe, "$1\n        <UIProvider>{children}</UIProvider>\n      $2");
  if (!/<head[\s>]/.test(patched)) {
    patched = patched.replace(
      /(\s*)<body/,
      "$1<head>$1  <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />$1</head>$1<body"
    );
  } else if (!patched.includes("THEME_INIT_SCRIPT }}")) {
    patched = patched.replace(/<head([^>]*)>/, '<head$1>\n        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />');
  }
  if (!/suppressHydrationWarning/.test(patched)) {
    patched = patched.replace(/<html\b/, "<html suppressHydrationWarning");
  }
  const importRe = /^import\s+(?:[\s\S]*?\bfrom\s+)?["'][^"']+["']\s*;?[ \t]*(?:\r?\n|$)/gm;
  const importMatches = [...patched.matchAll(importRe)];
  if (importMatches.length > 0) {
    const last = importMatches[importMatches.length - 1];
    const at = last.index + last[0].length;
    const prefix = last[0].endsWith("\n") ? "" : "\n";
    patched = patched.slice(0, at) + prefix + imports + patched.slice(at);
  } else {
    patched = imports + patched;
  }
  fs.writeFileSync(layoutPath, patched, "utf8");
  return { status: "patched", file };
}

/** Installs missing UI peer packages with the project's package manager. */
function installPackages(cwd, packages, log) {
  if (packages.length === 0) return true;
  const manager = fs.existsSync(path.join(cwd, "pnpm-lock.yaml"))
    ? "pnpm"
    : fs.existsSync(path.join(cwd, "yarn.lock"))
      ? "yarn"
      : "npm";
  const args = manager === "npm" ? ["install", ...packages] : ["add", ...packages];
  log(colors.cyan(`  [..] Instalando ${packages.join(" ")} con ${manager}...`));
  // Package managers are .cmd shims on Windows: they must be spawned through a shell.
  const res = spawnSync(manager, args, { cwd, stdio: "inherit", shell: process.platform === "win32" });
  return res.status === 0;
}

function ensureAgentGuides(cwd, appName, hasSrc, force = false) {
  const created = [];
  const basePrefix = hasSrc ? "src/" : "";

  const agentsMd = `# AGENTS.md — ${appName}

Proyecto Next.js 16 construido con \`@seip/nextjs\` y **Bootstrap 5.3 + \`@seip/bootstrap-material\`** (sin Tailwind CSS).

## Convenciones del proyecto
- **UI**: Usar componentes de \`@/${basePrefix ? "ui" : "ui"}\` y clases de Bootstrap 5.3 + \`@seip/bootstrap-material\`. No instalar ni usar Tailwind CSS.
- **Modelos y BD**: Definir modelos en \`${basePrefix}models/\` extendiendo \`Model\` de \`@seip/nextjs/model\`. Generar cambios con \`npx seip make:migration\` y aplicar con \`npx seip migrate\`.
- **Auth y SEO**: Rutas de autenticación en \`/auth/*\`, área privada en \`/dashboard/*\` y administración en \`/admin/*\` (protegidas en \`${basePrefix}proxy.js\` con \`Auth.handleProxy\` y excluidas en \`robots.txt\` / \`sitemap.xml\`).
- **Caché**: Usar \`Cache\` de \`@seip/nextjs/cache\` (siempre prefijado con \`${appName}\` vía \`CACHE_PREFIX\`).
- **Deploy VPS**: Empaquetar y subir con \`npx seip deploy\` (\`deploy/<version>/\` → \`/var/www/${appName}\`).
- **Desktop**: Si el proyecto usa Electron, configurar \`desktop/seip.desktop.json\` y sincronizar con \`npx seip desktop:sync\`.

## Skill de referencia
- \`.agents/skills/seip-nextjs/SKILL.md\`: Guía práctica de UI Material, Models, Auth/2FA, Cache, Admin y Deploy.
`;

  const claudeMd = `# CLAUDE.md

Lee y sigue las convenciones definidas en [AGENTS.md](./AGENTS.md) y la skill en [.agents/skills/seip-nextjs/SKILL.md](./.agents/skills/seip-nextjs/SKILL.md).
`;

  const skillMd = `---
name: seip-nextjs
description: >-
  Usage guide for building pages, models, Server Actions, Auth/2FA, Admin views, Cache,
  VPS deploy, and Electron Desktop routes in this @seip/nextjs + Bootstrap Material project.
---

# Guía de desarrollo con @seip/nextjs

## UI (Bootstrap 5.3 + @seip/bootstrap-material)
- Importa componentes desde \`@/ui\` (\`Button\`, \`Input\`, \`Select\`, \`Card\`, \`CardHeader\`, \`CardBody\`, \`CardFooter\`, \`DataTable\`, \`Modal\`, \`Drawer\`, \`Alert\`, \`Badge\`, \`ThemeToggle\`).
- Usa \`<Input material />\` para campos flotantes subrayados MDL, \`variant="link"\` / \`"link-accent"\` para botones de acción en \`CardFooter\`, y \`.mdl-appbar.seip-appbar-accent\` en barras de navegación.
- No agregues clases de Tailwind CSS ni \`postcss.config.mjs\`.

## Modelos, Server Actions y Caché
- Crea modelos con \`npx seip make:model <Name>\` y CRUDs con \`npx seip make:crud <Model> --auth\`.
- Protege mutaciones con \`safeAction({ auth: true, schema: { ... } }, handler)\` y endpoints con \`apiHandler({ auth: true, roles: [...] }, handler)\`.
- Usa \`Cache.remember(key, ttl, fn, { tags })\` y \`Cache.revalidate(tags, "max")\` (prefijo automático \`${appName}:\`).

## Comandos frecuentes
- \`npx seip doctor\` — Diagnóstico de Node, \`JWT_SECRET\`, BD, Caché, Bootstrap Material y proxy.
- \`npx seip make:auth\` — Scaffold \`/auth/*\` + \`/dashboard/*\` con 2FA TOTP.
- \`npx seip admin --user "admin@..." --password "..."\` — Panel \`/admin\` con 2FA QR en terminal.
- \`npx seip deploy\` — Empaquetado \`deploy/<version>/\` + deploy SSH/SCP a VPS.
- \`npx seip desktop:sync\` — Sincroniza rutas compartidas y \`links\` hacia \`desktop/app/\`.
`;

  const targets = [
    [path.join(cwd, "AGENTS.md"), agentsMd],
    [path.join(cwd, "CLAUDE.md"), claudeMd],
    [path.join(cwd, ".agents", "skills", "seip-nextjs", "SKILL.md"), skillMd],
  ];

  for (const [dest, content] of targets) {
    if (fs.existsSync(dest) && !force) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, "utf8");
    created.push(path.relative(cwd, dest).split(path.sep).join("/"));
  }
  return created;
}

/**
 * Bootstraps a Next.js project for @seip/nextjs:
 * - Generates .env (with cryptographic JWT_SECRET) + .env.example + .gitignore rules
 * - Configures next.config with `output: "standalone"`
 * - Creates base structure (models/, services/, database/, logs/)
 * - Installs Bootstrap 5.3 + @seip/bootstrap-material UI kit (unless --no-ui)
 * - Optionally scaffolds Auth (--auth), Admin (--admin), SEO (--seo), and Desktop (--desktop)
 *
 * @param {Object} [options={}]
 */
export async function runInit(options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const log = options.silent ? () => {} : console.log;
  const force = Boolean(options.force);

  const pkg = readJson(path.join(cwd, "package.json")) || {};
  const appName = sanitizeSlug(options.name || pkg.name || path.basename(cwd));
  const port = String(options.port || "3000");
  const hasSrc = fs.existsSync(path.join(cwd, "src"));
  const baseRoot = hasSrc ? path.join(cwd, "src") : cwd;

  log(colors.bold.cyan("\n============================================================="));
  log(colors.bold.cyan(` @seip/nextjs init — ${appName}`));
  log(colors.bold.cyan("=============================================================\n"));

  // 1. Folders
  const dirsToCreate = [
    path.join(baseRoot, "models"),
    path.join(baseRoot, "services"),
    path.join(cwd, "database"),
    path.join(cwd, "logs"),
  ];
  for (const d of dirsToCreate) fs.mkdirSync(d, { recursive: true });

  // 2. .env, .env.example, .gitignore
  const envResult = ensureEnvFile(cwd, appName, port, force);
  const gitignoreUpdated = ensureGitignore(cwd, [
    ".env",
    ".env.local",
    ".env.production.local",
    "database/*.db",
    "database/*.db-wal",
    "database/*.db-shm",
    "logs/",
    "database/backups/",
    "deploy/",
    ".seip-deploy.json",
  ]);

  // 3. next.config & globals.css
  const nextCfg = ensureNextConfig(cwd);
  const globals = ensureLayoutHints(cwd, hasSrc);

  // 4. UI kit (Bootstrap 5.3 + @seip/bootstrap-material)
  let uiResult = null;
  let layoutResult = null;
  if (options.ui !== false) {
    uiResult = makeUi([], { cwd, force, silent: true });
    layoutResult = ensureRootLayout(cwd, hasSrc, uiResult.dir);
  }

  // 5. Optional scaffolds
  let authResult = null;
  if (options.auth) {
    authResult = await makeAuth({ cwd, force, silent: true, db: options.db });
  }

  let adminResult = null;
  if (options.admin) {
    adminResult = await setupAdmin({
      cwd,
      force,
      silent: true,
      user: options.adminUser,
      password: options.adminPassword,
      twoFactor: options.twoFactor !== false,
      db: options.db,
    });
  }

  let seoCreated = false;
  if (options.seo) {
    const prevCwd = process.cwd();
    try {
      process.chdir(cwd);
      makeSeo();
      seoCreated = true;
    } finally {
      process.chdir(prevCwd);
    }
  }

  let desktopCreated = false;
  if (options.desktop) {
    makeDesktop({ cwd, silent: true });
    desktopCreated = true;
  }

  let agentFiles = [];
  if (options.agents) {
    agentFiles = ensureAgentGuides(cwd, appName, hasSrc, force);
  }

  // 6. Summary
  log(colors.green(`  [OK] Entorno: ${envResult.created ? ".env creado con JWT_SECRET seguro" : envResult.updatedSecret ? ".env actualizado con JWT_SECRET" : ".env existente verificado"} (+ .env.example)`));
  log(colors.green(`  [OK] Next config: ${nextCfg.file} (${nextCfg.status})`));
  const relPosix = (p) => path.relative(cwd, p).split(path.sep).join("/");
  log(colors.green(`  [OK] Carpetas base: ${relPosix(path.join(baseRoot, "models"))}, ${relPosix(path.join(baseRoot, "services"))}, database/, logs/`));
  if (gitignoreUpdated) log(colors.green("  [OK] .gitignore actualizado (.env, database/*.db, database/backups/, logs/, deploy/)"));
  if (uiResult) log(colors.green(`  [OK] UI Kit Bootstrap Material copiado en ${relPosix(uiResult.dir)} (${uiResult.copied.length} archivos)`));
  if (uiResult?.globalCssStatus === "reset") {
    log(colors.green(`  [OK] ${uiResult.globalCss}: CSS de ejemplo de create-next-app reemplazado por Bootstrap Material (respaldo .bak)`));
  }
  if (authResult) log(colors.green(`  [OK] Auth instalado (/auth/* + /dashboard/* + proxy.${authResult.proxyExt || "js"})`));
  if (adminResult) log(colors.green("  [OK] Panel Admin instalado (/admin + métricas + caché + logs)"));
  if (seoCreated) log(colors.green("  [OK] SEO (sitemap.xml + robots.txt) generado"));
  if (desktopCreated) log(colors.green("  [OK] Desktop (Electron + route sync) generado en desktop/"));
  if (agentFiles.length > 0) log(colors.green(`  [OK] Guías IA creadas: ${agentFiles.join(", ")}`));

  if (layoutResult?.status === "patched") log(colors.green(`  [OK] Layout: ${layoutResult.file} con <UIProvider> + THEME_INIT_SCRIPT`));

  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  let missingPkgs = [];
  if (options.ui !== false) {
    // globals.css imports these packages: without them `next build` fails with "Module not found".
    if (!deps.bootstrap) missingPkgs.push("bootstrap");
    if (!deps["@seip/bootstrap-material"]) missingPkgs.push("@seip/bootstrap-material");
    if (missingPkgs.length > 0 && options.install === true) {
      if (installPackages(cwd, missingPkgs, log)) {
        log(colors.green(`  [OK] Dependencias UI instaladas: ${missingPkgs.join(", ")}`));
        missingPkgs = [];
      } else {
        log(colors.red("  [ERROR] No se pudieron instalar las dependencias UI automáticamente."));
      }
    }
  }

  log(colors.bold("\nSiguientes pasos:"));
  let nextStep = 1;
  if (missingPkgs.length > 0) {
    log(colors.yellow(`  ${nextStep++}. Instala Bootstrap Material (requerido para compilar globals.css):`));
    log(colors.white(`     npm install ${missingPkgs.join(" ")}`));
  }
  if (layoutResult && layoutResult.status !== "patched" && layoutResult.status !== "already") {
    log(colors.white(`  ${nextStep++}. En app/layout.js importa globals.css y envuelve con <UIProvider> + THEME_INIT_SCRIPT.`));
  }
  log(colors.white(`  ${nextStep}. Comandos útiles:`));
  log(colors.gray("     npx seip make:auth          # /auth/* + /dashboard/* + 2FA"));
  log(colors.gray("     npx seip admin --user ...   # Panel /admin con 2FA QR en terminal"));
  log(colors.gray("     npx seip make:model Product # Modelo ORM + migración automática"));
  log(colors.gray("     npx seip deploy             # Build versionado + deploy SSH/SCP a VPS"));
  log(colors.gray("     npx seip doctor             # Verificar salud del proyecto\n"));

  return {
    appName,
    env: envResult,
    nextConfig: nextCfg,
    globals,
    layout: layoutResult,
    gitignoreUpdated,
    ui: uiResult,
    auth: authResult,
    admin: adminResult,
    seoCreated,
    desktopCreated,
    agentFiles,
    missingPackages: missingPkgs,
  };
}

export default runInit;
