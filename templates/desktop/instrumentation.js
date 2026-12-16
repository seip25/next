// Runs once when the desktop server starts (Next.js instrumentation hook).
// Creates/updates the local database: pending migrations (and seeds when enabled).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.DESKTOP_MIGRATIONS_DIR) return;
  const { prepareDesktopDatabase } = await import("@seip/nextjs/core/desktop-runtime.js");
  try {
    await prepareDesktopDatabase();
  } catch (err) {
    console.error("[DESKTOP] Error al preparar la base de datos:", err);
    throw err;
  }
}
