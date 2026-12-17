import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import colors from "../util/colors.js";
import { makeUi, UI_THEME_NAMES } from "./ui.js";
import { makeAuth } from "./auth.js";
import { setupAdmin } from "./admin.js";
import { makeSeo } from "./seo.js";
import { makeDesktop } from "./desktop.js";
import { createPrompter } from "./prompt.js";
import { parseEnv } from "./ecosystem.js";
import Otp from "../otp.js";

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

function ensureLayoutHints(cwd, hasSrc, ui = true) {
  const appDir = path.join(cwd, hasSrc ? "src/app" : "app");
  const globalsPath = path.join(appDir, "globals.css");
  fs.mkdirSync(appDir, { recursive: true });
  if (!fs.existsSync(globalsPath)) {
    fs.writeFileSync(
      globalsPath,
      ui
        ? '@import "tailwindcss";\n@import "../ui/theme.css";\n'
        : "/* Estilos globales */\n",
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
const headLines = (indent) => `${indent}<script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />`;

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
    patched = patched.replace(/(\n?)([ \t]*)<body/, (_m, nl, indent) => `${nl}${indent}<head>\n${headLines(`${indent}  `)}\n${indent}</head>\n${indent}<body`);
  } else if (!patched.includes("THEME_INIT_SCRIPT }}")) {
    patched = patched.replace(/<head([^>]*)>/, `<head$1>\n${headLines("        ")}`);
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

/** Runs `npm install` (or pnpm/yarn) inside a folder with its own package.json. */
function installDir(dir, log) {
  const manager = fs.existsSync(path.join(dir, "pnpm-lock.yaml")) ? "pnpm" : fs.existsSync(path.join(dir, "yarn.lock")) ? "yarn" : "npm";
  log(colors.cyan(`  [..] Instalando dependencias de ${path.basename(dir)}/ con ${manager}...`));
  const res = spawnSync(manager, ["install"], { cwd: dir, stdio: "inherit", shell: process.platform === "win32" });
  return res.status === 0;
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

Proyecto Next.js 16 construido con \`@seip/nextjs\` y **Tailwind CSS v4 (estilo shadcn con temas configurables)**.

## Convenciones del proyecto
- **UI**: Usar componentes de \`@/ui\` y tokens semánticos de \`${basePrefix}ui/theme.css\` (\`bg-surface\`, \`bg-surface-2\`, \`text-fg\`, \`text-muted\`, \`border-border\`, \`bg-primary\`, \`text-primary-fg\`). Para cambiar el color de acento usa \`data-theme="emerald|teal|blue|indigo|..."\` en \`<html>\` o \`npx seip make:ui --theme=<color> --force\`.
- **Modelos y BD**: Definir modelos en \`${basePrefix}models/\` extendiendo \`Model\` de \`@seip/nextjs/model\`. Generar cambios con \`npx seip make:migration\` y aplicar con \`npx seip migrate\`.
- **Auth y SEO**: Rutas de autenticación en \`/auth/*\`, área privada en \`/dashboard/*\` y administración en \`/admin/*\` (protegidas en \`${basePrefix}proxy.js\` con \`Auth.handleProxy\` y excluidas en \`robots.txt\` / \`sitemap.xml\`).
- **Caché**: Usar \`Cache\` de \`@seip/nextjs/cache\` (siempre prefijado con \`${appName}\` vía \`CACHE_PREFIX\`).
- **Deploy VPS**: Empaquetar y subir con \`npx seip deploy\` (\`deploy/<version>/\` → \`/var/www/${appName}\`).
- **Desktop**: Si el proyecto usa Electron, configurar \`desktop/seip.desktop.json\` y sincronizar con \`npx seip desktop:sync\`.

## Skill de referencia
- \`.agents/skills/seip-nextjs/SKILL.md\`: Guía práctica de UI Tailwind v4, Models, Auth/2FA, Cache, Admin y Deploy.
`;

  const claudeMd = `# CLAUDE.md

Lee y sigue las convenciones definidas en [AGENTS.md](./AGENTS.md) y la skill en [.agents/skills/seip-nextjs/SKILL.md](./.agents/skills/seip-nextjs/SKILL.md).
`;

  const skillMd = `---
name: seip-nextjs
description: >-
  Usage guide for building pages, models, Server Actions, Auth/2FA, Admin views, Cache,
  VPS deploy, and Electron Desktop routes in this @seip/nextjs + Tailwind CSS v4 project.
---

# Guía de desarrollo con @seip/nextjs

## UI (Tailwind CSS v4 estilo shadcn)
- Importa componentes desde \`@/ui\` (\`Button\`, \`Input\`, \`Select\`, \`Card\`, \`CardHeader\`, \`CardBody\`, \`CardFooter\`, \`DataTable\`, \`Modal\`, \`Drawer\`, \`Alert\`, \`Badge\`, \`ThemeToggle\`).
- Usa \`buttonClasses({ variant, size })\` en \`<Link>\` en lugar de anidar \`<Button>\` dentro de \`<Link>\`.
- Personaliza la paleta con \`npx seip make:ui --theme=emerald --force\` o \`<html data-theme="...">\` (\`zinc\`, \`slate\`, \`green\`, \`emerald\`, \`teal\`, \`blue\`, \`indigo\`, \`violet\`, \`rose\`, \`amber\`, \`orange\`).
- No agregues Bootstrap ni clases \`mdl-\` / \`material-icons\`.

## Modelos, Server Actions y Caché
- Crea modelos con \`npx seip make:model <Name>\` y CRUDs con \`npx seip make:crud <Model> --auth\`.
- Protege mutaciones con \`safeAction({ auth: true, schema: { ... } }, handler)\` y endpoints con \`apiHandler({ auth: true, roles: [...] }, handler)\`.
- Usa \`Cache.remember(key, ttl, fn, { tags })\` y \`Cache.revalidate(tags, "max")\` (prefijo automático \`${appName}:\`).

## Comandos frecuentes
- \`npx seip doctor\` — Diagnóstico de Node, \`JWT_SECRET\`, BD, Caché, Tailwind CSS v4 y proxy.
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

/** Next.js scripts; `next dev` ignores PORT from .env, so a non-default port goes in the command. */
function defaultScripts(port) {
  const p = String(port || "3000") === "3000" ? "" : ` -p ${port}`;
  return { dev: `next dev${p}`, build: "next build", start: `next start${p}` };
}

/** Adds the Next.js scripts that are missing (never overwrites existing ones). */
function ensurePackageScripts(cwd, { name, isNewProject, port }) {
  const pkgPath = path.join(cwd, "package.json");
  const pkg = readJson(pkgPath) || {};
  const before = JSON.stringify(pkg);
  if (!pkg.name || isNewProject) pkg.name = pkg.name || name;
  if (isNewProject) {
    if (!pkg.version) pkg.version = "0.1.0";
    if (pkg.private === undefined) pkg.private = true;
  }
  pkg.scripts = pkg.scripts || {};
  const added = [];
  for (const [key, cmd] of Object.entries(defaultScripts(port))) {
    if (!pkg.scripts[key]) {
      pkg.scripts[key] = cmd;
      added.push(key);
    }
  }
  // Keep a readable key order: name, version, private, scripts first.
  const ordered = {};
  for (const k of ["name", "version", "private", "scripts"]) if (pkg[k] !== undefined) ordered[k] = pkg[k];
  for (const [k, v] of Object.entries(pkg)) if (!(k in ordered)) ordered[k] = v;
  const after = JSON.stringify(ordered);
  if (after !== before) fs.writeFileSync(pkgPath, `${JSON.stringify(ordered, null, 2)}\n`, "utf8");
  return { scriptsAdded: added, changed: after !== before };
}

/** jsconfig.json with the `@/*` alias create-next-app uses (skipped when a ts/jsconfig exists). */
function ensureJsConfig(cwd, hasSrc) {
  if (["jsconfig.json", "tsconfig.json"].some((f) => fs.existsSync(path.join(cwd, f)))) return false;
  const config = { compilerOptions: { paths: { "@/*": [hasSrc ? "./src/*" : "./*"] } } };
  fs.writeFileSync(path.join(cwd, "jsconfig.json"), `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return true;
}

/** Root layout + home page for folders that are not a Next.js app yet. */
function createAppShell(cwd, hasSrc, uiDir, { title, auth, admin }) {
  const appDir = path.join(cwd, hasSrc ? "src/app" : "app");
  fs.mkdirSync(appDir, { recursive: true });
  const created = [];
  const hasFile = (base) => ["tsx", "jsx", "js"].some((ext) => fs.existsSync(path.join(appDir, `${base}.${ext}`)));

  if (!hasFile("layout")) {
    let uiImports = "";
    let head = "";
    let body = "{children}";
    if (uiDir) {
      let rel = path.relative(appDir, uiDir).split(path.sep).join("/");
      if (!rel.startsWith(".")) rel = `./${rel}`;
      uiImports = `import { UIProvider } from "${rel}/provider";\nimport { THEME_INIT_SCRIPT } from "${rel}/theme-toggle";\n`;
      head = `
      <head>
${headLines("        ")}
      </head>`;
      body = "<UIProvider>{children}</UIProvider>";
    }
    const layout = `import "./globals.css";
${uiImports}
export const metadata = {
  title: ${JSON.stringify(title)},
  description: "Aplicación Next.js creada con @seip/nextjs",
};

export default function RootLayout({ children }) {
  return (
    <html lang="es" suppressHydrationWarning>${head}
      <body>
        ${body}
      </body>
    </html>
  );
}
`;
    fs.writeFileSync(path.join(appDir, "layout.js"), layout, "utf8");
    created.push(path.relative(cwd, path.join(appDir, "layout.js")).split(path.sep).join("/"));
  }

  if (!hasFile("page")) {
    const links = [];
    if (auth) links.push(`        <Link className="inline-flex h-9 items-center justify-center rounded-ui bg-primary px-4 text-sm font-medium text-primary-fg hover:bg-primary/90" href="/auth/login">Iniciar sesión</Link>`);
    if (auth) links.push(`        <Link className="inline-flex h-9 items-center justify-center rounded-ui border border-border bg-surface px-4 text-sm font-medium text-fg hover:bg-surface-2" href="/auth/register">Crear cuenta</Link>`);
    if (admin) links.push(`        <Link className="inline-flex h-9 items-center justify-center rounded-ui border border-border bg-surface px-4 text-sm font-medium text-fg hover:bg-surface-2" href="/admin">Panel admin</Link>`);
    const page = `import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16 space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-fg">${title.replace(/[<>{}]/g, "")}</h1>
        <p className="text-sm text-muted">
          Proyecto Next.js con @seip/nextjs y Tailwind CSS v4. Edita este archivo para empezar.
        </p>
      </div>${links.length ? `\n      <div className="flex flex-wrap gap-2">\n${links.join("\n")}\n      </div>` : ""}
    </main>
  );
}
`;
    fs.writeFileSync(path.join(appDir, "page.js"), page, "utf8");
    created.push(path.relative(cwd, path.join(appDir, "page.js")).split(path.sep).join("/"));
  }
  return created;
}

/**
 * Resolves what `init` should do: from CLI flags, or by asking when running interactively.
 * Returns null when the user cancels.
 */
async function resolveInitOptions(options, ctx, prompter, log) {
  const { pkg, cwd, isNewProject, rootAppExists } = ctx;
  const defaultName = options.name || pkg.name || path.basename(cwd);
  const resolved = {
    name: defaultName,
    port: String(options.port || "3000"),
    src: options.src ?? false,
    ui: options.ui !== false,
    theme: options.theme || "zinc",
    auth: Boolean(options.auth),
    admin: Boolean(options.admin),
    adminUser: options.adminUser,
    adminPassword: options.adminPassword,
    twoFactor: options.twoFactor !== false,
    seo: Boolean(options.seo),
    desktop: Boolean(options.desktop),
    agents: Boolean(options.agents),
    // The library only installs when asked (`install: true`); the CLI passes it unless --no-install.
    install: options.install === true,
  };
  if (!prompter.interactive) return resolved;

  log(colors.bold.cyan("\n@seip/nextjs init — configuración del proyecto"));
  log(colors.gray(isNewProject
    ? "  Esta carpeta todavía no es un proyecto Next.js: se creará uno (package.json, layout, página e instalación).\n"
    : "  Proyecto Next.js detectado: se agregarán las piezas que elijas.\n"));

  resolved.name = await prompter.ask("Nombre del proyecto", defaultName);
  resolved.port = await prompter.ask("Puerto local", resolved.port);
  if (isNewProject && !rootAppExists && !fs.existsSync(path.join(cwd, "src"))) {
    resolved.src = await prompter.confirm("¿Usar carpeta src/ (src/app, src/models...)?", false);
  }
  resolved.ui = await prompter.confirm("¿Incluir el UI Kit (Tailwind CSS v4 estilo shadcn)?", true);
  if (resolved.ui) {
    const chosen = await prompter.ask(`  Color del tema (${UI_THEME_NAMES.join(", ")})`, resolved.theme);
    resolved.theme = UI_THEME_NAMES.includes(String(chosen || "").trim().toLowerCase())
      ? String(chosen).trim().toLowerCase()
      : "zinc";
  }
  resolved.auth = await prompter.confirm("¿Agregar Auth (login, registro, recuperar contraseña, 2FA y /dashboard)?", true);
  resolved.admin = await prompter.confirm("¿Agregar Panel Admin (/admin: métricas, caché, logs y modelos)?", true);
  if (resolved.admin) {
    const email = await prompter.ask("  Email del administrador (vacío = crearlo después con `npx seip admin`)", "");
    if (email) {
      resolved.adminUser = email;
      let password = "";
      for (let i = 0; i < 3 && !password; i++) {
        const first = await prompter.secret("  Contraseña (mínimo 8 caracteres)");
        if (first.length < 8) {
          log(colors.yellow("  La contraseña debe tener al menos 8 caracteres."));
          continue;
        }
        const again = await prompter.secret("  Repite la contraseña");
        if (again !== first) {
          log(colors.yellow("  Las contraseñas no coinciden."));
          continue;
        }
        password = first;
      }
      if (!password) {
        log(colors.yellow("  Sin contraseña válida: el administrador se creará después con `npx seip admin`."));
        resolved.adminUser = undefined;
      } else {
        resolved.adminPassword = password;
        resolved.twoFactor = await prompter.confirm("  ¿Activar 2FA (TOTP) para el administrador? (muestra un QR)", true);
      }
    }
  }
  resolved.seo = await prompter.confirm("¿Agregar SEO (sitemap.xml y robots.txt)?", false);
  resolved.desktop = await prompter.confirm("¿Agregar app de escritorio (Electron)?", false);
  resolved.agents = await prompter.confirm("¿Agregar guías para agentes IA (AGENTS.md, CLAUDE.md y skills)?", true);
  resolved.install = await prompter.confirm("¿Instalar dependencias ahora?", true);

  const yesNo = (v) => (v ? colors.green("sí") : colors.gray("no"));
  log(colors.bold("\nResumen:"));
  log(`  Proyecto: ${colors.bold(sanitizeSlug(resolved.name))}  ·  Puerto: ${resolved.port}${isNewProject ? `  ·  src/: ${yesNo(resolved.src)}` : ""}`);
  log(`  UI Kit: ${yesNo(resolved.ui)}${resolved.ui ? ` (tema: ${resolved.theme})` : ""}  ·  Auth: ${yesNo(resolved.auth)}  ·  Admin: ${yesNo(resolved.admin)}${resolved.adminUser ? ` (${resolved.adminUser}, 2FA ${resolved.twoFactor ? "sí" : "no"})` : ""}`);
  log(`  SEO: ${yesNo(resolved.seo)}  ·  Electron: ${yesNo(resolved.desktop)}  ·  Guías IA: ${yesNo(resolved.agents)}  ·  Instalar: ${yesNo(resolved.install)}\n`);
  if (!(await prompter.confirm("¿Continuar?", true))) return null;
  return resolved;
}

/**
 * Bootstraps a Next.js project for @seip/nextjs:
 * - Turns an empty folder into a Next.js app (package.json scripts, jsconfig, layout, page, next/react install)
 * - Generates .env (with cryptographic JWT_SECRET) + .env.example + .gitignore rules
 * - Configures next.config with `output: "standalone"`
 * - Creates base structure (models/, services/, database/, logs/)
 * - Installs Tailwind CSS v4 shadcn-style UI kit (unless --no-ui)
 * - Optionally scaffolds Auth (--auth), Admin (--admin), SEO (--seo), Desktop (--desktop) and AI guides (--agents)
 * Interactive (`interactive: true` + TTY): asks for every option instead of reading flags.
 *
 * @param {Object} [options={}]
 */
export async function runInit(options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const log = options.silent ? () => {} : console.log;
  const force = Boolean(options.force);

  const pkg = readJson(path.join(cwd, "package.json")) || {};
  const pkgDeps = { ...pkg.dependencies, ...pkg.devDependencies };
  const isNewProject = !pkgDeps.next;
  const rootAppExists = fs.existsSync(path.join(cwd, "app"));

  const prompter =
    options.prompter ||
    createPrompter({
      // true: ask only in a real terminal; "always": ask even with piped stdin (scripts, CI recipes).
      interactive: options.interactive === "always" ? true : options.interactive === true ? undefined : false,
      input: options.input,
      output: options.output,
    });
  let opts;
  try {
    opts = await resolveInitOptions(options, { pkg, cwd, isNewProject, rootAppExists }, prompter, log);
  } finally {
    if (!options.prompter) prompter.close();
  }
  if (!opts) {
    log(colors.yellow("\n[INFO] init cancelado: no se modificó nada.\n"));
    return { aborted: true };
  }

  const appName = sanitizeSlug(opts.name);
  const port = opts.port;
  if (isNewProject && opts.src && !rootAppExists) fs.mkdirSync(path.join(cwd, "src", "app"), { recursive: true });
  const hasSrc = fs.existsSync(path.join(cwd, "src")) && !rootAppExists;
  const baseRoot = hasSrc ? path.join(cwd, "src") : cwd;

  log(colors.bold.cyan("\n============================================================="));
  log(colors.bold.cyan(` @seip/nextjs init — ${appName}`));
  log(colors.bold.cyan("=============================================================\n"));

  // 0. package.json scripts (+ Next.js project files for empty folders)
  const pkgResult = ensurePackageScripts(cwd, { name: appName, isNewProject, port });
  const jsconfigCreated = isNewProject ? ensureJsConfig(cwd, hasSrc) : false;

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
    ...(isNewProject ? ["node_modules/", ".next/", "out/", "next-env.d.ts"] : []),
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
  const globals = ensureLayoutHints(cwd, hasSrc, opts.ui);

  // 4. UI kit (Tailwind CSS v4 shadcn-style)
  let uiResult = null;
  let layoutResult = null;
  if (opts.ui) {
    uiResult = makeUi([], { cwd, force, silent: true, theme: opts.theme });
    layoutResult = ensureRootLayout(cwd, hasSrc, uiResult.dir);
  }

  // Root layout + home page when the folder had no Next.js app yet
  let shellFiles = [];
  if (isNewProject || layoutResult?.status === "missing") {
    shellFiles = createAppShell(cwd, hasSrc, uiResult?.dir || null, {
      title: String(opts.name || appName),
      auth: opts.auth,
      admin: opts.admin,
    });
    if (shellFiles.some((f) => /\/layout\.js$/.test(f)) && layoutResult?.status === "missing") {
      layoutResult = { status: "created", file: shellFiles.find((f) => /\/layout\.js$/.test(f)) };
    }
  }

  // 5. Optional scaffolds
  let authResult = null;
  if (opts.auth) {
    authResult = await makeAuth({ cwd, force, silent: true, db: options.db });
  }

  let adminResult = null;
  if (opts.admin) {
    adminResult = await setupAdmin({
      cwd,
      force,
      silent: true,
      user: opts.adminUser,
      password: opts.adminPassword,
      twoFactor: opts.twoFactor,
      db: options.db,
    });
  }

  let seoCreated = false;
  if (opts.seo) {
    const prevCwd = process.cwd();
    const prevAppUrl = process.env.APP_URL;
    const prevLog = console.log;
    const prevWarn = console.warn;
    try {
      process.chdir(cwd);
      // makeSeo reads APP_URL from process.env: use the .env just written.
      if (!process.env.APP_URL) process.env.APP_URL = parseEnv(path.join(cwd, ".env")).APP_URL || `http://localhost:${port}`;
      // init prints its own summary.
      console.log = () => {};
      console.warn = () => {};
      makeSeo();
      seoCreated = true;
    } finally {
      console.log = prevLog;
      console.warn = prevWarn;
      if (prevAppUrl === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = prevAppUrl;
      process.chdir(prevCwd);
    }
  }

  let desktopCreated = false;
  if (opts.desktop) {
    makeDesktop({ cwd, silent: true });
    desktopCreated = true;
  }

  let agentFiles = [];
  if (opts.agents) {
    agentFiles = ensureAgentGuides(cwd, appName, hasSrc, force);
  }

  // 6. Summary
  const relPosix = (p) => path.relative(cwd, p).split(path.sep).join("/");
  if (pkgResult.scriptsAdded.length > 0) {
    log(colors.green(`  [OK] package.json: scripts ${pkgResult.scriptsAdded.map((s) => `"${s}"`).join(", ")} agregados`));
  }
  if (jsconfigCreated) log(colors.green("  [OK] jsconfig.json con alias @/*"));
  if (shellFiles.length > 0) log(colors.green(`  [OK] App Router: ${shellFiles.join(", ")}`));
  log(colors.green(`  [OK] Entorno: ${envResult.created ? ".env creado con JWT_SECRET seguro" : envResult.updatedSecret ? ".env actualizado con JWT_SECRET" : ".env existente verificado"} (+ .env.example)`));
  log(colors.green(`  [OK] Next config: ${nextCfg.file} (${nextCfg.status})`));
  log(colors.green(`  [OK] Carpetas base: ${relPosix(path.join(baseRoot, "models"))}, ${relPosix(path.join(baseRoot, "services"))}, database/, logs/`));
  if (gitignoreUpdated) log(colors.green("  [OK] .gitignore actualizado (.env, database/*.db, database/backups/, logs/, deploy/)"));
  if (uiResult) log(colors.green(`  [OK] UI Kit Tailwind CSS v4 (tema '${uiResult.theme}') copiado en ${relPosix(uiResult.dir)} (${uiResult.copied.length} archivos)`));
  if (uiResult?.globalCssStatus === "reset") {
    log(colors.green(`  [OK] ${uiResult.globalCss}: CSS de ejemplo de create-next-app reemplazado por Tailwind CSS v4 + theme.css (respaldo .bak)`));
  }
  if (authResult) log(colors.green(`  [OK] Auth instalado (/auth/* + /dashboard/* + proxy.${authResult.proxyExt || "js"})`));
  if (adminResult) log(colors.green("  [OK] Panel Admin instalado (/admin + métricas + caché + logs)"));
  if (adminResult?.admin) {
    log(colors.green(`  [OK] Administrador: ${adminResult.admin.email} (2FA: ${adminResult.otp?.enabled ? "activo" : "inactivo"})`));
  }
  if (seoCreated) log(colors.green("  [OK] SEO (sitemap.xml + robots.txt) generado"));
  if (desktopCreated) log(colors.green("  [OK] Desktop (Electron + route sync) generado en desktop/"));
  if (agentFiles.length > 0) log(colors.green(`  [OK] Guías IA creadas: ${agentFiles.join(", ")}`));

  if (layoutResult?.status === "patched") log(colors.green(`  [OK] Layout: ${layoutResult.file} con <UIProvider> + THEME_INIT_SCRIPT`));

  // The admin's 2FA QR and recovery codes are shown only once: never hide them behind `silent`.
  if (!options.silent && adminResult?.otp?.enabled && adminResult.otp.recoveryCodes) {
    log(colors.bold.cyan("\nEscanea este código QR con Google Authenticator / Authy:\n"));
    log(Otp.toTerminal(adminResult.otp.uri));
    log(colors.white(`\n  Secreto manual (Base32): ${colors.bold.yellow(adminResult.otp.secret)}`));
    log(colors.bold.yellow("\n  Códigos de recuperación (guárdalos, se muestran una sola vez):"));
    log(colors.white(`  ${adminResult.otp.recoveryCodes.join("   ")}`));
  }

  // 7. Dependencies: Next.js itself for new projects + the UI packages imported by globals.css
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  let missingPkgs = [];
  if (isNewProject) {
    for (const name of ["next", "react", "react-dom"]) if (!deps[name]) missingPkgs.push(name);
  }
  // globals.css imports tailwindcss: `create-next-app` already includes both in devDependencies.
  if (opts.ui) {
    if (!deps.tailwindcss) missingPkgs.push("tailwindcss");
    if (!deps["@tailwindcss/postcss"]) missingPkgs.push("@tailwindcss/postcss");
  }
  if (missingPkgs.length > 0 && opts.install) {
    const run = options.installRunner || installPackages;
    if (run(cwd, missingPkgs, log)) {
      log(colors.green(`  [OK] Dependencias instaladas: ${missingPkgs.join(", ")}`));
      missingPkgs = [];
    } else {
      log(colors.red("  [ERROR] No se pudieron instalar las dependencias automáticamente."));
    }
  }

  // desktop/ is its own package (Electron + electron-builder).
  const desktopDir = path.join(cwd, "desktop");
  let desktopInstalled = !desktopCreated || fs.existsSync(path.join(desktopDir, "node_modules", "electron"));
  if (!desktopInstalled && opts.install) {
    const runDir = options.installDirRunner || installDir;
    desktopInstalled = runDir(desktopDir, log);
    log(desktopInstalled
      ? colors.green("  [OK] Dependencias de desktop/ instaladas (Electron + electron-builder)")
      : colors.red("  [ERROR] No se pudieron instalar las dependencias de desktop/: corre npm install dentro de desktop/."));
  }

  log(colors.bold("\nSiguientes pasos:"));
  let nextStep = 1;
  if (missingPkgs.length > 0) {
    log(colors.yellow(`  ${nextStep++}. Instala las dependencias (requeridas para compilar):`));
    log(colors.white(`     npm install ${missingPkgs.join(" ")}`));
  }
  if (layoutResult && !["patched", "already", "created"].includes(layoutResult.status)) {
    log(colors.white(`  ${nextStep++}. En app/layout.js importa globals.css y envuelve con <UIProvider> + THEME_INIT_SCRIPT.`));
  }
  if (opts.admin && !adminResult?.admin) {
    log(colors.white(`  ${nextStep++}. Crea el administrador: npx seip admin --user "admin@ejemplo.com" --password "..."`));
  }
  log(colors.white(`  ${nextStep++}. Inicia el servidor: npm run dev  →  http://localhost:${port}`));
  if (desktopCreated) {
    log(colors.white(`  ${nextStep++}. App de escritorio: cd desktop${desktopInstalled ? "" : " && npm install"} && npm run dev  (abre Electron con su propio servidor)`));
  }
  log(colors.white(`  ${nextStep}. Comandos útiles:`));
  log(colors.gray("     npx seip make:model Product # Modelo ORM + migración automática"));
  log(colors.gray("     npx seip make:crud Product --auth # CRUD protegido"));
  log(colors.gray("     npx seip deploy             # Build versionado + deploy SSH/SCP a VPS"));
  log(colors.gray("     npx seip doctor             # Verificar salud del proyecto\n"));

  return {
    appName,
    newProject: isNewProject,
    options: { ...opts, adminPassword: undefined },
    packageJson: pkgResult,
    jsconfigCreated,
    shellFiles,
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
