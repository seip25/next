// Runs the Next.js CLI installed in the web project (../node_modules) for the desktop app.
// `build` only sees the variables allowed in seip.desktop.json → env (NEXT_PUBLIC_* are inlined
// into the client bundle at build time, so server secrets must never reach this process).
import fs from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadDesktopConfig, loadDesktopEnv } from "@seip/nextjs/core/cli/desktop.js";

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rootDir = path.resolve(desktopDir, "..");
const require = createRequire(path.join(desktopDir, "package.json"));
const nextBin = require.resolve("next/dist/bin/next");
const args = process.argv.slice(2);

const config = loadDesktopConfig(rootDir);
const { env: desktopEnv } = loadDesktopEnv(rootDir, { config });
const env = { ...process.env, ...desktopEnv, DESKTOP_MODE: "true", NEXT_PUBLIC_DESKTOP_MODE: "true" };

if (args[0] === "build") {
  // Pages prerendered at build time (static pages, "use cache" with cacheComponents) read a
  // temporary, empty and migrated database: never the developer's data. Each install revalidates
  // them against its own database in userData.
  const buildData = path.join(desktopDir, ".build-data");
  fs.rmSync(buildData, { recursive: true, force: true });
  fs.mkdirSync(buildData, { recursive: true });
  Object.assign(env, {
    USER_DATA_PATH: buildData,
    DESKTOP_MIGRATIONS_DIR: path.join(rootDir, "database", "migrations"),
    ...(config.database?.seed ? { DESKTOP_SEEDS_DIR: path.join(rootDir, "database", "seeds") } : {}),
  });
  const prep = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      'const { prepareDesktopDatabase } = await import("@seip/nextjs/core/desktop-runtime.js"); await prepareDesktopDatabase(); process.exit(0);',
    ],
    { cwd: desktopDir, env, stdio: "inherit" }
  );
  if (prep.status !== 0) {
    console.error("[DESKTOP ERROR] No se pudo preparar la base temporal del build (database/migrations).");
    process.exit(prep.status ?? 1);
  }
}

const child = spawn(process.execPath, [nextBin, ...args], { cwd: desktopDir, env, stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
