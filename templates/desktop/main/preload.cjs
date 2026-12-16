// Sandboxed preloads must be CommonJS (desktop/package.json is "type": "module", hence .cjs).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("seipDesktop", {
  isDesktop: true,
  platform: process.platform,
  getAppVersion: () => ipcRenderer.invoke("seip:get-version"),
  getAppInfo: () => ipcRenderer.invoke("seip:app-info"),
  getUserDataPath: () => ipcRenderer.invoke("seip:get-userdata-path"),
  openUserDataFolder: () => ipcRenderer.invoke("seip:open-userdata"),
  openExternal: (url) => ipcRenderer.invoke("seip:open-external", url),
  selectFile: (options) => ipcRenderer.invoke("seip:select-file", options),
  showManual: () => ipcRenderer.invoke("seip:show", "manual"),
  showAbout: () => ipcRenderer.invoke("seip:show", "about"),
  showPreferences: () => ipcRenderer.invoke("seip:show", "preferences"),
  getPreferences: () => ipcRenderer.invoke("seip:prefs-get"),
  setPreference: (key, value) => ipcRenderer.invoke("seip:prefs-set", key, value),
  onPreferencesChanged: (callback) => {
    const listener = (_event, prefs) => callback(prefs);
    ipcRenderer.on("seip:prefs-changed", listener);
    return () => ipcRenderer.removeListener("seip:prefs-changed", listener);
  },
  checkForUpdates: () => ipcRenderer.invoke("seip:check-updates"),
  installUpdate: () => ipcRenderer.invoke("seip:install-update"),
  onUpdateStatus: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("seip:update-status", listener);
    return () => ipcRenderer.removeListener("seip:update-status", listener);
  },
});
