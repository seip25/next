import { AdminKit } from "@seip/nextjs/admin";
import Admin from "{{MODELS_IMPORT}}/admin";

/**
 * Roles autorizados para entrar al panel /admin.
 * Personaliza el array o cada modelo con overrides ({ model, label, exclude, ... }).
 */
export const ADMIN_ROLES = ["superadmin", "admin", "viewer"];
// Sesión propia del panel: cookie y "scope" distintos a los de /dashboard (`auth` / "user"),
// así un token de admin nunca se usa como sesión de usuario ni al revés.
export const ADMIN_COOKIE_KEY = "admin_auth";
export const ADMIN_SCOPE = "admin";

export const adminRegistry = AdminKit.registerModels([
  Admin,
  // Agrega aquí los modelos de tu app para visualizarlos en el panel (solo lectura):
  // import User from "{{MODELS_IMPORT}}/user";
  // User,
]);
