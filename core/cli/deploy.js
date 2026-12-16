import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import colors from "../util/colors.js";
import { parseEnv, buildEcosystemContent } from "./ecosystem.js";
import { buildNginxConfig } from "./nginx.js";

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function sanitizeVersion(raw) {
  const cleaned = String(raw || "0.0.1")
    .trim()
    .replace(/^v(?=\d)/i, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^\.+|\.+$/g, "")
    .replace(/\.{2,}/g, ".");
  if (!cleaned || cleaned === "." || cleaned === "..") {
    return "0.0.1";
  }
  return cleaned;
}

export function sanitizeAppName(raw) {
  return String(raw || "next-app")
    .trim()
    .toLowerCase()
    .replace(/^@/, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "next-app";
}

function shellQuote(val) {
  return `'${String(val ?? "").replace(/'/g, "'\\''")}'`;
}

function copyFiltered(src, dest, excludeRel = []) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, {
    recursive: true,
    dereference: true,
    filter: (itemPath) => {
      const rel = path.relative(src, itemPath).split(path.sep).join("/");
      if (!rel) return true;
      for (const ex of excludeRel) {
        if (rel === ex || rel.startsWith(`${ex}/`)) return false;
      }
      if (/(?:^|\/)\.env(?:\..+)?\.local$/i.test(rel)) return false;
      if (/\.(?:db-wal|db-shm)$/i.test(rel)) return false;
      return true;
    },
  });
}

/**
 * Generates the POSIX shell script executed on the VPS over SSH.
 * Uses strict LF line endings so Windows-generated scripts execute cleanly on Linux.
 */
export function buildRemoteDeployScript({
  appName,
  version,
  remoteDir,
  archiveName,
  mode,
  domain,
  useNginx,
  nginxMode = "ask", // "ask" | "update" | "keep" | "edit"
  useCertbot,
  certbotDomains,
  runNpmInstall = true,
  startPm2 = true,
}) {
  const safeRemoteDir = String(remoteDir || `/var/www/${appName}`).replace(/\/+$/, "");
  const lines = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    "",
    `APP_NAME=${shellQuote(appName)}`,
    `VERSION=${shellQuote(version)}`,
    `REMOTE_DIR=${shellQuote(safeRemoteDir)}`,
    `ARCHIVE_PATH=${shellQuote(`/tmp/${archiveName}`)}`,
    `BUILD_MODE=${shellQuote(mode)}`,
    `DOMAIN=${shellQuote(domain || "example.com")}`,
    `USE_NGINX=${useNginx ? "1" : "0"}`,
    `NGINX_MODE=${shellQuote(nginxMode)}`,
    `USE_CERTBOT=${useCertbot ? "1" : "0"}`,
    `CERTBOT_DOMAINS=${shellQuote(certbotDomains || `-d ${domain || "example.com"}`)}`,
    `RUN_NPM_INSTALL=${runNpmInstall ? "1" : "0"}`,
    `START_PM2=${startPm2 ? "1" : "0"}`,
    "",
    'echo "============================================================="',
    'echo " @seip/nextjs VPS Deploy: $APP_NAME v$VERSION -> $REMOTE_DIR"',
    'echo "============================================================="',
    "",
    "SUDO=''",
    'if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then',
    "  SUDO='sudo'",
    "fi",
    "",
    "# 1. Prepare target directory (/var/www/<app>)",
    'if [ ! -d "$REMOTE_DIR" ]; then',
    '  mkdir -p "$REMOTE_DIR" 2>/dev/null || $SUDO mkdir -p "$REMOTE_DIR"',
    '  if [ -n "$SUDO" ]; then',
    '    $SUDO chown -R "$(id -un):$(id -gn)" "$REMOTE_DIR"',
    "  fi",
    "fi",
    "",
    "# 2. Preserve persistent production files before extracting new version",
    'PRESERVE_DIR="$(mktemp -d)"',
    'cleanup() { rm -rf "$PRESERVE_DIR" "$ARCHIVE_PATH"; }',
    "trap cleanup EXIT",
    "",
    'for item in .env .env.local .env.production .env.production.local database logs; do',
    '  if [ -e "$REMOTE_DIR/$item" ]; then',
    '    cp -a "$REMOTE_DIR/$item" "$PRESERVE_DIR/$item"',
    "  fi",
    "done",
    'if [ -d "$REMOTE_DIR/public/uploads" ]; then',
    '  mkdir -p "$PRESERVE_DIR/public"',
    '  cp -a "$REMOTE_DIR/public/uploads" "$PRESERVE_DIR/public/uploads"',
    "fi",
    "",
    "# 3. Extract uploaded package directly into $REMOTE_DIR",
    'echo "[1/5] Extrayendo paquete en $REMOTE_DIR..."',
    'rm -rf "$REMOTE_DIR/.next"',
    'tar -xzf "$ARCHIVE_PATH" -C "$REMOTE_DIR"',
    "",
    "# Restore persistent production data (never overwrite existing .env / DB / uploads)",
    'for item in .env .env.local .env.production .env.production.local database logs; do',
    '  if [ -e "$PRESERVE_DIR/$item" ]; then',
    '    rm -rf "$REMOTE_DIR/$item"',
    '    cp -a "$PRESERVE_DIR/$item" "$REMOTE_DIR/$item"',
    "  fi",
    "done",
    'if [ -d "$PRESERVE_DIR/public/uploads" ]; then',
    '  mkdir -p "$REMOTE_DIR/public"',
    '  rm -rf "$REMOTE_DIR/public/uploads"',
    '  cp -a "$PRESERVE_DIR/public/uploads" "$REMOTE_DIR/public/uploads"',
    "fi",
    'mkdir -p "$REMOTE_DIR/logs" "$REMOTE_DIR/database" "$REMOTE_DIR/public"',
    "",
    'cd "$REMOTE_DIR"',
    "",
    "# 4. Verify Node.js & install dependencies if needed",
    'echo "[2/5] Verificando Node.js y dependencias..."',
    "if ! command -v node >/dev/null 2>&1; then",
    '  echo "[ERROR] Node.js no está instalado en la VPS. Instala Node >= 22 primero." >&2',
    "  exit 1",
    "fi",
    'echo "  Node: $(node -v)"',
    'if [ "$RUN_NPM_INSTALL" = "1" ] && [ -f "$REMOTE_DIR/package.json" ]; then',
    '  if [ "$BUILD_MODE" = "standard" ] || [ ! -d "$REMOTE_DIR/node_modules" ]; then',
    '    echo "  Ejecutando npm install --omit=dev..."',
    "    npm install --omit=dev",
    "  else",
    '    echo "  Build standalone detectado (node_modules incluido), omitiendo npm install completo."',
    "  fi",
    "fi",
    "",
    "# 5. Verify PM2 & start/reload ecosystem.config.cjs",
    'if [ "$START_PM2" = "1" ]; then',
    '  echo "[3/5] Verificando PM2..."',
    "  if ! command -v pm2 >/dev/null 2>&1; then",
    '    echo "  PM2 no encontrado. Instalando pm2 globalmente..."',
    "    npm install -g pm2 || $SUDO npm install -g pm2",
    "  fi",
    '  echo "  PM2: $(pm2 -v)"',
    '  pm2 ping >/dev/null 2>&1 || true',
    '  if pm2 describe "$APP_NAME" >/dev/null 2>&1; then',
    '    echo "  Recargando proceso existente en PM2..."',
    '    pm2 startOrReload "$REMOTE_DIR/ecosystem.config.cjs" --update-env',
    "  else",
    '    echo "  Iniciando proceso en PM2..."',
    '    pm2 start "$REMOTE_DIR/ecosystem.config.cjs"',
    "  fi",
    "  pm2 save || true",
    "else",
    '  echo "[3/5] Inicio de PM2 omitido por configuración."',
    "fi",
    "",
    "# 6. Optional Nginx setup (handles existing site file cleanly)",
    'if [ "$USE_NGINX" = "1" ]; then',
    '  echo "[4/5] Configurando Nginx para $DOMAIN..."',
    "  if ! command -v nginx >/dev/null 2>&1; then",
    '    echo "[WARN] Nginx no está instalado en esta VPS. Archivo guardado en $REMOTE_DIR/nginx.conf"',
    "  else",
    '    SITE_AVAIL="/etc/nginx/sites-available/$DOMAIN"',
    '    SITE_ENABLED="/etc/nginx/sites-enabled/$DOMAIN"',
    '    ACTION="$NGINX_MODE"',
    '    if [ -f "$SITE_AVAIL" ]; then',
    '      echo "  [INFO] Ya existe $SITE_AVAIL en la VPS."',
    '      if [ "$ACTION" = "ask" ] && [ -t 0 ]; then',
    '        echo "  Elige acción para Nginx:"',
    '        echo "    1) Mantener el archivo existente y solo recargar (keep)"',
    '        echo "    2) Reemplazar con el nuevo nginx.conf haciendo backup .bak (update)"',
    '        echo "    3) Abrir y editar el archivo existente con editor (edit)"',
    '        read -r -p "  Opción [1/2/3] (default 1): " CHOICE',
    '        case "$CHOICE" in',
    '          2|update) ACTION="update" ;;',
    '          3|edit) ACTION="edit" ;;',
    '          *) ACTION="keep" ;;',
    "        esac",
    "      fi",
    '      if [ "$ACTION" = "update" ]; then',
    '        BACKUP="${SITE_AVAIL}.bak.$(date +%Y%m%d%H%M%S)"',
    '        $SUDO cp "$SITE_AVAIL" "$BACKUP"',
    '        $SUDO cp "$REMOTE_DIR/nginx.conf" "$SITE_AVAIL"',
    '        echo "  Backup guardado en $BACKUP"',
    '        if ! $SUDO nginx -t; then',
    '          echo "[ERROR] nginx -t falló. Restaurando backup..." >&2',
    '          $SUDO cp "$BACKUP" "$SITE_AVAIL"',
    "          exit 1",
    "        fi",
    '      elif [ "$ACTION" = "edit" ]; then',
    '        $SUDO "${EDITOR:-nano}" "$SITE_AVAIL"',
    '        $SUDO nginx -t',
    "      else",
    '        echo "  Manteniendo configuración Nginx existente."',
    '        $SUDO nginx -t',
    "      fi",
    "    else",
    '      $SUDO cp "$REMOTE_DIR/nginx.conf" "$SITE_AVAIL"',
    '      $SUDO ln -sf "$SITE_AVAIL" "$SITE_ENABLED"',
    '      $SUDO nginx -t',
    "    fi",
    '    if [ ! -L "$SITE_ENABLED" ] && [ ! -f "$SITE_ENABLED" ]; then',
    '      $SUDO ln -sf "$SITE_AVAIL" "$SITE_ENABLED"',
    "    fi",
    '    $SUDO systemctl reload nginx 2>/dev/null || $SUDO service nginx reload 2>/dev/null || $SUDO nginx -s reload',
    '    echo "  [OK] Nginx validado y recargado."',
    "  fi",
    "else",
    '  echo "[4/5] Configuración de Nginx omitida (nginx.conf disponible en $REMOTE_DIR/nginx.conf)."',
    "fi",
    "",
    "# 7. Optional Certbot SSL",
    'if [ "$USE_CERTBOT" = "1" ]; then',
    '  echo "[5/5] Ejecutando Certbot SSL para $DOMAIN..."',
    "  if command -v certbot >/dev/null 2>&1; then",
    "    # shellcheck disable=SC2086",
    "    $SUDO certbot --nginx $CERTBOT_DOMAINS",
    "  else",
    '    echo "[WARN] certbot no está instalado. Instálalo con: sudo apt install certbot python3-certbot-nginx"',
    "  fi",
    "else",
    '  echo "[5/5] Certbot omitido."',
    "fi",
    "",
    'echo "[OK] Despliegue de $APP_NAME v$VERSION completado en $REMOTE_DIR"',
    "",
  ];
  return lines.join("\n");
}

/**
 * Packages the Next.js project into `deploy/<version>/` (plus `deploy/<version>.tar.gz`)
 * with standalone/standard build files, `public/`, `ecosystem.config.cjs`, `nginx.conf`,
 * `deploy-manifest.json`, and `remote-deploy.sh`.
 */
export function packDeployRelease(options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const log = options.silent ? () => {} : console.log;
  const env = parseEnv(path.join(cwd, ".env"));
  const pkg = readJson(path.join(cwd, "package.json")) || {};

  const appName = sanitizeAppName(options.appName || env.PM2_APP_NAME || env.APP_NAME || pkg.name || path.basename(cwd));
  const version = sanitizeVersion(options.version || pkg.version || env.VERSION || "0.0.1");
  const port = String(options.port || env.PORT || "3000");
  // Next.js bind host inside the VPS (always 127.0.0.1 behind Nginx unless explicitly overridden via bindHost / env.HOST;
  // never reuse the SSH target `options.host`).
  const host = String(options.bindHost || env.HOST || "127.0.0.1");
  const remoteDir = String(options.remoteDir || `/var/www/${appName}`).replace(/\\/g, "/").replace(/\/+$/, "");

  let domain = options.domain;
  if (!domain && env.APP_URL) {
    try {
      domain = new URL(env.APP_URL.includes("://") ? env.APP_URL : `http://${env.APP_URL}`).hostname;
    } catch {
      domain = env.APP_URL.replace(/^https?:\/\//, "").split("/")[0].split(":")[0];
    }
  }
  domain = domain || `${appName}.example.com`;

  const deployRoot = path.join(cwd, "deploy");
  const versionDir = path.join(deployRoot, version);

  // Run build if requested or .next is missing (unless skipBuild)
  const nextDir = path.join(cwd, ".next");
  if ((options.build || !fs.existsSync(nextDir)) && !options.skipBuild) {
    if (pkg.scripts?.build) {
      log(colors.cyan("[DEPLOY] Ejecutando `npm run build`..."));
      const buildCmd = process.platform === "win32" ? "npm.cmd" : "npm";
      const res = spawnSync(buildCmd, ["run", "build"], { cwd, stdio: options.silent ? "pipe" : "inherit" });
      if (res.status !== 0) {
        throw new Error("[DEPLOY ERROR] `npm run build` falló. Corrige los errores antes de empaquetar.");
      }
    }
  }

  const standaloneDir = path.join(cwd, ".next", "standalone");
  const hasStandalone = fs.existsSync(path.join(standaloneDir, "server.js"));
  const mode = hasStandalone ? "standalone" : "standard";

  fs.rmSync(versionDir, { recursive: true, force: true });
  fs.mkdirSync(versionDir, { recursive: true });

  if (hasStandalone) {
    copyFiltered(standaloneDir, versionDir, ["database", "logs", "deploy"]);
    const staticSrc = path.join(cwd, ".next", "static");
    if (fs.existsSync(staticSrc)) {
      copyFiltered(staticSrc, path.join(versionDir, ".next", "static"));
    }
  } else {
    if (fs.existsSync(nextDir)) {
      copyFiltered(nextDir, path.join(versionDir, ".next"), ["cache", "standalone"]);
    }
    for (const file of ["package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "next.config.mjs", "next.config.ts", "next.config.js"]) {
      const full = path.join(cwd, file);
      if (fs.existsSync(full)) {
        fs.copyFileSync(full, path.join(versionDir, file));
      }
    }
  }

  // Always include public/ (excluding runtime uploads unless explicitly requested)
  const publicSrc = path.join(cwd, "public");
  if (fs.existsSync(publicSrc)) {
    copyFiltered(publicSrc, path.join(versionDir, "public"), options.includeUploads ? [] : ["uploads"]);
  } else {
    fs.mkdirSync(path.join(versionDir, "public"), { recursive: true });
  }

  // Copy optional standalone WebSocket worker
  const wsCandidates = ["server/ws.js", "ws.js", "server/websocket.js"];
  const wsFile = wsCandidates.find((f) => fs.existsSync(path.join(cwd, f)));
  const withWs = Boolean(options.withWs || wsFile || env.WS_PORT);
  if (wsFile) {
    const destWs = path.join(versionDir, wsFile);
    fs.mkdirSync(path.dirname(destWs), { recursive: true });
    fs.copyFileSync(path.join(cwd, wsFile), destWs);
  }

  // Copy .env.example and optionally .env
  if (fs.existsSync(path.join(cwd, ".env.example"))) {
    fs.copyFileSync(path.join(cwd, ".env.example"), path.join(versionDir, ".env.example"));
  }
  if (options.includeEnv) {
    const envSrc = fs.existsSync(path.join(cwd, ".env.production"))
      ? path.join(cwd, ".env.production")
      : path.join(cwd, ".env");
    if (fs.existsSync(envSrc)) {
      fs.copyFileSync(envSrc, path.join(versionDir, ".env"));
    }
  }

  // Generate ecosystem.config.cjs inside deploy/<version>/
  const ecosystemContent = buildEcosystemContent({
    appName,
    port,
    host,
    maxMemory: env.PM2_MAX_MEMORY || "1G",
    hasStandalone,
    standalonePath: "server.js",
    withWs,
    wsFile: wsFile || "server/ws.js",
    wsPort: env.WS_PORT || "3001",
  });
  fs.writeFileSync(path.join(versionDir, "ecosystem.config.cjs"), ecosystemContent, "utf8");

  // Generate nginx.conf inside deploy/<version>/ pointing to remoteDir/public
  const nginxBuilt = buildNginxConfig({
    domain,
    port: Number(port),
    projectRoot: remoteDir,
    withWs,
    wsPort: Number(env.WS_PORT || 3001),
    wsPath: env.WS_PATH || "/ws",
    withSsl: Boolean(options.ssl),
    includeWww: options.www !== undefined ? Boolean(options.www) : undefined,
  });
  fs.writeFileSync(path.join(versionDir, "nginx.conf"), nginxBuilt.nginxConf, "utf8");

  // Write manifest
  const manifest = {
    appName,
    version,
    mode,
    port: Number(port),
    host,
    domain: nginxBuilt.domain,
    remoteDir,
    publicRoot: nginxBuilt.publicRoot,
    withWs,
    createdAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(versionDir, "deploy-manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

  // Create tarball deploy/<version>.tar.gz using system tar (built into Windows 10/11, Linux, macOS)
  const archiveName = `${appName}-${version}.tar.gz`;
  const archivePath = path.join(deployRoot, archiveName);
  let archiveCreated = false;
  if (options.archive !== false) {
    fs.rmSync(archivePath, { force: true });
    const tarRes = spawnSync("tar", ["-czf", archivePath, "-C", versionDir, "."], {
      cwd,
      stdio: "pipe",
    });
    archiveCreated = tarRes.status === 0 && fs.existsSync(archivePath);
  }

  log(colors.bold.green(`\n[OK] Paquete de deploy creado en ./deploy/${version}/`));
  log(colors.gray(`  Modo: ${mode} · App: ${appName} · Puerto: ${port} · Destino VPS: ${remoteDir}`));
  log(colors.gray(`  Archivos generados: ecosystem.config.cjs, nginx.conf, deploy-manifest.json${archiveCreated ? `, ../${archiveName}` : ""}`));

  return {
    appName,
    version,
    mode,
    port,
    domain: nginxBuilt.domain,
    certbotDomains: nginxBuilt.certbotDomains,
    remoteDir,
    deployRoot,
    versionDir,
    archiveName,
    archivePath: archiveCreated ? archivePath : null,
    manifest,
  };
}

function loadDeployConfig(cwd) {
  return readJson(path.join(cwd, ".seip-deploy.json")) || {};
}

function saveDeployConfig(cwd, cfg) {
  const safeCfg = {
    user: cfg.user,
    host: cfg.host,
    sshPort: cfg.sshPort,
    remoteDir: cfg.remoteDir,
    domain: cfg.domain,
    keyPath: cfg.keyPath || "",
    useNginx: Boolean(cfg.useNginx),
    useCertbot: Boolean(cfg.useCertbot),
  };
  fs.writeFileSync(path.join(cwd, ".seip-deploy.json"), JSON.stringify(safeCfg, null, 2) + "\n", "utf8");
}

function buildSshCommonArgs({ sshPort, keyPath, strictHostKey = "accept-new" }) {
  const args = ["-o", `StrictHostKeyChecking=${strictHostKey}`];
  if (keyPath) args.push("-i", keyPath);
  if (sshPort && String(sshPort) !== "22") args.push("-p", String(sshPort));
  return args;
}

function buildScpCommonArgs({ sshPort, keyPath, strictHostKey = "accept-new" }) {
  const args = ["-o", `StrictHostKeyChecking=${strictHostKey}`];
  if (keyPath) args.push("-i", keyPath);
  if (sshPort && String(sshPort) !== "22") args.push("-P", String(sshPort));
  return args;
}

/**
 * Interactive / flag-driven VPS Deploy CLI:
 * 1. Packages `deploy/<version>/` (+ `.tar.gz`, `ecosystem.config.cjs`, `nginx.conf`).
 * 2. Optionally uploads via `scp` and deploys via `ssh` to `/var/www/<app>` (PM2 + Nginx + Certbot).
 */
export async function runDeploy(options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const log = options.silent ? () => {} : console.log;
  const saved = loadDeployConfig(cwd);
  const env = parseEnv(path.join(cwd, ".env"));
  const pkg = readJson(path.join(cwd, "package.json")) || {};
  const defaultAppName = sanitizeAppName(options.appName || env.PM2_APP_NAME || env.APP_NAME || pkg.name || path.basename(cwd));

  const interactive = !options.yes && !options.nonInteractive && Boolean(input.isTTY && output.isTTY);
  let rl = null;
  const ask = async (question, fallback = "") => {
    if (!interactive) return fallback;
    if (!rl) rl = readline.createInterface({ input, output });
    const suffix = fallback !== "" ? ` [${fallback}]` : "";
    const ans = (await rl.question(`${question}${suffix}: `)).trim();
    return ans === "" ? fallback : ans;
  };
  const askYesNo = async (question, defaultYes = true) => {
    if (!interactive) return defaultYes;
    const hint = defaultYes ? "S/n" : "s/N";
    const ans = (await ask(`${question} (${hint})`, defaultYes ? "s" : "n")).toLowerCase();
    return ans === "s" || ans === "si" || ans === "sí" || ans === "y" || ans === "yes";
  };

  try {
    const versionDefault = sanitizeVersion(options.version || pkg.version || env.VERSION || "0.0.1");
    const version = options.version ? sanitizeVersion(options.version) : sanitizeVersion(await ask("Versión del deploy", versionDefault));

    const remoteDirDefault = options.remoteDir || saved.remoteDir || `/var/www/${defaultAppName}`;
    const remoteDir = options.remoteDir || (await ask("Carpeta destino en la VPS", remoteDirDefault));

    const domainDefault = options.domain || saved.domain || (env.APP_URL ? env.APP_URL.replace(/^https?:\/\//, "").split("/")[0].split(":")[0] : `${defaultAppName}.example.com`);
    const domain = options.domain || (await ask("Dominio (para nginx.conf / Certbot)", domainDefault));

    const includeEnv =
      options.includeEnv !== undefined
        ? Boolean(options.includeEnv)
        : interactive
          ? await askYesNo("¿Incluir tu archivo .env local en el paquete? (en la VPS nunca pisa un .env existente)", false)
          : false;

    const packed = packDeployRelease({
      ...options,
      cwd,
      version,
      remoteDir,
      domain,
      includeEnv,
    });

    const shouldUpload = options.packOnly
      ? false
      : options.upload || (options.host && options.user)
        ? true
        : await askYesNo("\n¿Subir y desplegar ahora en la VPS por SSH/SCP?", true);

    if (!shouldUpload) {
      log(colors.cyan(`\n[INFO] Paquete listo en deploy/${packed.version}/. Puedes subirlo manualmente o volver a ejecutar \`npx seip deploy --upload\`.\n`));
      return { packed, uploaded: false };
    }

    if (!packed.archivePath) {
      throw new Error("[DEPLOY ERROR] No se pudo generar el archivo .tar.gz (verifica que el comando `tar` esté disponible).");
    }

    const sshUser = options.user || (await ask("Usuario SSH de la VPS", saved.user || "root"));
    const sshHost = options.host || (await ask("IP o dominio SSH de la VPS", saved.host || ""));
    if (!sshHost) {
      throw new Error("[DEPLOY ERROR] Debes indicar la IP o hostname de la VPS (--host).");
    }
    const sshPort = String(options.sshPort || (await ask("Puerto SSH", String(saved.sshPort || 22))));
    const keyPath =
      options.keyPath !== undefined
        ? options.keyPath
        : await ask("Ruta a llave SSH privada (Enter para usar contraseña interactiva)", saved.keyPath || "");

    const useNginx =
      options.nginx !== undefined
        ? Boolean(options.nginx)
        : await askYesNo("¿Configurar y recargar Nginx en la VPS?", saved.useNginx ?? true);

    let nginxMode = options.nginxMode || "ask";
    if (useNginx && !options.nginxMode && interactive) {
      const modeChoice = await ask(
        "Si /etc/nginx/sites-available/" + packed.domain + " ya existe: [ask/keep/update/edit]",
        "ask"
      );
      if (["ask", "keep", "update", "edit"].includes(modeChoice.toLowerCase())) {
        nginxMode = modeChoice.toLowerCase();
      }
    }

    const useCertbot =
      options.certbot !== undefined
        ? Boolean(options.certbot)
        : useNginx
          ? await askYesNo("¿Configurar SSL gratis con Certbot (--nginx)?", saved.useCertbot ?? false)
          : false;

    const remoteScript = buildRemoteDeployScript({
      appName: packed.appName,
      version: packed.version,
      remoteDir: packed.remoteDir,
      archiveName: packed.archiveName,
      mode: packed.mode,
      domain: packed.domain,
      useNginx,
      nginxMode,
      useCertbot,
      certbotDomains: packed.certbotDomains,
      runNpmInstall: options.npmInstall !== false,
      startPm2: options.pm2 !== false,
    });

    const remoteScriptLocalPath = path.join(packed.versionDir, "remote-deploy.sh");
    fs.writeFileSync(remoteScriptLocalPath, remoteScript, "utf8");

    if (options.saveConfig !== false) {
      saveDeployConfig(cwd, {
        user: sshUser,
        host: sshHost,
        sshPort,
        remoteDir: packed.remoteDir,
        domain: packed.domain,
        keyPath,
        useNginx,
        useCertbot,
      });
    }

    const target = `${sshUser}@${sshHost}`;
    const remoteScriptTmp = `/tmp/seip-deploy-${packed.appName}-${packed.version}.sh`;
    const remoteArchiveTmp = `/tmp/${packed.archiveName}`;

    if (rl) {
      rl.close();
      rl = null;
    }

    // Step 1: Upload tarball + remote deploy script in ONE scp call (only 1 password prompt if using password auth)
    log(colors.bold.cyan(`\n[SCP] Subiendo ${packed.archiveName} y script de despliegue a ${target}...`));
    const scpArgs = [
      ...buildScpCommonArgs({ sshPort, keyPath }),
      packed.archivePath,
      remoteScriptLocalPath,
      `${target}:/tmp/`,
    ];
    const scpRes = spawnSync("scp", scpArgs, { cwd, stdio: options.silent ? "pipe" : "inherit" });
    if (scpRes.status !== 0) {
      throw new Error(`[DEPLOY ERROR] Falló la transferencia SCP (código ${scpRes.status}). ${scpRes.stderr?.toString("utf8") || ""}`.trim());
    }

    // Step 2: Execute remote deploy script via ONE ssh call (with TTY -t when interactive so password/sudo/nano work)
    log(colors.bold.cyan(`\n[SSH] Ejecutando despliegue en ${target} (${packed.remoteDir})...`));
    const sshArgs = [
      ...(interactive ? ["-t"] : []),
      ...buildSshCommonArgs({ sshPort, keyPath }),
      target,
      `mv -f /tmp/remote-deploy.sh ${shellQuote(remoteScriptTmp)} && chmod +x ${shellQuote(remoteScriptTmp)} && bash ${shellQuote(remoteScriptTmp)}; STATUS=$?; rm -f ${shellQuote(remoteScriptTmp)} ${shellQuote(remoteArchiveTmp)}; exit $STATUS`,
    ];
    const sshRes = spawnSync("ssh", sshArgs, { cwd, stdio: options.silent ? "pipe" : "inherit" });
    if (sshRes.status !== 0) {
      throw new Error(`[DEPLOY ERROR] Falló el despliegue remoto por SSH (código ${sshRes.status}). ${sshRes.stderr?.toString("utf8") || ""}`.trim());
    }

    log(colors.bold.green(`\n[OK] Deploy v${packed.version} completado en ${target}:${packed.remoteDir}\n`));

    return {
      packed,
      uploaded: true,
      target,
      sshPort,
      remoteDir: packed.remoteDir,
      useNginx,
      useCertbot,
    };
  } finally {
    if (rl) rl.close();
  }
}

export default runDeploy;
