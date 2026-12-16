// Preferences window (loaded by main/preferences.html, talks to the main process via preload.cjs).
(async () => {
  const api = window.seipDesktop;
  if (!api) return;
  const $ = (id) => document.getElementById(id);

  const render = (prefs) => {
    $("theme").value = prefs.theme || "system";
    $("zoom").value = String(prefs.zoomFactor || 1);
    $("zoomValue").textContent = `${Math.round((prefs.zoomFactor || 1) * 100)}%`;
    $("startMaximized").checked = Boolean(prefs.startMaximized);
    $("rememberWindow").checked = prefs.rememberWindow !== false;
  };

  render(await api.getPreferences());
  const info = await api.getAppInfo();
  document.title = `Preferencias — ${info.name}`;
  $("userData").textContent = info.userData;

  $("theme").addEventListener("change", (e) => api.setPreference("theme", e.target.value));
  $("zoom").addEventListener("input", (e) => api.setPreference("zoomFactor", Number(e.target.value)));
  $("startMaximized").addEventListener("change", (e) => api.setPreference("startMaximized", e.target.checked));
  $("rememberWindow").addEventListener("change", (e) => api.setPreference("rememberWindow", e.target.checked));
  $("openData").addEventListener("click", () => api.openUserDataFolder());
  api.onPreferencesChanged(render);
})();
