import { AdminKit } from "@seip/nextjs/admin";
import Admin from "{{MODELS_IMPORT}}/admin";

/**
 * Roles autorizados para entrar al panel /admin.
 * Personaliza el array o cada modelo con overrides ({ model, label, exclude, ... }).
 */
export const ADMIN_ROLES = ["superadmin", "admin", "viewer"];
export const ADMIN_COOKIE_KEY = "auth";

export const adminRegistry = AdminKit.registerModels([
  Admin,
  // Agrega aquí los modelos de tu app para visualizarlos en el panel (solo lectura):
  // import User from "{{MODELS_IMPORT}}/user";
  // User,
]);
