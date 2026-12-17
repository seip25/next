#!/usr/bin/env node

import colors from "../core/util/colors.js";
import { loadEnvFiles } from "../core/util/env.js";
import { parseArgs } from "../core/util/args.js";

// Load .env BEFORE importing the database module: it reads DB_TYPE / DATABASE_URL at import time.
loadEnvFiles();

const {
  makeModel,
} = await import("../core/cli/model.js");
const {
  makeMigration,
  runMigrations,
  rollbackMigrations,
  showMigrationStatus,
  makeSeed,
  runSeeds,
} = await import("../core/cli/migrate.js");
const { makeEcosystem } = await import("../core/cli/ecosystem.js");
const { generateNginxConfig } = await import("../core/cli/nginx.js");
const { makeDesktop, syncDesktopRoutes } = await import("../core/cli/desktop.js");
const { makeSeo } = await import("../core/cli/seo.js");
const { makeUi } = await import("../core/cli/ui.js");
const { setupAdmin } = await import("../core/cli/admin.js");
const { makeGo } = await import("../core/cli/go.js");
const { makeAuth } = await import("../core/cli/auth.js");
const { makeCrud } = await import("../core/cli/crud.js");
const { runDbBackup, runDbRestore } = await import("../core/cli/backup.js");
const { runDoctor } = await import("../core/cli/doctor.js");
const { runInit } = await import("../core/cli/init.js");
const { runDeploy } = await import("../core/cli/deploy.js");
const { Database } = await import("../core/database.js");

const BOOLEAN_FLAGS = [
  "yes",
  "y",
  "force",
  "list",
  "auth",
  "admin",
  "agents",
  "seo",
  "desktop",
  "no-ui",
  "no-2fa",
  "reset-2fa",
  "better-auth",
  "no-proxy",
  "no-gzip",
  "json",
  "help",
  "h",
  "start",
  "with-ws",
  "ssl",
  "www",
  "no-www",
  "build",
  "skip-build",
  "pack-only",
  "upload",
  "include-env",
  "include-uploads",
  "nginx",
  "no-nginx",
  "certbot",
  "no-certbot",
  "no-pm2",
  "no-npm-install",
  "no-migrate",
  "no-install",
  "user-only",
  "src",
  "no-src",
  "interactive",
  "allow-foreign-binaries",
];

const { command, positional, flags } = parseArgs(process.argv.slice(2), {
  booleanFlags: BOOLEAN_FLAGS,
});

function showHelp() {
  console.log(colors.bold.cyan("\n============================================================="));
  console.log(colors.bold.cyan(" @seip/nextjs CLI - Production Toolkit for Next.js & Desktop"));
  console.log(colors.bold.cyan("=============================================================\n"));

  console.log(colors.bold("Comandos disponibles:\n"));

  console.log(colors.green("  init [--auth --admin --theme=zinc]") + colors.gray(" Crea/configura el proyecto Next.js (interactivo sin flags; --yes usa valores por defecto). Instala Next.js si falta"));
  console.log(colors.green("  make:model <Name> [--dir] ") + colors.gray("Crea un modelo en src/models o app/models"));
  console.log(colors.green("  make:migration [name]     ") + colors.gray("Genera migración SQL comparando modelos con la BD"));
  console.log(colors.green("  migrate                   ") + colors.gray("Ejecuta migraciones pendientes"));
  console.log(colors.green("  migrate:status            ") + colors.gray("Muestra el estado de migraciones aplicadas"));
  console.log(colors.green("  migrate:rollback          ") + colors.gray("Revierte el último lote de migraciones"));
  console.log(colors.green("  make:seed <name>          ") + colors.gray("Crea un archivo de seed en database/seeds/"));
  console.log(colors.green("  seed [--force]            ") + colors.gray("Ejecuta los seeds pendientes (--force re-ejecuta todos)"));
  console.log(colors.green("  admin [--user --password] ") + colors.gray("Instala Panel Admin y crea usuario (2FA por defecto, --no-2fa, --user-only en la VPS)"));
  console.log(colors.green("  make:auth [--better-auth] ") + colors.gray("Scaffold Auth en /auth/* + /dashboard/* (login, register, reset, profile 2FA, proxy)"));
  console.log(colors.green("  make:crud <Model> [--auth]") + colors.gray("Genera CRUD completo (actions, form, DataTable, list/new/edit) para un Modelo"));
  console.log(colors.green("  make:go [init|sse|model]  ") + colors.gray("Scaffold de route.go (Next.js 16.5+: auth, cache, SSE, métricas, webhooks)"));
  console.log(colors.green("  db:backup [--list --keep] ") + colors.gray("Crea respaldo comprimido de la BD con rotación"));
  console.log(colors.green("  db:restore <file>         ") + colors.gray("Restaura un respaldo SQLite/SQL en la base de datos configurada"));
  console.log(colors.green("  doctor [--json]           ") + colors.gray("Verifica Node, JWT_SECRET, BD, Cache/Redis, Tailwind CSS v4, proxy y permisos"));
  console.log(colors.green("  deploy [--pack-only ...]  ") + colors.gray("Empaqueta deploy/<version>/ (ecosystem, nginx.conf) y sube por SSH/SCP a VPS"));
  console.log(colors.green("  make:ecosystem            ") + colors.gray("Genera ecosystem.config.cjs para PM2 en VPS"));
  console.log(colors.green("  nginx:conf [domain]       ") + colors.gray("Genera configuración Nginx y comandos Certbot"));
  console.log(colors.green("  make:desktop              ") + colors.gray("Scaffold de Electron separado con rutas shared/web/desktop y preload IPC"));
  console.log(colors.green("  desktop:sync              ") + colors.gray("Sincroniza enlaces de rutas compartidas en desktop/app/ sin duplicar código"));
  console.log(colors.green("  make:seo                  ") + colors.gray("Genera sitemap.xml y robots.txt con filtro"));
  console.log(colors.green("  make:ui [comp...] [--theme=zinc]") + colors.gray(" Copia componentes UI (Tailwind CSS v4 estilo shadcn) a src/ui (--list)"));
  console.log(colors.green("  ws:start [port] [--auth]   ") + colors.gray("Inicia el servidor WebSocket independiente (--auth exige token)"));
  console.log("");
}

async function run() {
  if (!command || flags.help || flags.h || command === "help") {
    showHelp();
    process.exit(0);
  }

  const autoYes = Boolean(flags.yes || flags.y);
  const customDir = typeof flags.dir === "string" ? flags.dir : null;

  switch (command) {
    case "init": {
      // Without feature flags (and without --yes) init asks for everything interactively.
      const featureFlags = ["auth", "admin", "seo", "desktop", "agents", "no-ui", "no-install", "src", "no-src", "user", "password", "theme"];
      const interactive = flags.interactive ? "always" : !autoYes && !featureFlags.some((f) => flags[f] !== undefined);
      await runInit({
        interactive,
        src: flags.src ? true : flags["no-src"] ? false : undefined,
        name: typeof flags.name === "string" ? flags.name : undefined,
        port: typeof flags.port === "string" ? flags.port : undefined,
        ui: !flags["no-ui"],
        theme: typeof flags.theme === "string" ? flags.theme : undefined,
        install: !flags["no-install"],
        auth: Boolean(flags.auth),
        admin: Boolean(flags.admin),
        adminUser: typeof flags.user === "string" ? flags.user : undefined,
        adminPassword: typeof flags.password === "string" ? flags.password : undefined,
        seo: Boolean(flags.seo),
        desktop: Boolean(flags.desktop),
        agents: Boolean(flags.agents),
        force: Boolean(flags.force),
        yes: autoYes,
      });
      break;
    }
    case "deploy":
    case "make:deploy": {
      await runDeploy({
        version: typeof flags.version === "string" ? flags.version : positional[0],
        appName: typeof flags.app === "string" ? flags.app : undefined,
        port: typeof flags.port === "string" ? flags.port : undefined,
        domain: typeof flags.domain === "string" ? flags.domain : undefined,
        remoteDir: typeof flags["remote-dir"] === "string" ? flags["remote-dir"] : typeof flags.dir === "string" ? flags.dir : undefined,
        user: typeof flags.user === "string" ? flags.user : undefined,
        host: typeof flags.host === "string" ? flags.host : undefined,
        sshPort: typeof flags["ssh-port"] === "string" ? flags["ssh-port"] : undefined,
        keyPath: typeof flags.key === "string" ? flags.key : undefined,
        build: Boolean(flags.build),
        skipBuild: Boolean(flags["skip-build"]),
        packOnly: Boolean(flags["pack-only"]),
        upload: Boolean(flags.upload),
        includeEnv: flags["include-env"] ? true : undefined,
        includeUploads: Boolean(flags["include-uploads"]),
        withWs: Boolean(flags["with-ws"]),
        ssl: Boolean(flags.ssl),
        www: flags["no-www"] ? false : flags.www ? true : undefined,
        nginx: flags["no-nginx"] ? false : flags.nginx ? true : undefined,
        nginxMode: typeof flags["nginx-mode"] === "string" ? flags["nginx-mode"] : undefined,
        certbot: flags["no-certbot"] ? false : flags.certbot ? true : undefined,
        pm2: !flags["no-pm2"],
        npmInstall: !flags["no-npm-install"],
        migrate: !flags["no-migrate"],
        allowForeignBinaries: Boolean(flags["allow-foreign-binaries"]),
        yes: autoYes,
      });
      break;
    }
    case "make:model":
    case "model": {
      makeModel(positional[0], customDir);
      break;
    }
    case "make:migration": {
      await makeMigration(positional[0], null, autoYes);
      break;
    }
    case "migrate": {
      await runMigrations(true);
      break;
    }
    case "migrate:status": {
      await showMigrationStatus();
      break;
    }
    case "migrate:rollback": {
      await rollbackMigrations();
      break;
    }
    case "make:seed": {
      makeSeed(positional[0]);
      break;
    }
    case "seed": {
      await runSeeds(Boolean(flags.force));
      break;
    }
    case "admin":
    case "make:admin": {
      await setupAdmin({
        user: typeof flags.user === "string" ? flags.user : typeof flags.email === "string" ? flags.email : undefined,
        password: typeof flags.password === "string" ? flags.password : undefined,
        role: typeof flags.role === "string" ? flags.role : "superadmin",
        twoFactor: !flags["no-2fa"],
        reset2fa: Boolean(flags["reset-2fa"]),
        issuer: typeof flags.issuer === "string" ? flags.issuer : undefined,
        dir: customDir || undefined,
        force: Boolean(flags.force),
        scaffold: !flags["user-only"],
      });
      break;
    }
    case "make:go":
    case "go": {
      await makeGo(positional[0] || "init", positional[1] || null, {
        dir: customDir || undefined,
        force: Boolean(flags.force),
      });
      break;
    }
    case "make:auth":
    case "auth": {
      await makeAuth({
        dir: customDir || undefined,
        force: Boolean(flags.force),
        betterAuth: Boolean(flags["better-auth"]),
        noProxy: Boolean(flags["no-proxy"]),
      });
      break;
    }
    case "make:crud":
    case "crud": {
      await makeCrud(positional[0], {
        dir: customDir || undefined,
        route: typeof flags.route === "string" ? flags.route : undefined,
        force: Boolean(flags.force),
        auth: Boolean(flags.auth),
      });
      break;
    }
    case "db:backup": {
      await runDbBackup({
        dir: customDir || undefined,
        list: Boolean(flags.list),
        gzip: !flags["no-gzip"],
        keep: flags.keep !== undefined ? Number(flags.keep) : 10,
        prefix: typeof flags.prefix === "string" ? flags.prefix : "backup",
      });
      break;
    }
    case "db:restore": {
      await runDbRestore(positional[0], {
        dir: customDir || undefined,
      });
      break;
    }
    case "doctor": {
      const report = await runDoctor({
        json: Boolean(flags.json),
      });
      if (flags.json) {
        console.log(JSON.stringify(report, null, 2));
      }
      if (!report.ok) process.exitCode = 1;
      break;
    }
    case "make:ecosystem":
    case "ecosystem": {
      makeEcosystem();
      break;
    }
    case "nginx:conf":
    case "nginx": {
      generateNginxConfig();
      break;
    }
    case "make:desktop":
    case "desktop": {
      makeDesktop({ force: Boolean(flags.force) });
      break;
    }
    case "desktop:sync": {
      syncDesktopRoutes();
      break;
    }
    case "make:ui":
    case "ui": {
      makeUi(positional, {
        force: Boolean(flags.force),
        list: Boolean(flags.list),
        dir: customDir || undefined,
        theme: typeof flags.theme === "string" ? flags.theme : undefined,
      });
      break;
    }
    case "make:seo":
    case "seo": {
      makeSeo();
      break;
    }
    case "ws:start": {
      const { WebSocketManager } = await import("../core/ws.js");
      const portArg =
        positional.find((arg) => /^\d+$/.test(arg)) ||
        (typeof flags.port === "string" ? flags.port : null) ||
        process.env.WS_PORT ||
        "3001";
      const port = parseInt(portArg, 10);
      const auth = Boolean(flags.auth) || process.env.WS_AUTH === "true";
      new WebSocketManager({ port, auth });
      // Long-running server: do not close connections / exit.
      return { keepAlive: true };
    }
    default: {
      console.log(colors.red(`[ERROR] Comando desconocido: '${command}'\n`));
      showHelp();
      process.exit(1);
    }
  }
}

run()
  .then(async (result) => {
    if (result?.keepAlive) return;
    // Open pg/mysql pools keep the event loop alive: close them so the CLI exits.
    await Database.closeAll();
    process.exit(process.exitCode ?? 0);
  })
  .catch(async (err) => {
    console.error(colors.red("[FATAL ERROR]"), err.message);
    await Database.closeAll().catch(() => {});
    process.exit(1);
  });
