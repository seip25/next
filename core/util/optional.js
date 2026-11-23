/**
 * Loads an OPTIONAL npm dependency (bcrypt, pg, mysql2, better-sqlite3, multer, ws) at runtime.
 *
 * Bundlers (Turbopack / webpack) statically analyze `import("bcrypt")` and fail the build with
 * "Module not found" when the package is not installed, even inside try/catch. The magic comments
 * plus a non-literal specifier make both bundlers leave the import to Node.js at runtime, so:
 *  - the app builds without `serverExternalPackages: ["@seip/nextjs"]`;
 *  - the package is still loaded from node_modules when it IS installed.
 *
 * Never use this for `next/*` modules: those must be bundled to share the request context.
 *
 * @param {string} name Module specifier, e.g. "bcrypt" or "mysql2/promise".
 * @returns {Promise<any|null>} The module namespace, or null when it is not installed.
 */
const cache = (globalThis.__seip_next_optional_modules ??= new Map());
const listeners = (globalThis.__seip_next_optional_listeners ??= new Set());

export function importOptional(name) {
  const key = String(name);
  if (!cache.has(key)) {
    const specifier = key;
    const promise = import(/* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ specifier).catch(
      () => null
    );
    cache.set(key, promise);
  }
  return cache.get(key);
}

/**
 * Registers a callback invoked whenever `registerModule(name, mod)` is called.
 * Accepts either `(fn)` (invoked for all modules as `fn(name, mod)`)
 * or `(moduleName, fn)` (invoked only for that module as `fn(mod)`).
 * @param {string|((name: string, mod: any) => void)} nameOrFn
 * @param {(mod: any) => void} [maybeFn]
 * @returns {() => void} unsubscribe
 */
export function onModuleRegistered(nameOrFn, maybeFn) {
  const listener =
    typeof nameOrFn === "function"
      ? nameOrFn
      : typeof nameOrFn === "string" && typeof maybeFn === "function"
        ? (registeredName, mod) => {
            if (registeredName === nameOrFn) maybeFn(mod);
          }
        : null;
  if (!listener) {
    throw new Error("[SEIP] onModuleRegistered requires a callback function.");
  }
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Registers an already-imported optional module. Useful with `output: "standalone"`:
 * a static `import pg from "pg"` in your app lets Next.js trace and copy it into
 * .next/standalone, and registering it makes @seip/nextjs reuse that instance.
 * @example
 * import pg from "pg";
 * import { registerModule } from "@seip/nextjs";
 * registerModule("pg", pg);
 * @param {string} name
 * @param {any} mod
 */
export function registerModule(name, mod) {
  if (!name || !mod) throw new Error("[SEIP] registerModule(name, module) requires both arguments.");
  const key = String(name);
  cache.set(key, Promise.resolve(mod));
  for (const listener of listeners) {
    try {
      listener(key, mod);
    } catch {}
  }
}

/** Returns the default export (CJS interop) or the namespace itself. */
export async function importOptionalDefault(name) {
  const mod = await importOptional(name);
  return mod ? mod.default || mod : null;
}

export default importOptional;
