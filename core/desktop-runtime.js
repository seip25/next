import fs from "node:fs";
import path from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { Auth } from "./auth.js";
import Backup from "./backup.js";
import Config from "./config.js";
import { database } from "./database.js";

/**
 * Server-side helpers for the Electron desktop edition (`npx seip make:desktop`).
 * Used by the generated `desktop/instrumentation.js` and `desktop/app/desktop-session/route.js`.
 */

/**
 * Applies pending migrations (and optionally seeds) when the desktop server starts.
 * The packaged app ships the migration files, not a copy of the developer's database: every
 * install starts with an empty, fully migrated database in userData, and updates migrate it.
 *
 * Reads `DESKTOP_MIGRATIONS_DIR` / `DESKTOP_SEEDS_DIR` (set by the Electron main process or by
 * `npm run dev` in desktop/). Does nothing when they are not set (e.g. the web build).
 */
export async function prepareDesktopDatabase(options = {}) {
  const migrationsDir = options.migrationsDir || process.env.DESKTOP_MIGRATIONS_DIR;
  const seedsDir = options.seedsDir || process.env.DESKTOP_SEEDS_DIR;
  if (!migrationsDir) return { migrated: false, seeded: false, pendingCount: 0, backupPath: null, appVersion: null };

  const appVersion = options.appVersion || process.env.SEIP_APP_VERSION || null;
  const backupBeforeMigrate = options.backupBeforeMigrate !== false;
  const allowDowngrade = options.allowDowngrade === true || process.env.DESKTOP_ALLOW_DOWNGRADE === "true";

  const { ensureMigrationsTable, runMigrations, runSeeds } = await import("./cli/migrate.js");
  let migrated = false;
  let seeded = false;
  let pendingCount = 0;
  let backup = null;

  if (fs.existsSync(migrationsDir)) {
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql") || f.endsWith(".js") || f.endsWith(".mjs"))
      .sort();

    if (files.length > 0) {
      const rawFilePre = database.sqliteConfig?.filename;
      let hadExistingDb = false;
      if (database.type === "sqlite" && rawFilePre && rawFilePre !== ":memory:") {
        const baseDir = Config.isDesktop() ? Config.userDataDir() : process.cwd();
        const resolvedPre = path.isAbsolute(rawFilePre) ? rawFilePre : path.resolve(baseDir, rawFilePre);
        hadExistingDb = fs.existsSync(resolvedPre) && fs.statSync(resolvedPre).size > 0;
      }

      await database.init();
      await ensureMigrationsTable(database);
      const appliedRows = (await database.query("SELECT name FROM _seip_migrations ORDER BY id ASC")) || [];
      const appliedSet = new Set(appliedRows.map((r) => r.name));

      const unknownApplied = appliedRows.map((r) => r.name).filter((name) => !files.includes(name));
      if (!allowDowngrade && unknownApplied.length > 0) {
        throw new Error(
          `[DESKTOP DB] La base de datos pertenece a una versión más nueva de la app (migraciones desconocidas: ${unknownApplied.join(", ")}). Actualiza la aplicación antes de abrir estos datos.`
        );
      }

      const pending = files.filter((f) => !appliedSet.has(f));
      pendingCount = pending.length;

      if (pendingCount > 0 && backupBeforeMigrate && database.type === "sqlite" && hadExistingDb) {
        const safeVer = appVersion ? String(appVersion).replace(/[^a-zA-Z0-9._-]/g, "-") : null;
        backup = await Backup.create({
          db: database,
          prefix: safeVer ? `pre-update-v${safeVer}` : "pre-migrate",
          keep: 15,
        });
      }
    }

    try {
      await runMigrations(false, { migrationsDir });
      migrated = true;
    } catch (err) {
      if (backup?.path && fs.existsSync(backup.path)) {
        try {
          await Backup.restore(backup.path, { db: database });
          err.backupRestored = backup.path;
          err.message = `${err.message} (Se restauró automáticamente el respaldo previo: ${path.basename(backup.path)})`;
        } catch (restoreErr) {
          err.message = `${err.message} (Error al restaurar respaldo: ${restoreErr.message})`;
        }
      }
      throw err;
    }
  }

  if (seedsDir && fs.existsSync(seedsDir)) {
    await runSeeds(false, { seedsDir, throwOnError: true });
    seeded = true;
  }
  return { migrated, seeded, pendingCount, backupPath: backup?.path || null, appVersion };
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ""));
  const y = Buffer.from(String(b || ""));
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}

/** Only same-origin paths ("/dashboard?x=1"), never "//evil.com" or absolute URLs. */
function safeNextPath(raw, fallback) {
  const value = String(raw || "");
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  return value;
}

/**
 * Route handler for offline auto login in the desktop app (GET /desktop-session?token=...).
 *
 * The Electron main process generates a random token on every launch, passes it to the
 * internal server as `DESKTOP_SESSION_TOKEN` and opens this route with it. Without the exact
 * token the route answers 403, so other local programs cannot get a session.
 * The local user is found (or created with a random password) and logged in with the
 * normal `Auth.login`, so pages keep using `Auth.requireAuth` as in the web app.
 *
 * @param {{
 *   User: any,                 // Model class with find({ email }) and create(data)
 *   email?: string, name?: string, role?: string,
 *   scope?: string, cookieKey?: string, expiresIn?: string,
 *   startRoute?: string,
 * }} config
 */
export function createDesktopSessionHandler(config = {}) {
  const {
    User,
    email = "usuario@local.desktop",
    name = "Usuario",
    role = "user",
    scope = "user",
    cookieKey = "auth",
    expiresIn = "30d",
    startRoute = "/",
  } = config;

  return async function GET(request) {
    const url = new URL(request.url);
    if (!safeEqual(url.searchParams.get("token"), process.env.DESKTOP_SESSION_TOKEN)) {
      return new Response("Forbidden", { status: 403 });
    }
    if (!User || typeof User.find !== "function") {
      return new Response("Desktop auto login: User model not found", { status: 500 });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    let user = await User.find({ email: normalizedEmail });
    if (!user) {
      await User.create({
        name,
        email: normalizedEmail,
        // Nobody types this password: the desktop session is opened by the app itself.
        password: randomBytes(32).toString("hex"),
        role,
      });
      user = await User.find({ email: normalizedEmail });
    }
    if (!user) return new Response("Desktop auto login: could not create the local user", { status: 500 });

    const { cookie } = await Auth.login(
      { id: user.id, name: user.name || name, email: user.email, role: user.role || role },
      { cookieKey, scope, expiresIn, cookieStore: { set() {} } }
    );

    const target = safeNextPath(url.searchParams.get("next"), startRoute);
    // Relative Location: request.url may say "localhost" while the window uses 127.0.0.1, and the
    // cookie must stay on the host the window is on.
    const headers = new Headers({ Location: target, "Cache-Control": "no-store" });
    const parts = [`${cookie.name}=${encodeURIComponent(cookie.value)}`, `Path=${cookie.path || "/"}`, `Max-Age=${cookie.maxAge}`, "HttpOnly", "SameSite=Lax"];
    headers.append("Set-Cookie", parts.join("; "));
    return new Response(null, { status: 307, headers });
  };
}

/** Desktop runtime flags available on the server. */
export const desktopRuntime = {
  isDesktop: () => process.env.DESKTOP_MODE === "true",
  userDataDir: () => (process.env.USER_DATA_PATH ? path.resolve(process.env.USER_DATA_PATH) : null),
};

export default { prepareDesktopDatabase, createDesktopSessionHandler, desktopRuntime };
