import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import colors from "../util/colors.js";
import { database } from "../database.js";
import { Model } from "../model.js";
import { makeUi } from "./ui.js";
import { ensureModelMigration } from "./migrate.js";

const TEMPLATE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "templates", "auth");

export const AUTH_TEMPLATE_FILES = [
  "user.model.js",
  "actions.js",
  "auth-layout.jsx",
  "dashboard-layout.jsx",
  "dashboard-shell.jsx",
  "login-page.jsx",
  "register-page.jsx",
  "forgot-password-page.jsx",
  "reset-password-page.jsx",
  "dashboard-page.jsx",
  "profile-page.jsx",
  "profile-client.jsx",
  "proxy.tpl.js",
  "better-auth-bridge.js",
];

function readJsonLenient(file) {
  try {
    const raw = fs.readFileSync(file, "utf8");
    const cleaned = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

function resolveAliasBase(cwd) {
  for (const name of ["tsconfig.json", "jsconfig.json"]) {
    const cfg = readJsonLenient(path.join(cwd, name));
    const atPaths = cfg?.compilerOptions?.paths?.["@/*"];
    if (Array.isArray(atPaths) && atPaths.length > 0) {
      const pattern = String(atPaths[0]).replace(/\*$/, "").replace(/\/+$/, "");
      return path.resolve(cwd, pattern || ".");
    }
  }
  return null;
}

function resolveImportSpecifier(fromFile, targetPath, aliasRoot) {
  if (aliasRoot) {
    const rel = path.relative(aliasRoot, targetPath).split(path.sep).join("/");
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
      return `@/${rel}`;
    }
  }
  let rel = path.relative(path.dirname(fromFile), targetPath).split(path.sep).join("/");
  if (!rel.startsWith(".")) rel = `./${rel}`;
  return rel;
}

function detectProjectDirs(cwd, customAppDir = null) {
  const hasSrc = fs.existsSync(path.join(cwd, "src"));
  const baseRoot = hasSrc ? path.join(cwd, "src") : cwd;
  const appDir = customAppDir
    ? path.resolve(cwd, customAppDir)
    : path.join(cwd, hasSrc ? "src/app" : "app");

  let modelsDir;
  if (fs.existsSync(path.join(cwd, "src", "models")) || hasSrc) {
    modelsDir = path.join(cwd, "src", "models");
  } else if (fs.existsSync(path.join(cwd, "app", "models"))) {
    modelsDir = path.join(cwd, "app", "models");
  } else {
    modelsDir = path.join(cwd, "models");
  }

  const uiDir = path.join(cwd, hasSrc ? "src/ui" : "ui");
  const actionsDir = path.join(baseRoot, "actions");
  const libDir = path.join(baseRoot, "lib");

  return { hasSrc, baseRoot, appDir, modelsDir, uiDir, actionsDir, libDir };
}

function createUserCliModel(dbInstance) {
  return class UserCliModel extends Model {
    static table = "users";
    static primaryKey = "id";
    static timestamps = true;
    static softDelete = false;
    static _dbInstance = dbInstance;

    static schema = {
      id: { type: "int", primary: true, auto: true },
      name: { type: "string", length: 120, default: "" },
      email: { type: "string", length: 190, required: true, unique: true, email: true },
      password: { type: "string", length: 255, required: true, hash: true, hidden: true },
      role: { type: "string", length: 40, default: "user" },
      otp_secret: { type: "string", length: 128, nullable: true, hidden: true },
      otp_enabled: { type: "boolean", default: false },
      otp_recovery_codes: { type: "text", nullable: true, hidden: true },
      otp_last_step: { type: "int", nullable: true, hidden: true },
      reset_token_hash: { type: "string", length: 128, nullable: true, hidden: true },
      reset_expires_at: { type: "datetime", nullable: true, hidden: true },
      last_login_at: { type: "datetime", nullable: true },
    };
  };
}

/**
 * Scaffolds complete user Auth pages (login, register, forgot-password, reset-password, dashboard, profile),
 * User model, Server Actions with 2FA TOTP & dev Mailer fallback, proxy.js/ts, and optional better-auth bridge.
 *
 * @param {Object} [options={}]
 */
export async function makeAuth(options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const log = options.silent ? () => {} : console.log;
  const force = Boolean(options.force);
  const noProxy = Boolean(options.noProxy);
  const betterAuth = Boolean(options.betterAuth);

  const { baseRoot, appDir, modelsDir, uiDir, actionsDir, libDir } = detectProjectDirs(
    cwd,
    options.dir || null
  );
  const aliasRoot = resolveAliasBase(cwd);
  const isTs = fs.existsSync(path.join(cwd, "tsconfig.json"));
  const authActionTarget = path.join(actionsDir, "auth");

  const fileTargets = [
    ["user.model.js", path.join(modelsDir, "user.js")],
    ["actions.js", path.join(actionsDir, "auth.js")],
    ["auth-layout.jsx", path.join(appDir, "auth", "layout.jsx")],
    ["login-page.jsx", path.join(appDir, "auth", "login", "page.jsx")],
    ["register-page.jsx", path.join(appDir, "auth", "register", "page.jsx")],
    ["forgot-password-page.jsx", path.join(appDir, "auth", "forgot-password", "page.jsx")],
    ["reset-password-page.jsx", path.join(appDir, "auth", "reset-password", "page.jsx")],
    ["dashboard-layout.jsx", path.join(appDir, "dashboard", "layout.jsx")],
    ["dashboard-shell.jsx", path.join(appDir, "dashboard", "dashboard-shell.jsx")],
    ["dashboard-page.jsx", path.join(appDir, "dashboard", "page.jsx")],
    ["profile-page.jsx", path.join(appDir, "dashboard", "profile", "page.jsx")],
    ["profile-client.jsx", path.join(appDir, "dashboard", "profile", "profile-client.jsx")],
  ];

  if (betterAuth) {
    fileTargets.push(["better-auth-bridge.js", path.join(libDir, "better-auth-bridge.js")]);
  }

  const copied = [];
  const skipped = [];
  const backedUp = [];

  for (const [tplName, destPath] of fileTargets) {
    const raw = fs.readFileSync(path.join(TEMPLATE_DIR, tplName), "utf8");
    const uiImport = resolveImportSpecifier(destPath, uiDir, aliasRoot);
    const modelsImport = resolveImportSpecifier(destPath, modelsDir, aliasRoot);
    const authActionsImport = resolveImportSpecifier(destPath, authActionTarget, aliasRoot);

    const rendered = raw
      .replace(/\{\{UI_IMPORT\}\}/g, uiImport)
      .replace(/\{\{MODELS_IMPORT\}\}/g, modelsImport)
      .replace(/\{\{AUTH_ACTIONS_IMPORT\}\}/g, authActionsImport);

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    if (fs.existsSync(destPath)) {
      const existing = fs.readFileSync(destPath, "utf8");
      if (!force) {
        skipped.push(path.relative(cwd, destPath).split(path.sep).join("/"));
        continue;
      }
      if (existing !== rendered) {
        const bakPath = `${destPath}.bak`;
        fs.writeFileSync(bakPath, existing, "utf8");
        backedUp.push(path.relative(cwd, bakPath).split(path.sep).join("/"));
      }
    }
    fs.writeFileSync(destPath, rendered, "utf8");
    copied.push(path.relative(cwd, destPath).split(path.sep).join("/"));
  }

  if (!noProxy) {
    const proxyJs = path.join(baseRoot, "proxy.js");
    const proxyTs = path.join(baseRoot, "proxy.ts");
    const proxyDest = isTs ? proxyTs : proxyJs;
    const anyProxyExists = fs.existsSync(proxyJs) || fs.existsSync(proxyTs);

    let proxyContent = fs.readFileSync(path.join(TEMPLATE_DIR, "proxy.tpl.js"), "utf8");
    if (isTs) {
      proxyContent = proxyContent
        .replace(
          'import { NextResponse } from "next/server";',
          'import { NextResponse, type NextRequest } from "next/server";'
        )
        .replace("export async function proxy(request)", "export async function proxy(request: NextRequest)");
    }

    if (anyProxyExists && !force) {
      skipped.push(path.relative(cwd, proxyDest).split(path.sep).join("/"));
    } else {
      fs.mkdirSync(path.dirname(proxyDest), { recursive: true });
      if (fs.existsSync(proxyDest)) {
        const existing = fs.readFileSync(proxyDest, "utf8");
        if (existing !== proxyContent) {
          const bakPath = `${proxyDest}.bak`;
          fs.writeFileSync(bakPath, existing, "utf8");
          backedUp.push(path.relative(cwd, bakPath).split(path.sep).join("/"));
        }
      }
      fs.writeFileSync(proxyDest, proxyContent, "utf8");
      copied.push(path.relative(cwd, proxyDest).split(path.sep).join("/"));
    }
  }

  const ui = makeUi(
    ["card", "badge", "button", "input", "alert", "drawer", "skeleton", "theme-toggle", "provider"],
    { cwd, dir: uiDir, silent: true }
  );

  const dbInstance = options.db || database;
  const UserModel = createUserCliModel(dbInstance);
  await dbInstance.init();
  // Tracked migration (database/migrations/*_create_<table>.sql) so `seip migrate` recreates it on the VPS.
  const tableMigration = await ensureModelMigration(dbInstance, UserModel, { cwd });
  if (tableMigration.created) log(colors.gray(`  Migración creada: database/migrations/${tableMigration.file}`));

  log(colors.bold.green("\n[OK] Templates de Autenticación instalados"));
  if (copied.length > 0) log(colors.gray(`  Copiados (${copied.length}): ${copied.join(", ")}`));
  if (skipped.length > 0) log(colors.yellow(`  Ya existían (sin cambios, usa --force): ${skipped.length} archivos`));
  if (backedUp.length > 0) log(colors.gray(`  Respaldos (.bak): ${backedUp.join(", ")}`));
  if (ui.copied.length > 0) log(colors.gray(`  Componentes UI copiados: ${ui.copied.join(", ")}`));
  log(colors.cyan("  Rutas creadas: /auth/login, /auth/register, /auth/forgot-password, /auth/reset-password, /dashboard, /dashboard/profile"));
  if (betterAuth) {
    log(colors.cyan("  Puente better-auth creado: llama registerBetterAuthBridge(auth) antes de usar Auth.user()"));
  }
  log(colors.gray("  Env correo: en dev sin SMTP_HOST/RESEND_API_KEY los enlaces se muestran en consola.\n"));

  return {
    copied,
    skipped,
    backedUp,
    uiCopied: ui.copied,
    betterAuth,
    proxyExt: noProxy ? null : isTs ? "ts" : "js",
  };
}

export default makeAuth;
