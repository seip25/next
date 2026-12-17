/**
 * Managed Electron host for @seip/nextjs desktop apps (`npx seip make:desktop`).
 *
 * - Updated automatically on `npx seip make:desktop` (put customizations in `main/hooks.js`).
 * - Fixes a stable `userData` path (`runtime.userDataName`) so updates never lose `app.db`.
 * - Runs Next.js standalone in `utilityProcess` with `SEIP_APP_VERSION` and graceful SQLite flush.
 * - Optional auto-updater via `electron-updater` when `runtime.updater.enabled` is true.
 */
import { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, shell, utilityProcess } from "electron";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { renderMarkdownPage } from "./markdown.js";

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export async function startSeipDesktop(hooks = {}) {
  const mainDir = path.dirname(fileURLToPath(import.meta.url));
  const isPackaged = app.isPackaged;
  const useBundledServer = isPackaged || process.env.DESKTOP_SERVER === "local";
  const resourcesDir = isPackaged ? process.resourcesPath : path.resolve(mainDir, "..");
  const runtime = readJson(path.join(mainDir, "runtime.json")) || {};
  const productName = runtime.productName || app.getName();
  const startRoute = runtime.startRoute || "/";
  const autoLogin = runtime.autoLogin?.enabled ? runtime.autoLogin : null;
  const loginRoutes = autoLogin?.loginRoutes || ["/auth/login", "/auth/register"];
  const themeStorageKey = runtime.themeStorageKey || "seip-ui-theme";
  const updaterConfig = runtime.updater && typeof runtime.updater === "object" ? runtime.updater : {};
  const sessionToken = process.env.DESKTOP_SESSION_TOKEN || randomBytes(32).toString("hex");

  let serverProcess = null;
  let mainWindow = null;
  let baseUrl = null;
  let quitting = false;
  let autoUpdater = null;
  let updateReadyInfo = null;
  const childWindows = new Map();

  app.setName(productName);
  if (runtime.userDataName) {
    const safeUserDataName = String(runtime.userDataName).replace(/[<>:"/\\|?*]+/g, "-").trim();
    if (safeUserDataName) {
      app.setPath("userData", path.join(app.getPath("appData"), safeUserDataName));
    }
  }

  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  // ─── Preferences ───────────────────────────────────────────────────────────

  const DEFAULT_PREFS = { theme: "system", zoomFactor: 1, startMaximized: false, rememberWindow: true, bounds: null };
  const prefsFile = () => path.join(app.getPath("userData"), "preferences.json");
  let prefs = { ...DEFAULT_PREFS };

  function loadPrefs() {
    prefs = { ...DEFAULT_PREFS, ...(readJson(prefsFile()) || {}) };
  }

  function savePrefs() {
    try {
      fs.mkdirSync(path.dirname(prefsFile()), { recursive: true });
      fs.writeFileSync(prefsFile(), JSON.stringify(prefs, null, 2));
    } catch (err) {
      console.error("[DESKTOP] No se pudieron guardar las preferencias:", err.message);
    }
  }

  function publicPrefs() {
    const { bounds, ...rest } = prefs;
    return rest;
  }

  function applyTheme(win = mainWindow) {
    nativeTheme.themeSource = ["light", "dark"].includes(prefs.theme) ? prefs.theme : "system";
    if (!win || win.isDestroyed()) return;
    const mode = prefs.theme === "light" || prefs.theme === "dark" ? prefs.theme : "system";
    const js = `try{if(${JSON.stringify(mode)}==="system")localStorage.removeItem(${JSON.stringify(themeStorageKey)});else localStorage.setItem(${JSON.stringify(themeStorageKey)},${JSON.stringify(mode)});var r=document.documentElement;r.classList.remove("dark","light");if(${JSON.stringify(mode)}==="dark")r.classList.add("dark");else if(${JSON.stringify(mode)}==="light")r.classList.add("light");window.dispatchEvent(new CustomEvent("seip-theme-change",{detail:${JSON.stringify(mode)}}));}catch(e){}`;
    win.webContents.executeJavaScript(js).catch(() => {});
  }

  function setPref(key, value) {
    if (!(key in DEFAULT_PREFS) || key === "bounds") return publicPrefs();
    if (key === "zoomFactor") value = Math.min(3, Math.max(0.5, Number(value) || 1));
    if (key === "theme" && !["system", "light", "dark"].includes(value)) value = "system";
    if (key === "startMaximized" || key === "rememberWindow") value = Boolean(value);
    prefs[key] = value;
    savePrefs();
    if (key === "theme") applyTheme();
    if (key === "zoomFactor" && mainWindow) mainWindow.webContents.setZoomFactor(prefs.zoomFactor);
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send("seip:prefs-changed", publicPrefs());
    return publicPrefs();
  }

  // ─── Server ────────────────────────────────────────────────────────────────

  function freePort() {
    return new Promise((resolve, reject) => {
      const srv = net.createServer();
      srv.unref();
      srv.on("error", reject);
      srv.listen(0, "127.0.0.1", () => {
        const { port } = srv.address();
        srv.close(() => resolve(port));
      });
    });
  }

  function waitForServer(url, timeoutMs = 60000) {
    const deadline = Date.now() + timeoutMs;
    return new Promise((resolve, reject) => {
      const attempt = () => {
        if (!serverProcess) {
          return reject(new Error("El servidor interno se cerró antes de responder."));
        }
        const req = http.get(url, (res) => {
          res.resume();
          resolve();
        });
        req.on("error", () => {
          if (Date.now() > deadline) return reject(new Error("El servidor interno no respondió a tiempo."));
          setTimeout(attempt, 150);
        });
        req.setTimeout(2000, () => req.destroy());
      };
      attempt();
    });
  }

  function stopServerGracefully(timeoutMs = 4000) {
    return new Promise((resolve) => {
      const proc = serverProcess;
      if (!proc) return resolve();
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      proc.once("exit", () => {
        clearTimeout(timer);
        done();
      });
      try {
        proc.kill();
      } catch {
        clearTimeout(timer);
        done();
      }
    });
  }

  function installSecret(userDataDir) {
    const file = path.join(userDataDir, ".jwt-secret");
    try {
      return fs.readFileSync(file, "utf8").trim();
    } catch {
      const secret = randomBytes(48).toString("hex");
      fs.mkdirSync(userDataDir, { recursive: true });
      fs.writeFileSync(file, secret, { mode: 0o600 });
      return secret;
    }
  }

  function ensureDatabaseTemplate(userDataDir) {
    const templateDir = path.join(resourcesDir, "database");
    if (!fs.existsSync(templateDir)) return;
    const targetDir = path.join(userDataDir, "database");
    fs.mkdirSync(targetDir, { recursive: true });
    for (const file of fs.readdirSync(templateDir)) {
      const target = path.join(targetDir, file);
      if (!fs.existsSync(target)) fs.copyFileSync(path.join(templateDir, file), target);
    }
  }

  async function startServer() {
    const userDataDir = app.getPath("userData");
    ensureDatabaseTemplate(userDataDir);

    const port = await freePort();
    const serverRoot = path.join(resourcesDir, "server");
    const serverMeta = readJson(path.join(serverRoot, "seip-server.json")) || {};
    const entry = serverMeta.entry || "server.js";
    const serverFile = path.join(serverRoot, entry);
    const desktopEnv = readJson(path.join(serverRoot, "desktop.env.json")) || {};
    const seedsDir = path.join(serverRoot, "seeds");

    serverProcess = utilityProcess.fork(serverFile, [], {
      cwd: path.dirname(serverFile),
      serviceName: "next-server",
      stdio: "inherit",
      env: {
        ...process.env,
        ...desktopEnv,
        NODE_ENV: "production",
        PORT: String(port),
        HOSTNAME: "127.0.0.1",
        DESKTOP_MODE: "true",
        NEXT_PUBLIC_DESKTOP_MODE: "true",
        USER_DATA_PATH: userDataDir,
        SEIP_APP_VERSION: app.getVersion(),
        JWT_SECRET: installSecret(userDataDir),
        DESKTOP_SESSION_TOKEN: sessionToken,
        DESKTOP_MIGRATIONS_DIR: path.join(serverRoot, "migrations"),
        ...(fs.existsSync(seedsDir) ? { DESKTOP_SEEDS_DIR: seedsDir } : {}),
      },
    });

    serverProcess.on("exit", (code) => {
      serverProcess = null;
      if (!quitting) {
        const res = dialog.showMessageBoxSync({
          type: "error",
          title: productName,
          message: `El servidor interno se detuvo (código ${code}).`,
          detail: "Si ocurrió durante una actualización de base de datos, revisa los respaldos en la carpeta de datos.",
          buttons: ["Abrir carpeta de datos", "Cerrar"],
          defaultId: 1,
        });
        if (res === 0) shell.openPath(app.getPath("userData"));
        app.quit();
      }
    });

    const url = `http://127.0.0.1:${port}`;
    await waitForServer(url);
    return url;
  }

  // ─── Auto-Updater (optional electron-updater) ──────────────────────────────

  function emitUpdateStatus(payload) {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send("seip:update-status", payload);
    }
  }

  async function installDownloadedUpdate() {
    if (!autoUpdater) return false;
    quitting = true;
    try {
      await hooks.onBeforeUpdate?.({ app, mainWindow, info: updateReadyInfo });
    } catch (err) {
      console.error("[DESKTOP] Error en hooks.onBeforeUpdate:", err?.message || err);
    }
    await stopServerGracefully();
    autoUpdater.quitAndInstall();
    return true;
  }

  async function checkForUpdates(manual = false) {
    if (!updaterConfig.enabled) {
      if (manual) {
        dialog.showMessageBox(mainWindow, {
          type: "info",
          title: `Actualizaciones — ${productName}`,
          message: "Las actualizaciones automáticas no están habilitadas en seip.desktop.json.",
        });
      }
      return { status: "disabled" };
    }
    if (!isPackaged) {
      if (manual) {
        dialog.showMessageBox(mainWindow, {
          type: "info",
          title: `Actualizaciones — ${productName}`,
          message: "La comprobación de actualizaciones solo funciona en la aplicación empaquetada.",
        });
      }
      return { status: "dev" };
    }
    if (!autoUpdater) {
      if (manual) {
        dialog.showMessageBox(mainWindow, {
          type: "warning",
          title: `Actualizaciones — ${productName}`,
          message: "Instala `electron-updater` en desktop/ para habilitar actualizaciones automáticas.",
        });
      }
      return { status: "missing-package" };
    }
    try {
      await autoUpdater.checkForUpdates();
      return { status: "checking" };
    } catch (err) {
      emitUpdateStatus({ status: "error", message: err?.message || String(err) });
      if (manual) {
        dialog.showErrorBox(`Actualizaciones — ${productName}`, String(err?.message || err));
      }
      return { status: "error", message: err?.message || String(err) };
    }
  }

  async function initUpdater() {
    if (!updaterConfig.enabled || !isPackaged) return;
    try {
      const mod = await import("electron-updater");
      autoUpdater = mod.autoUpdater || mod.default?.autoUpdater;
      if (!autoUpdater) return;
      autoUpdater.autoDownload = updaterConfig.autoDownload !== false;
      autoUpdater.autoInstallOnAppQuit = false;
      if (updaterConfig.channel) autoUpdater.channel = updaterConfig.channel;

      autoUpdater.on("checking-for-update", () => emitUpdateStatus({ status: "checking" }));
      autoUpdater.on("update-available", (info) => emitUpdateStatus({ status: "available", version: info?.version }));
      autoUpdater.on("update-not-available", (info) => emitUpdateStatus({ status: "up-to-date", version: info?.version }));
      autoUpdater.on("download-progress", (p) => emitUpdateStatus({ status: "downloading", percent: Math.round(p?.percent || 0) }));
      autoUpdater.on("error", (err) => emitUpdateStatus({ status: "error", message: err?.message || String(err) }));
      autoUpdater.on("update-downloaded", async (info) => {
        updateReadyInfo = info;
        emitUpdateStatus({ status: "downloaded", version: info?.version });
        const choice = await dialog.showMessageBox(mainWindow, {
          type: "info",
          title: `Actualización lista — ${productName}`,
          message: `La versión ${info?.version || ""} se descargó y está lista para instalar.`,
          detail: "La base de datos se respaldará automáticamente antes de aplicar cambios.",
          buttons: ["Reiniciar e instalar", "Más tarde"],
          defaultId: 0,
        });
        if (choice.response === 0) await installDownloadedUpdate();
      });

      if (updaterConfig.autoCheck !== false) {
        setTimeout(() => checkForUpdates(false), 3000);
      }
    } catch {
      console.warn("[DESKTOP] `electron-updater` no está instalado; auto-update deshabilitado.");
    }
  }

  // ─── Navigation & Windows ──────────────────────────────────────────────────

  function entryUrl(route = startRoute) {
    if (!autoLogin) return new URL(route, baseUrl).toString();
    const u = new URL("/desktop-session", baseUrl);
    u.searchParams.set("token", sessionToken);
    u.searchParams.set("next", route);
    return u.toString();
  }

  function isLoginRoute(target) {
    try {
      const { pathname } = new URL(target);
      return loginRoutes.some((r) => pathname === r || pathname.startsWith(`${r}/`));
    } catch {
      return false;
    }
  }

  function goTo(route) {
    if (mainWindow) mainWindow.loadURL(entryUrl(route));
  }

  const webPreferences = () => ({
    preload: path.join(mainDir, "preload.cjs"),
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
  });

  function openExternalSafe(target) {
    if (/^https?:/i.test(target) || /^mailto:/i.test(target)) shell.openExternal(target);
  }

  // Electron no muestra el aviso de `beforeunload`: si la página registra uno (p. ej. "¿Salir?"),
  // el cierre se cancela en silencio y la X o Archivo → Salir no hacen nada (el proceso queda vivo).
  // Se permite cerrar igual. Si una app necesita confirmar la salida, que lo haga desde el proceso
  // principal con dialog.showMessageBox, no con beforeunload.
  function allowUnload(win) {
    win.webContents.on("will-prevent-unload", (event) => event.preventDefault());
  }

  function attachContextMenu(win) {
    win.webContents.on("context-menu", (_event, params) => {
      const items = [];
      if (params.isEditable) {
        items.push(
          { label: "Deshacer", role: "undo", enabled: params.editFlags.canUndo },
          { label: "Rehacer", role: "redo", enabled: params.editFlags.canRedo },
          { type: "separator" },
          { label: "Cortar", role: "cut", enabled: params.editFlags.canCut },
          { label: "Copiar", role: "copy", enabled: params.editFlags.canCopy },
          { label: "Pegar", role: "paste", enabled: params.editFlags.canPaste },
          { type: "separator" },
          { label: "Seleccionar todo", role: "selectAll" }
        );
      } else if (params.selectionText) {
        items.push({ label: "Copiar", role: "copy" });
      }
      if (params.linkURL && /^https?:/i.test(params.linkURL)) {
        if (items.length) items.push({ type: "separator" });
        items.push({ label: "Abrir enlace en el navegador", click: () => openExternalSafe(params.linkURL) });
      }
      if (!isPackaged) {
        if (items.length) items.push({ type: "separator" });
        items.push({ label: "Inspeccionar elemento", click: () => win.webContents.inspectElement(params.x, params.y) });
      }
      if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
    });
  }

  function openChildWindow(key, { title, width, height, html, file }) {
    const existing = childWindows.get(key);
    if (existing && !existing.isDestroyed()) {
      existing.focus();
      return existing;
    }
    const win = new BrowserWindow({
      title,
      width,
      height,
      parent: mainWindow || undefined,
      autoHideMenuBar: true,
      backgroundColor: nativeTheme.shouldUseDarkColors ? "#121212" : "#fafafa",
      webPreferences: webPreferences(),
    });
    win.setMenu(null);
    win.webContents.setWindowOpenHandler(({ url }) => {
      openExternalSafe(url);
      return { action: "deny" };
    });
    win.webContents.on("will-navigate", (event, url) => {
      if (!url.startsWith("data:") && !url.startsWith("file:")) {
        event.preventDefault();
        openExternalSafe(url);
      }
    });
    attachContextMenu(win);
    allowUnload(win);
    childWindows.set(key, win);
    win.on("closed", () => childWindows.delete(key));
    if (file) win.loadFile(file);
    else win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    return win;
  }

  function readDoc(name) {
    const file = path.join(app.getAppPath(), "docs", name);
    try {
      return fs.readFileSync(file, "utf8");
    } catch {
      return null;
    }
  }

  function showManual() {
    const md = readDoc("manual.md") || `# Manual\n\nCrea \`desktop/docs/manual.md\` para mostrar aquí el manual de ${productName}.`;
    openChildWindow("manual", { title: `Manual — ${productName}`, width: 920, height: 760, html: renderMarkdownPage(md, { title: `Manual — ${productName}`, toc: true }) });
  }

  function showAbout() {
    const md = readDoc("about.md") || `# ${productName}`;
    const versions = `\n\n---\n\n**Versión ${app.getVersion()}**  \nElectron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node ${process.versions.node}`;
    openChildWindow("about", { title: `Acerca de ${productName}`, width: 560, height: 600, html: renderMarkdownPage(md + versions, { title: `Acerca de ${productName}`, compact: true }) });
  }

  function showPreferences() {
    openChildWindow("preferences", { title: `Preferencias — ${productName}`, width: 560, height: 620, file: path.join(mainDir, "preferences.html") });
  }

  function createWindow() {
    loadPrefs();
    const bounds = prefs.rememberWindow && prefs.bounds ? prefs.bounds : {};
    const win = runtime.window || {};
    mainWindow = new BrowserWindow({
      width: bounds.width || win.width || 1280,
      height: bounds.height || win.height || 800,
      x: bounds.x,
      y: bounds.y,
      minWidth: win.minWidth || 900,
      minHeight: win.minHeight || 600,
      title: productName,
      show: false,
      backgroundColor: nativeTheme.shouldUseDarkColors ? "#121212" : "#fafafa",
      webPreferences: webPreferences(),
    });
    applyTheme(null);

    allowUnload(mainWindow);
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      openExternalSafe(url);
      return { action: "deny" };
    });
    mainWindow.webContents.on("will-navigate", (event, target) => {
      if (!target.startsWith(baseUrl)) {
        event.preventDefault();
        openExternalSafe(target);
      }
    });
    let loginRedirects = [];
    const guardLogin = (_event, target) => {
      if (!autoLogin || !isLoginRoute(target)) return;
      const now = Date.now();
      loginRedirects = loginRedirects.filter((t) => now - t < 10000);
      if (loginRedirects.length >= 3) {
        dialog.showErrorBox(productName, "No se pudo abrir la sesión local. Revisa autoLogin en desktop/seip.desktop.json y que exista el modelo User.");
        return;
      }
      loginRedirects.push(now);
      goTo(startRoute);
    };
    mainWindow.webContents.on("did-navigate", guardLogin);
    mainWindow.webContents.on("did-navigate-in-page", guardLogin);
    mainWindow.webContents.on("did-finish-load", () => {
      mainWindow.webContents.setZoomFactor(prefs.zoomFactor || 1);
      applyTheme();
    });
    mainWindow.webContents.on("zoom-changed", (_e, direction) => {
      setPref("zoomFactor", Math.round(((prefs.zoomFactor || 1) + (direction === "in" ? 0.1 : -0.1)) * 10) / 10);
    });
    attachContextMenu(mainWindow);

    const saveBounds = () => {
      if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMaximized() || mainWindow.isMinimized()) return;
      prefs.bounds = mainWindow.getBounds();
      savePrefs();
    };
    mainWindow.on("resized", saveBounds);
    mainWindow.on("moved", saveBounds);
    mainWindow.once("ready-to-show", () => {
      if (prefs.startMaximized) mainWindow.maximize();
      mainWindow.show();
    });
    mainWindow.on("closed", () => {
      mainWindow = null;
    });
    mainWindow.loadURL(entryUrl(startRoute));
    hooks.onWindowCreated?.(mainWindow, { app, goTo, baseUrl, runtime });
  }

  function zoomBy(delta) {
    setPref("zoomFactor", Math.round(((prefs.zoomFactor || 1) + delta) * 10) / 10);
  }

  function buildMenu() {
    const isMac = process.platform === "darwin";
    const goItems = (runtime.menu?.go || []).map((item) => ({
      label: item.label,
      accelerator: item.accelerator,
      click: () => goTo(item.route),
    }));

    const baseTemplate = [
      ...(isMac ? [{ label: productName, submenu: [{ label: `Acerca de ${productName}`, click: showAbout }, { type: "separator" }, { label: "Preferencias…", accelerator: "Cmd+,", click: showPreferences }, { type: "separator" }, { role: "hide", label: "Ocultar" }, { role: "unhide", label: "Mostrar todo" }, { type: "separator" }, { role: "quit", label: "Salir" }] }] : []),
      {
        label: "Archivo",
        submenu: [
          ...(isMac ? [] : [{ label: "Preferencias…", accelerator: "Ctrl+,", click: showPreferences }, { type: "separator" }]),
          { label: "Abrir carpeta de datos", click: () => shell.openPath(app.getPath("userData")) },
          { type: "separator" },
          isMac ? { role: "close", label: "Cerrar ventana" } : { role: "quit", label: "Salir" },
        ],
      },
      {
        label: "Editar",
        submenu: [
          { role: "undo", label: "Deshacer" },
          { role: "redo", label: "Rehacer" },
          { type: "separator" },
          { role: "cut", label: "Cortar" },
          { role: "copy", label: "Copiar" },
          { role: "paste", label: "Pegar" },
          { role: "pasteAndMatchStyle", label: "Pegar sin formato" },
          { role: "delete", label: "Eliminar" },
          { type: "separator" },
          { role: "selectAll", label: "Seleccionar todo" },
        ],
      },
      {
        label: "Ver",
        submenu: [
          { label: "Recargar", accelerator: "CmdOrCtrl+R", click: () => mainWindow?.webContents.reload() },
          { label: "Forzar recarga", accelerator: "CmdOrCtrl+Shift+R", click: () => mainWindow?.webContents.reloadIgnoringCache() },
          { type: "separator" },
          { label: "Acercar", accelerator: "CmdOrCtrl+Plus", click: () => zoomBy(0.1) },
          { label: "Acercar", accelerator: "CmdOrCtrl+=", visible: false, acceleratorWorksWhenHidden: true, click: () => zoomBy(0.1) },
          { label: "Alejar", accelerator: "CmdOrCtrl+-", click: () => zoomBy(-0.1) },
          { label: "Tamaño real", accelerator: "CmdOrCtrl+0", click: () => setPref("zoomFactor", 1) },
          { type: "separator" },
          { role: "togglefullscreen", label: "Pantalla completa" },
          ...(!isPackaged ? [{ type: "separator" }, { role: "toggleDevTools", label: "Herramientas de desarrollo" }] : []),
        ],
      },
      {
        label: "Ir",
        submenu: [
          { label: "Atrás", accelerator: isMac ? "Cmd+[" : "Alt+Left", click: () => mainWindow?.webContents.navigationHistory.goBack() },
          { label: "Adelante", accelerator: isMac ? "Cmd+]" : "Alt+Right", click: () => mainWindow?.webContents.navigationHistory.goForward() },
          { label: "Inicio", accelerator: isMac ? "Cmd+Shift+H" : "Alt+Home", click: () => goTo(startRoute) },
          ...(goItems.length ? [{ type: "separator" }, ...goItems] : []),
        ],
      },
      {
        label: "Ventana",
        submenu: [{ role: "minimize", label: "Minimizar" }, { role: "zoom", label: "Maximizar" }, ...(isMac ? [{ role: "front", label: "Traer todo al frente" }] : [{ role: "close", label: "Cerrar" }])],
      },
      {
        label: "Ayuda",
        submenu: [
          { label: "Manual de usuario", accelerator: "F1", click: showManual },
          ...(updaterConfig.enabled ? [{ label: "Buscar actualizaciones…", click: () => checkForUpdates(true) }] : []),
          ...(isMac ? [] : [{ type: "separator" }, { label: `Acerca de ${productName}`, click: showAbout }]),
        ],
      },
    ];
    const finalTemplate = hooks.extendMenu?.(baseTemplate, { goTo, app, runtime }) || baseTemplate;
    Menu.setApplicationMenu(Menu.buildFromTemplate(finalTemplate));
  }

  function registerIpcHandlers() {
    ipcMain.handle("seip:get-version", () => app.getVersion());
    ipcMain.handle("seip:get-userdata-path", () => app.getPath("userData"));
    ipcMain.handle("seip:open-external", (_ev, url) => (typeof url === "string" ? openExternalSafe(url) : false));
    ipcMain.handle("seip:open-userdata", () => shell.openPath(app.getPath("userData")));
    ipcMain.handle("seip:select-file", async (_ev, opts = {}) => {
      const res = await dialog.showOpenDialog(mainWindow, {
        properties: ["openFile"],
        filters: Array.isArray(opts.filters) ? opts.filters : undefined,
      });
      return res.canceled ? null : res.filePaths;
    });
    ipcMain.handle("seip:prefs-get", () => publicPrefs());
    ipcMain.handle("seip:prefs-set", (_ev, key, value) => setPref(String(key), value));
    ipcMain.handle("seip:app-info", () => ({ name: productName, version: app.getVersion(), userData: app.getPath("userData") }));
    ipcMain.handle("seip:show", (_ev, what) => {
      if (what === "manual") showManual();
      else if (what === "about") showAbout();
      else if (what === "preferences") showPreferences();
    });
    ipcMain.handle("seip:check-updates", () => checkForUpdates(false));
    ipcMain.handle("seip:install-update", () => installDownloadedUpdate());
    hooks.registerIpc?.(ipcMain, { app, mainWindow: () => mainWindow, goTo, runtime });
  }

  app.whenReady().then(async () => {
    try {
      await hooks.beforeStart?.({ app, runtime });
      loadPrefs();
      registerIpcHandlers();
      buildMenu();
      baseUrl = useBundledServer ? await startServer() : process.env.DEV_URL || "http://localhost:3000";
      createWindow();
      await initUpdater();
      app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
      });
    } catch (err) {
      const res = dialog.showMessageBoxSync({
        type: "error",
        title: `Error al iniciar ${productName}`,
        message: String(err?.message || err),
        buttons: ["Abrir carpeta de datos", "Cerrar"],
        defaultId: 1,
      });
      if (res === 0) shell.openPath(app.getPath("userData"));
      app.quit();
    }
  });

  app.on("before-quit", (event) => {
    if (quitting) return;
    quitting = true;
    if (serverProcess) {
      event.preventDefault();
      stopServerGracefully().finally(() => app.quit());
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}

export default startSeipDesktop;
