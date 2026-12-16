/**
 * Hooks personalizados de tu app de escritorio (creado una sola vez; no se sobrescribe al actualizar).
 * Aquí puedes extender menús, canales IPC o acciones previas a instalar una actualización
 * sin tocar `main/seip-host.js`.
 */

/** Se ejecuta antes de iniciar el servidor interno y crear la ventana. */
export async function beforeStart(/* { app, runtime } */) {}

/** Permite añadir o ajustar elementos del menú nativo antes de montarlo. */
export function extendMenu(template /* , { goTo, app, runtime } */) {
  return template;
}

/** Registra handlers IPC adicionales (`ipcMain.handle(...)`). */
export function registerIpc(/* ipcMain, { app, mainWindow, goTo, runtime } */) {}

/** Se ejecuta justo después de crear la ventana principal. */
export function onWindowCreated(/* mainWindow, { app, goTo, baseUrl, runtime } */) {}

/** Se ejecuta antes de cerrar el servidor SQLite e instalar una actualización descargada. */
export async function onBeforeUpdate(/* { app, mainWindow, info } */) {}
