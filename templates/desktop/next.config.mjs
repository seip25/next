import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const rootSrc = path.resolve(rootDir, {{ROOT_SRC}});

let desktopConfig = {};
try {
  desktopConfig = JSON.parse(fs.readFileSync(path.join(__dirname, "seip.desktop.json"), "utf8"));
} catch {}

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  // AGENTS.md lives in the web project, not in desktop/.
  agentRules: false,
  // The desktop app re-exports pages from the web project (../): both Turbopack (default in
  // Next.js 16) and output tracing must see the parent folder and its node_modules.
  outputFileTracingRoot: rootDir,
  turbopack: {
    root: rootDir,
  },
  experimental: {
    externalDir: true,
    agentUpgrade: false,
  },
  env: {
    DESKTOP_MODE: "true",
    NEXT_PUBLIC_DESKTOP_MODE: "true",
    // With offline auto login the UI can hide "Cerrar sesión" (see dashboard-shell.jsx).
    NEXT_PUBLIC_DESKTOP_AUTO_LOGIN: desktopConfig.autoLogin?.enabled ? "true" : "false",
  },
  // Only used with `next build --webpack`; Turbopack resolves @/* through jsconfig/tsconfig.
  webpack: (config) => {
    config.resolve.alias["@"] = rootSrc;
    return config;
  },
};

export default nextConfig;
