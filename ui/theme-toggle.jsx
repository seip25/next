"use client";
import { useCallback, useEffect, useState } from "react";
import { cn } from "./utils";

const STORAGE_KEY = "seip-ui-theme";
const THEME_EVENT = "seip-theme-change";

/**
 * Inline anti-FOUC script to put inside `<head>` of `app/layout.js`:
 *   <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
 * Applies Bootstrap 5.3 / @seip/bootstrap-material `data-bs-theme` ("light" | "dark" | "auto").
 */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(STORAGE_KEY)});var r=document.documentElement;var m=(t==="dark"||t==="light")?t:"auto";r.setAttribute("data-bs-theme",m);}catch(e){}})();`;

function applyThemeAttribute(mode) {
  if (typeof document === "undefined") return;
  const target = mode === "dark" || mode === "light" ? mode : "auto";
  if (typeof window !== "undefined" && window.MDL?.setColorScheme) {
    window.MDL.setColorScheme(target);
  } else {
    document.documentElement.setAttribute("data-bs-theme", target);
  }
}

/**
 * Hook for reading and updating theme preference (`"system" | "light" | "dark"`).
 * Synchronizes across tabs and updates `data-bs-theme` for Bootstrap 5.3 + @seip/bootstrap-material.
 */
export function useTheme(storageKey = STORAGE_KEY) {
  const [theme, setThemeState] = useState("system");
  const [resolved, setResolved] = useState("light");

  const computeResolved = useCallback((mode) => {
    if (mode === "dark" || mode === "light") return mode;
    if (typeof window === "undefined") return "light";
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }, []);

  useEffect(() => {
    let saved = "system";
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw === "light" || raw === "dark" || raw === "system") saved = raw;
    } catch {}
    setThemeState(saved);
    applyThemeAttribute(saved);
    setResolved(computeResolved(saved));

    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onMq = () => {
      let current = "system";
      try {
        current = localStorage.getItem(storageKey) || "system";
      } catch {}
      if (current === "system") setResolved(computeResolved("system"));
    };
    const onStorage = (e) => {
      if (e.key !== storageKey) return;
      const next = e.newValue === "dark" || e.newValue === "light" ? e.newValue : "system";
      setThemeState(next);
      applyThemeAttribute(next);
      setResolved(computeResolved(next));
    };
    const onThemeEvent = (e) => {
      if (e.detail?.storageKey !== storageKey) return;
      const next = e.detail?.mode === "dark" || e.detail?.mode === "light" ? e.detail.mode : "system";
      setThemeState(next);
      setResolved(computeResolved(next));
    };

    mq?.addEventListener?.("change", onMq);
    window.addEventListener("storage", onStorage);
    window.addEventListener(THEME_EVENT, onThemeEvent);
    return () => {
      mq?.removeEventListener?.("change", onMq);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(THEME_EVENT, onThemeEvent);
    };
  }, [storageKey, computeResolved]);

  const setTheme = useCallback(
    (next) => {
      const mode = next === "dark" || next === "light" ? next : "system";
      setThemeState(mode);
      applyThemeAttribute(mode);
      setResolved(computeResolved(mode));
      try {
        if (mode === "system") localStorage.removeItem(storageKey);
        else localStorage.setItem(storageKey, mode);
      } catch {}
      try {
        window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: { storageKey, mode } }));
      } catch {}
    },
    [storageKey, computeResolved]
  );

  const toggle = useCallback(() => {
    setTheme(resolved === "dark" ? "light" : "dark");
  }, [resolved, setTheme]);

  return { theme, resolved, setTheme, toggle };
}

const SunIcon = () => (
  <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path d="M10 2a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 10 2ZM10 15a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 10 15ZM10 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM15.657 5.404a.75.75 0 1 0-1.06-1.06l-1.061 1.06a.75.75 0 0 0 1.06 1.06l1.06-1.06ZM6.464 14.596a.75.75 0 1 0-1.06-1.06l-1.06 1.06a.75.75 0 0 0 1.06 1.06l1.06-1.06ZM18 10a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 18 10ZM5 10a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 5 10ZM14.596 15.657a.75.75 0 0 0 1.06-1.06l-1.06-1.061a.75.75 0 1 0-1.06 1.06l1.06 1.06ZM5.404 6.464a.75.75 0 0 0 1.06-1.06l-1.06-1.06a.75.75 0 1 0-1.061 1.06l1.06 1.06Z" />
  </svg>
);

const MoonIcon = () => (
  <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M7.455 2.004a.75.75 0 0 1 .26.77 7 7 0 0 0 9.958 7.967.75.75 0 0 1 1.067.853A8.5 8.5 0 1 1 6.647 1.921a.75.75 0 0 1 .808.083Z" clipRule="evenodd" />
  </svg>
);

const SystemIcon = () => (
  <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M2 4.25A2.25 2.25 0 0 1 4.25 2h11.5A2.25 2.25 0 0 1 18 4.25v8.5A2.25 2.25 0 0 1 15.75 15h-3.105a3.501 3.501 0 0 0 1.1 1.677A.75.75 0 0 1 13.26 18H6.74a.75.75 0 0 1-.484-1.323A3.501 3.501 0 0 0 7.355 15H4.25A2.25 2.25 0 0 1 2 12.75v-8.5Zm1.5 0a.75.75 0 0 1 .75-.75h11.5a.75.75 0 0 1 .75.75v7.5a.75.75 0 0 1-.75.75H4.25a.75.75 0 0 1-.75-.75v-7.5Z" clipRule="evenodd" />
  </svg>
);

/**
 * Material Theme switcher (`variant="icon"` toggles light/dark; `variant="segmented"` picks light/system/dark).
 */
export function ThemeToggle({ variant = "icon", className, storageKey = STORAGE_KEY }) {
  const { theme, resolved, setTheme, toggle } = useTheme(storageKey);

  if (variant === "segmented") {
    const modes = [
      { id: "light", label: "Claro", icon: <SunIcon /> },
      { id: "system", label: "Sistema", icon: <SystemIcon /> },
      { id: "dark", label: "Oscuro", icon: <MoonIcon /> },
    ];
    return (
      <div role="group" aria-label="Tema de apariencia" className={cn("btn-group btn-group-sm", className)}>
        {modes.map((m) => {
          const active = theme === m.id;
          return (
            <button
              key={m.id}
              type="button"
              aria-label={m.label}
              aria-pressed={active}
              title={m.label}
              onClick={() => setTheme(m.id)}
              className={cn("btn seip-btn-xs", active ? "btn-primary" : "seip-btn-outline")}
            >
              {m.icon}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={resolved === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
      title={resolved === "dark" ? "Tema claro" : "Tema oscuro"}
      className={cn("btn btn-icon", className)}
    >
      {resolved === "dark" ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}

export default ThemeToggle;
