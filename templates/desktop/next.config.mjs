import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const rootSrc = path.resolve(rootDir, {{ROOT_SRC}});

let desktopConfig = {};
try {
  desktopConfig = JSON.parse(fs.readFileSync(path.join(__dirname, "seip.desktop.json"), "utf8"));
} catch {}

/**
 * Options inherited from the web project's next.config, so shared pages compile the same way
 * ("use cache" needs cacheComponents, images, React Compiler...). Routing options (redirects,
 * rewrites, headers), output, bundler settings and `env` (inlined into the bundle: it could carry
 * secrets) stay desktop-specific: add desktop values in seip.desktop.json → next.env.
 */
const INHERITED_KEYS = [
  "cacheComponents",
  "partialPrefetching",
  "cacheLife",
  "reactCompiler",
  "images",
  "typedRoutes",
  "serverExternalPackages",
  "transpilePackages",
  "experimental",
];

async function loadRootConfig(phase, ctx) {
  for (const name of ["next.config.mjs", "next.config.js"]) {
    const file = path.join(rootDir, name);
    if (!fs.existsSync(file)) continue;
    try {
      const mod = await import(pathToFileURL(file).href);
      const cfg = mod.default ?? mod;
      return (typeof cfg === "function" ? await cfg(phase, ctx) : cfg) || {};
    } catch (err) {
      console.warn(`[desktop] No se pudo leer ../${name}: ${err.message}`);
      return {};
    }
  }
  // next.config.ts cannot be imported here: detect the flags that break shared pages.
  const ts = path.join(rootDir, "next.config.ts");
  if (fs.existsSync(ts)) {
    const text = fs.readFileSync(ts, "utf8");
    return {
      ...(/cacheComponents\s*:\s*true/.test(text) ? { cacheComponents: true } : {}),
      ...(/reactCompiler\s*:\s*true/.test(text) ? { reactCompiler: true } : {}),
    };
  }
  return {};
}

export default async function desktopNextConfig(phase, ctx) {
  const root = await loadRootConfig(phase, ctx);
  const inherited = Object.fromEntries(INHERITED_KEYS.filter((k) => root[k] !== undefined).map((k) => [k, root[k]]));
  // seip.desktop.json → "next": extra Next.js options only for the desktop app.
  const extra = desktopConfig.next && typeof desktopConfig.next === "object" ? desktopConfig.next : {};

  /** @type {import('next').NextConfig} */
  return {
    ...inherited,
    ...extra,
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
      ...inherited.experimental,
      ...extra.experimental,
      externalDir: true,
      agentUpgrade: false,
    },
    env: {
      ...extra.env,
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
}
