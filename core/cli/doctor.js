import fs from "node:fs";
import { bootstrapMaterialOutdated, installedBootstrapMaterialVersion, MIN_BOOTSTRAP_MATERIAL, BOOTSTRAP_MATERIAL_SPEC, missingFontPackages } from "./ui.js";
import fsp from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import colors from "../util/colors.js";
import { database } from "../database.js";
import Cache from "../cache.js";
import Logger from "../logger.js";
import Backup from "../backup.js";

const execFileAsync = promisify(execFile);

const WEAK_SECRETS = new Set([
  "secret",
  "changeme",
  "change-me",
  "dev-secret",
  "default-secret",
  "123456",
  "password",
]);

function checkWritableDir(dirPath) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    fs.accessSync(dirPath, fs.constants.W_OK);
    return { ok: true, path: dirPath };
  } catch (err) {
    return { ok: false, path: dirPath, error: err.message };
  }
}

export async function runDoctor(options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const log = options.silent ? () => {} : console.log;
  const dbInstance = options.db || database;

  const checks = [];
  const errors = [];
  const warnings = [];

  const record = (name, status, message, meta = undefined) => {
    checks.push({ name, status, message, ...(meta ? { meta } : {}) });
    if (status === "error") errors.push(`${name}: ${message}`);
    else if (status === "warn") warnings.push(`${name}: ${message}`);
  };

  // 1. Node.js version & node:sqlite
  const nodeVer = process.versions.node || "0.0.0";
  const major = Number(nodeVer.split(".")[0]) || 0;
  let hasNodeSqlite = false;
  try {
    await import("node:sqlite");
    hasNodeSqlite = true;
  } catch {
    hasNodeSqlite = false;
  }
  if (major >= 22 && hasNodeSqlite) {
    record("node", "ok", `Node.js v${nodeVer} (node:sqlite nativo disponible)`);
  } else if (major >= 20) {
    record("node", "warn", `Node.js v${nodeVer} (sin node:sqlite nativo; usa Postgres/MySQL o better-sqlite3)`);
  } else {
    record("node", "error", `Node.js v${nodeVer} es antiguo; se recomienda Node >= 20`);
  }

  // 2. Environment & JWT_SECRET
  const envExists = fs.existsSync(path.join(cwd, ".env")) || fs.existsSync(path.join(cwd, ".env.local"));
  const jwtSecret = process.env.JWT_SECRET || "";
  if (!jwtSecret) {
    record("jwt_secret", "error", "Falta JWT_SECRET en el entorno" + (envExists ? " (.env encontrado)" : " (.env no encontrado)"));
  } else if (jwtSecret.length < 24 || WEAK_SECRETS.has(jwtSecret.toLowerCase())) {
    record("jwt_secret", "warn", `JWT_SECRET débil (${jwtSecret.length} chars); usa >= 32 caracteres aleatorios`);
  } else {
    record("jwt_secret", "ok", `JWT_SECRET configurado (${jwtSecret.length} caracteres)`);
  }

  // 3. Database connectivity
  const dbStart = Date.now();
  try {
    await dbInstance.init();
    await dbInstance.query("SELECT 1 AS ok");
    record("database", "ok", `Conexión ${dbInstance.type} activa (${Date.now() - dbStart} ms)`);
  } catch (err) {
    record("database", "error", `No se pudo conectar a ${dbInstance.type}: ${err.message}`);
  }

  // 4. Cache & Prefix
  const ping = await Cache.ping();
  if (ping.ok) {
    record("cache", "ok", `Driver ${ping.driver} · prefijo '${ping.prefix}' (${ping.latencyMs} ms)`);
  } else {
    record("cache", "error", `Cache ${ping.driver} ('${ping.prefix}') falló: ${ping.error || "unreachable"}`);
  }

  // 5. UI theme.css & Bootstrap Material
  const themeCandidates = [
    path.join(cwd, "src", "ui", "theme.css"),
    path.join(cwd, "ui", "theme.css"),
  ];
  const foundTheme = themeCandidates.find((p) => fs.existsSync(p));
  let hasBootstrap = false;
  let hasBootstrapMaterial = false;
  let missingFonts = [];
  try {
    const pkgRaw = fs.readFileSync(path.join(cwd, "package.json"), "utf8");
    const pkgJson = JSON.parse(pkgRaw);
    const allDeps = { ...pkgJson.dependencies, ...pkgJson.devDependencies };
    hasBootstrap = Boolean(allDeps.bootstrap);
    hasBootstrapMaterial = Boolean(allDeps["@seip/bootstrap-material"]);
    missingFonts = missingFontPackages(allDeps);
  } catch {
    // ignore missing package.json
  }
  if (foundTheme) {
    const missingPkgs = [
      !hasBootstrap ? "bootstrap" : null,
      !hasBootstrapMaterial ? "@seip/bootstrap-material" : null,
    ].filter(Boolean);
    const mdlVersion = installedBootstrapMaterialVersion(cwd);
    if (missingPkgs.length > 0) {
      record(
        "ui_theme",
        "warn",
        `Tema UI encontrado (${path.relative(cwd, foundTheme).split(path.sep).join("/")}), pero faltan: ${missingPkgs.join(", ")}`
      );
    } else if (bootstrapMaterialOutdated(cwd)) {
      record(
        "ui_theme",
        "warn",
        `@seip/bootstrap-material ${mdlVersion} es anterior a ${MIN_BOOTSTRAP_MATERIAL} (faltan botones tonal/outlined): npm install ${BOOTSTRAP_MATERIAL_SPEC}`
      );
    } else {
      record("ui_theme", "ok", `Bootstrap 5 + @seip/bootstrap-material y ${path.relative(cwd, foundTheme).split(path.sep).join("/")} listos`);
    }
    if (missingFonts.length > 0) {
      record(
        "ui_fonts",
        "warn",
        `Faltan las fuentes Material locales (Roboto / Material Icons): npm install ${missingFonts.join(" ")} e impórtalas al inicio de globals.css`
      );
    }
  } else {
    record("ui_theme", "warn", "No se detectó ui/theme.css (ejecuta `npx seip make:ui` o `npx seip init`)");
  }

  // 6. Proxy file (Next.js 16)
  const proxyCandidates = [
    path.join(cwd, "src", "proxy.ts"),
    path.join(cwd, "src", "proxy.js"),
    path.join(cwd, "proxy.ts"),
    path.join(cwd, "proxy.js"),
  ];
  const foundProxy = proxyCandidates.find((p) => fs.existsSync(p));
  if (foundProxy) {
    record("proxy", "ok", `Proxy encontrado (${path.relative(cwd, foundProxy).split(path.sep).join("/")})`);
  } else {
    record("proxy", "warn", "No se encontró proxy.js/proxy.ts (opcional, creado automáticamente con `make:auth`)");
  }

  // 7. Writable directories (database/ & logs/)
  const dbDirRes = checkWritableDir(path.dirname(Backup.getBackupDir()));
  const logsDirRes = checkWritableDir(Logger.getLogDir());
  if (dbDirRes.ok && logsDirRes.ok) {
    record("storage", "ok", "Directorios database/ y logs/ escribibles");
  } else {
    const failed = [!dbDirRes.ok ? dbDirRes.path : null, !logsDirRes.ok ? logsDirRes.path : null]
      .filter(Boolean)
      .join(", ");
    record("storage", "error", `Sin permisos de escritura en: ${failed}`);
  }

  // 8. Go toolchain check when go.mod or goRoutes exist
  const hasGoMod = fs.existsSync(path.join(cwd, "go.mod"));
  let usesGoRoutes = false;
  for (const cfg of ["next.config.mjs", "next.config.ts", "next.config.js"]) {
    const p = path.join(cwd, cfg);
    if (fs.existsSync(p)) {
      const txt = fs.readFileSync(p, "utf8");
      if (/goRoutes/.test(txt)) usesGoRoutes = true;
    }
  }
  if (hasGoMod || usesGoRoutes) {
    try {
      const { stdout } = await execFileAsync("go", ["version"]);
      record("go", "ok", stdout.trim());
    } catch {
      record("go", "warn", "Proyecto usa goRoutes/go.mod pero el binario `go` no está en PATH");
    }
  }

  if (options.json) {
    return { ok: errors.length === 0, checks, errors, warnings };
  }

  log(colors.bold.cyan("\n[SEIP DOCTOR] Diagnóstico del proyecto\n"));
  for (const c of checks) {
    const badge =
      c.status === "ok"
        ? colors.green("  [OK]   ")
        : c.status === "warn"
        ? colors.yellow("  [WARN] ")
        : colors.red("  [ERR]  ");
    log(`${badge}${colors.bold(c.name.padEnd(12))} ${colors.gray(c.message)}`);
  }
  log("");

  if (errors.length === 0) {
    log(colors.bold.green(`Diagnóstico completado (${warnings.length} advertencia(s)).`));
  } else {
    log(colors.bold.red(`Diagnóstico encontró ${errors.length} error(es) crítico(s) y ${warnings.length} advertencia(s).`));
  }
  log("");

  return {
    ok: errors.length === 0,
    checks,
    errors,
    warnings,
  };
}

export default runDoctor;
