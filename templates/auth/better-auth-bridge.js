import { Auth } from "@seip/nextjs/auth";

/**
 * Conecta tu instancia de `better-auth` con `@seip/nextjs` Auth (`Auth.user`, `safeAction`, `apiHandler` y `proxy`).
 *
 * Ejemplo de uso (importa este archivo al iniciar o antes de llamar `Auth.user` / `handleProxy`):
 *   import { auth } from "./auth"; // tu instancia betterAuth(...)
 *   registerBetterAuthBridge(auth);
 *
 * @param {Object} betterAuthInstance
 * @param {{ mode?: "fallback"|"primary", defaultRole?: string, strictPrimary?: boolean }} [options]
 */
export function registerBetterAuthBridge(betterAuthInstance, options = {}) {
  const adapter = Auth.fromBetterAuth(betterAuthInstance, {
    defaultRole: options.defaultRole || "user",
  });
  Auth.useAdapter(adapter, {
    mode: options.mode || "primary",
    strictPrimary: Boolean(options.strictPrimary),
  });
  return adapter;
}

export default registerBetterAuthBridge;
