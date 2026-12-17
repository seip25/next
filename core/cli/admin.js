import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import colors from "../util/colors.js";
import { database } from "../database.js";
import { Model } from "../model.js";
import Hash from "../hash.js";
import Otp from "../otp.js";
import { makeUi } from "./ui.js";
import { ensureModelMigration } from "./migrate.js";

const TEMPLATE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "templates", "admin");

export const ADMIN_TEMPLATE_FILES = [
  "admin.model.js",
  "admin.config.js",
  "actions.js",
  "admin-shell.jsx",
  "metrics-dashboard.jsx",
  "model-table.jsx",
  "layout.jsx",
  "page.jsx",
  "login-page.jsx",
  "model-page.jsx",
  "logs-viewer.jsx",
  "logs-page.jsx",
  "api-metrics-route.js",
  "api-logs-route.js",
  "api-cache-route.js",
];

function readJsonLenient(file) {
  try {
    const raw = fs.readFileSync(file, "utf8");
    // Strip JS line/block comments commonly found in tsconfig.json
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

function resolveImportSpecifier(fromFile, targetDir, aliasRoot) {
  if (aliasRoot) {
    const rel = path.relative(aliasRoot, targetDir).split(path.sep).join("/");
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
      return `@/${rel}`;
    }
  }
  let rel = path.relative(path.dirname(fromFile), targetDir).split(path.sep).join("/");
  if (!rel.startsWith(".")) rel = `./${rel}`;
  return rel;
}

function detectProjectDirs(cwd, customAppDir = null) {
  const hasSrc = fs.existsSync(path.join(cwd, "src"));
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
  return { appDir, modelsDir, uiDir };
}

function defaultIssuer(cwd) {
  const pkg = readJsonLenient(path.join(cwd, "package.json"));
  const raw = pkg?.name || process.env.APP_NAME || "Seip Admin";
  return String(raw).replace(/^@[^/]+\//, "").trim() || "Seip Admin";
}

function createAdminCliModel(dbInstance) {
  return class AdminCliModel extends Model {
    static table = "admins";
    static primaryKey = "id";
    static timestamps = true;
    static softDelete = false;
    static _dbInstance = dbInstance;

    static schema = {
      id: { type: "int", primary: true, auto: true },
      email: { type: "string", length: 190, required: true, unique: true, email: true },
      password: { type: "string", length: 255, required: true, hash: true, hidden: true },
      role: { type: "string", length: 40, default: "admin" },
      otp_secret: { type: "string", length: 128, nullable: true, hidden: true },
      otp_enabled: { type: "boolean", default: false },
      otp_recovery_codes: { type: "text", nullable: true, hidden: true },
      otp_last_step: { type: "int", nullable: true, hidden: true },
      last_login_at: { type: "datetime", nullable: true },
    };
  };
}

/**
 * Scaffolds the Admin Panel into the user's Next.js app (auto-detecting `src/` vs root),
 * installs required UI kit components, ensures the `admins` table exists, and
 * creates/updates an admin user with 2FA TOTP enabled by default.
 *
 * @param {Object} [options={}]
 * @param {string} [options.user]
 * @param {string} [options.password]
 * @param {string} [options.role="superadmin"]
 * @param {boolean} [options.twoFactor=true]
 * @param {boolean} [options.reset2fa=false]
 * @param {string} [options.issuer]
 * @param {string} [options.dir]
 * @param {boolean} [options.force=false]
 * @param {string} [options.cwd=process.cwd()]
 * @param {any} [options.db]
 * @param {boolean} [options.silent=false]
 * @param {boolean} [options.scaffold=true] - false (`--user-only`): only create/update the admin user,
 *   without copying /admin templates or UI (e.g. on the VPS, where only the built app exists).
 */
/**
 * Keeps proxy.js in sync with the admin session declared in admin.config.js (cookie + scope).
 * Returns { status: "ok" | "patched" | "mismatch" | "unprotected" | "missing", file, cookieKey, scope }.
 * Only the standard `make:auth` proxy template is patched automatically; custom proxies get a warning.
 */
export function ensureAdminProxy(cwd, appDir) {
  const configPath = path.join(appDir, "admin", "admin.config.js");
  const config = fs.existsSync(configPath) ? fs.readFileSync(configPath, "utf8") : "";
  const cookieKey = config.match(/ADMIN_COOKIE_KEY\s*=\s*["']([^"']+)["']/)?.[1] || "admin_auth";
  const scope = config ? config.match(/ADMIN_SCOPE\s*=\s*["']([^"']+)["']/)?.[1] || null : "admin";

  const baseRoot = path.dirname(appDir);
  const proxyPath = ["proxy.ts", "proxy.js"].map((f) => path.join(baseRoot, f)).find((p) => fs.existsSync(p));
  if (!proxyPath) return { status: "missing", file: null, cookieKey, scope };
  const file = path.relative(cwd, proxyPath).split(path.sep).join("/");
  const content = fs.readFileSync(proxyPath, "utf8");
  if (!/["'`]\/admin/.test(content)) return { status: "unprotected", file, cookieKey, scope };

  const adminBlockRe =
    /(redirectToForbidden:\s*["']\/admin\/login["'],\s*\r?\n)(\s*)cookieKey:\s*["']([^"']+)["'],(\s*\r?\n\s*scope:\s*["'][^"']*["'],)?/;
  const sessionRe = /const ADMIN_SESSION = \{ cookieKey: ["']([^"']+)["'](?:, scope: ["']([^"']+)["'])? \};/;
  const declared = content.match(sessionRe);
  if (declared) {
    if (declared[1] === cookieKey && (declared[2] || null) === scope) return { status: "ok", file, cookieKey, scope };
    const scopePart = scope ? `, scope: "${scope}"` : "";
    fs.writeFileSync(proxyPath, content.replace(sessionRe, `const ADMIN_SESSION = { cookieKey: "${cookieKey}"${scopePart} };`), "utf8");
    return { status: "patched", file, cookieKey, scope };
  }
  const block = content.match(adminBlockRe);
  if (block) {
    const hasScope = Boolean(block[4]);
    const currentScope = hasScope ? block[4].match(/["']([^"']*)["']/)[1] : null;
    if (block[3] === cookieKey && currentScope === scope) return { status: "ok", file, cookieKey, scope };
    const eol = block[1].endsWith("\r\n") ? "\r\n" : "\n";
    const scopeLine = scope ? `${eol}${block[2]}scope: "${scope}",` : "";
    const patched = content.replace(adminBlockRe, `$1$2cookieKey: "${cookieKey}",${scopeLine}`);
    fs.writeFileSync(proxyPath, patched, "utf8");
    return { status: "patched", file, cookieKey, scope };
  }
  return content.includes(cookieKey) ? { status: "ok", file, cookieKey, scope } : { status: "mismatch", file, cookieKey, scope };
}

export async function setupAdmin(options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const log = options.silent ? () => {} : console.log;
  const force = Boolean(options.force);

  const { appDir, modelsDir, uiDir } = detectProjectDirs(cwd, options.dir || null);
  const aliasRoot = resolveAliasBase(cwd);

  const fileTargets = [
    ["admin.model.js", path.join(modelsDir, "admin.js")],
    ["admin.config.js", path.join(appDir, "admin", "admin.config.js")],
    ["actions.js", path.join(appDir, "admin", "actions.js")],
    ["admin-shell.jsx", path.join(appDir, "admin", "admin-shell.jsx")],
    ["metrics-dashboard.jsx", path.join(appDir, "admin", "metrics-dashboard.jsx")],
    ["model-table.jsx", path.join(appDir, "admin", "model-table.jsx")],
    ["layout.jsx", path.join(appDir, "admin", "layout.jsx")],
    ["page.jsx", path.join(appDir, "admin", "page.jsx")],
    ["login-page.jsx", path.join(appDir, "admin", "login", "page.jsx")],
    ["model-page.jsx", path.join(appDir, "admin", "models", "[slug]", "page.jsx")],
    ["logs-viewer.jsx", path.join(appDir, "admin", "logs", "logs-viewer.jsx")],
    ["logs-page.jsx", path.join(appDir, "admin", "logs", "page.jsx")],
    ["api-metrics-route.js", path.join(appDir, "api", "admin", "metrics", "route.js")],
    ["api-logs-route.js", path.join(appDir, "api", "admin", "logs", "route.js")],
    ["api-cache-route.js", path.join(appDir, "api", "admin", "cache", "route.js")],
  ];

  const copied = [];
  const skipped = [];
  const backedUp = [];

  let scaffold = options.scaffold !== false;
  if (scaffold && !fs.existsSync(TEMPLATE_DIR)) {
    if (options.user) {
      scaffold = false;
      log(colors.yellow("  [INFO] Plantillas /admin no presentes en este entorno; ejecutando en modo --user-only."));
    } else {
      throw new Error("[ADMIN ERROR] Plantillas /admin no disponibles en este entorno. Usa --user-only --user <email>.");
    }
  }
  for (const [tplName, destPath] of scaffold ? fileTargets : []) {
    const raw = fs.readFileSync(path.join(TEMPLATE_DIR, tplName), "utf8");
    const uiImport = resolveImportSpecifier(destPath, uiDir, aliasRoot);
    const modelsImport = resolveImportSpecifier(destPath, modelsDir, aliasRoot);
    const rendered = raw
      .replace(/\{\{UI_IMPORT\}\}/g, uiImport)
      .replace(/\{\{MODELS_IMPORT\}\}/g, modelsImport);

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

  const ui = scaffold
    ? makeUi(
        ["datatable", "card", "badge", "button", "input", "select", "alert", "drawer", "skeleton", "theme-toggle", "provider"],
        { cwd, dir: uiDir, silent: true }
      )
    : { copied: [] };

  if (scaffold) log(colors.bold.green("\n[OK] Panel Admin instalado"));
  if (copied.length > 0) log(colors.gray(`  Copiados (${copied.length}): ${copied.join(", ")}`));
  if (skipped.length > 0) log(colors.yellow(`  Ya existían (sin cambios, usa --force): ${skipped.length} archivos`));
  if (backedUp.length > 0) log(colors.gray(`  Respaldos (.bak): ${backedUp.join(", ")}`));
  if (ui.copied.length > 0) log(colors.gray(`  Componentes UI copiados: ${ui.copied.join(", ")}`));
  if (ui.globalCssStatus === "reset") log(colors.gray(`  ${ui.globalCss}: CSS de ejemplo de create-next-app reemplazado por Tailwind v4 (@seip/nextjs UI, respaldo .bak)`));

  const dbInstance = options.db || database;
  const AdminModel = createAdminCliModel(dbInstance);
  await dbInstance.init();
  // Tracked migration (database/migrations/*_create_<table>.sql) so `seip migrate` recreates it on the VPS.
  const tableMigration = await ensureModelMigration(dbInstance, AdminModel, { cwd });
  if (tableMigration.created) log(colors.gray(`  Migración creada: database/migrations/${tableMigration.file}`));

  let adminRecord = null;
  let otpResult = null;

  if (options.user) {
    const email = String(options.user).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error(`[ADMIN ERROR] Email inválido '${options.user}'.`);
    }

    const role = String(options.role || "superadmin").trim() || "superadmin";
    const existing = await AdminModel.find({ email }, { withHidden: true });

    if (options.password !== undefined && options.password !== null && options.password !== true) {
      if (String(options.password).length < 8) {
        throw new Error("[ADMIN ERROR] --password debe tener al menos 8 caracteres.");
      }
    } else if (!existing) {
      throw new Error("[ADMIN ERROR] Debes indicar --password (mínimo 8 caracteres) al crear el administrador.");
    }

    const enable2fa = options.twoFactor !== false;
    const reset2fa = Boolean(options.reset2fa);
    const issuer = options.issuer || defaultIssuer(cwd);

    let secret = existing?.otp_secret || null;
    let recoveryHashes = existing?.otp_recovery_codes || null;
    let newlyGeneratedRecovery = null;

    if (enable2fa && (!secret || reset2fa)) {
      secret = Otp.generateSecret();
      const rc = Otp.generateRecoveryCodes(8);
      recoveryHashes = JSON.stringify(rc.hashes);
      newlyGeneratedRecovery = rc.codes;
    }

    const passwordHash =
      options.password !== undefined && options.password !== null && options.password !== true
        ? await Hash.make(String(options.password))
        : existing.password;

    if (existing) {
      await AdminModel.update(existing.id, {
        password: passwordHash,
        role,
        otp_enabled: enable2fa,
        ...(enable2fa && secret ? { otp_secret: secret, otp_recovery_codes: recoveryHashes } : {}),
        ...(reset2fa ? { otp_last_step: null } : {}),
      });
      adminRecord = await AdminModel.find(existing.id);
      log(colors.green(`\n[OK] Administrador actualizado: ${email} (rol: ${role}, 2FA: ${enable2fa ? "activo" : "inactivo"})`));
    } else {
      const id = await AdminModel.create({
        email,
        password: passwordHash,
        role,
        otp_enabled: enable2fa,
        otp_secret: enable2fa ? secret : null,
        otp_recovery_codes: enable2fa ? recoveryHashes : null,
        otp_last_step: null,
      });
      adminRecord = await AdminModel.find(id);
      log(colors.green(`\n[OK] Administrador creado: ${email} (rol: ${role}, 2FA: ${enable2fa ? "activo" : "inactivo"})`));
    }

    if (enable2fa && secret) {
      const uri = Otp.keyUri({ secret, account: email, issuer });
      otpResult = {
        enabled: true,
        secret,
        uri,
        recoveryCodes: newlyGeneratedRecovery,
      };
      if (newlyGeneratedRecovery) {
        log(colors.bold.cyan("\nEscanea este código QR con Google Authenticator / Authy:\n"));
        log(Otp.toTerminal(uri));
        log(colors.white(`\n  Secreto manual (Base32): ${colors.bold.yellow(secret)}`));
        log(colors.gray(`  URI: ${uri}`));
        log(colors.bold.yellow("\n  Códigos de recuperación (guárdalos, se muestran una sola vez):"));
        log(colors.white(`  ${newlyGeneratedRecovery.join("   ")}`));
      }
    } else {
      otpResult = { enabled: false };
    }
  } else {
    log(colors.yellow("\n[TIP] Crea tu primer usuario administrador con 2FA activado por defecto:"));
    log(colors.white('  npx seip admin --user "admin@example.com" --password "tu-clave-segura"\n'));
  }

  // --user-only (VPS) has no sources to check: only the admin user is created there.
  const proxy = scaffold ? ensureAdminProxy(cwd, appDir) : { status: "skipped", file: null };
  if (proxy.cookieKey === "auth") {
    log(
      colors.yellow(
        '\n[WARN] admin.config.js usa la cookie "auth", la misma que /dashboard: una sesión de admin se trataría como la del usuario con el mismo id. Actualiza con `npx seip admin --force` (cookie "admin_auth" + scope "admin").'
      )
    );
  }
  if (proxy.status === "skipped") {
    // nothing to report
  } else if (proxy.status === "patched") {
    log(colors.green(`  [OK] ${proxy.file}: /admin usa ahora su propia sesión (cookie "${proxy.cookieKey}", scope "admin").`));
  } else if (proxy.status === "mismatch") {
    log(
      colors.yellow(
        `\n[WARN] ${proxy.file} protege /admin con otra cookie. Usa cookieKey: "${proxy.cookieKey}"${
          proxy.scope ? `, scope: "${proxy.scope}"` : ""
        } (igual que admin.config.js) o el login de /admin no funcionará.`
      )
    );
  } else if (proxy.status !== "ok") {
    log(colors.bold(`\nProtege /admin en tu proxy.js (Next.js 16)${proxy.file ? ` (${proxy.file} aún no lo hace)` : ""}:`));
    log(
      colors.gray(`
  import { Auth } from "@seip/nextjs/auth";
  export async function proxy(request) {
    return Auth.handleProxy(request, {
      guestOnlyRoutes: ["/admin/login"],
      roleRoutes: {
        "/admin": ["superadmin", "admin", "viewer"],
        "/api/admin/*": ["superadmin", "admin", "viewer"],
      },
      redirectToLogin: "/admin/login",
      redirectToDashboard: "/admin",
      redirectToForbidden: "/admin/login",
      cookieKey: "${proxy.cookieKey}",${proxy.scope ? `\n      scope: "${proxy.scope}",` : ""}
    });
  }
`)
    );
  }

  return {
    appDir,
    modelsDir,
    uiDir,
    copied,
    skipped,
    backedUp,
    proxy,
    ui,
    admin: adminRecord,
    otp: otpResult,
  };
}

export default setupAdmin;
