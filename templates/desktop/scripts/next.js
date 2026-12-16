// Runs the Next.js CLI installed in the web project (../node_modules) for the desktop app.
// `build` only sees the variables allowed in seip.desktop.json → env (NEXT_PUBLIC_* are inlined
// into the client bundle at build time, so server secrets must never reach this process).
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadDesktopEnv } from "@seip/nextjs/core/cli/desktop.js";

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rootDir = path.resolve(desktopDir, "..");
const require = createRequire(path.join(desktopDir, "package.json"));
const nextBin = require.resolve("next/dist/bin/next");

const { env: desktopEnv } = loadDesktopEnv(rootDir);
const env = { ...process.env, ...desktopEnv, DESKTOP_MODE: "true", NEXT_PUBLIC_DESKTOP_MODE: "true" };

const child = spawn(process.execPath, [nextBin, ...process.argv.slice(2)], { cwd: desktopDir, env, stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
