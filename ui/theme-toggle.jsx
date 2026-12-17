"use client";
import { useCallback, useEffect, useState } from "react";
import { cn, focusRing } from "./utils";

const STORAGE_KEY = "seip-ui-theme";

/**
 * Inline anti-FOUC script to put inside `<head>` of `app/layout.js`:
 *   <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
 * Applies `.dark` or `.light` on `<html>` before first paint so dark mode never flashes.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(STORAGE_KEY)});var r=document.documentElement;if(t==="dark"){r.classList.add("dark");r.classList.remove("light");}else if(t==="light"){r.classList.add("light");r.classList.remove("dark");}}catch(e){}})();`;

function applyThemeClass(mode) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (mode === "dark") {
    root.classList.add("dark");
    root.classList.remove("light");
  } else if (mode === "light") {
    root.classList.add("light");
    root.classList.remove("dark");
  } else {
    root.classList.remove("dark", "light");
  }
}

/**
 * Hook for reading and updating theme preference (`"system" | "light" | "dark"`).
 * Synchronizes across tabs and matches `ui/theme.css` (`.dark` / `.light` on `<html>`).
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
    applyThemeClass(saved);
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
      applyThemeClass(next);
      setResolved(computeResolved(next));
    };
    const onThemeEvent = (e) => {
      const raw = e?.detail;
      const next = raw === "dark" || raw === "light" ? raw : "system";
      setThemeState(next);
      applyThemeClass(next);
      setResolved(computeResolved(next));
    };

    mq?.addEventListener?.("change", onMq);
    window.addEventListener("storage", onStorage);
    window.addEventListener("seip-theme-change", onThemeEvent);
    return () => {
      mq?.removeEventListener?.("change", onMq);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("seip-theme-change", onThemeEvent);
    };
  }, [storageKey, computeResolved]);

  const setTheme = useCallback(
    (next) => {
      const mode = next === "dark" || next === "light" ? next : "system";
      setThemeState(mode);
      applyThemeClass(mode);
      setResolved(computeResolved(mode));
      try {
        if (mode === "system") localStorage.removeItem(storageKey);
        else localStorage.setItem(storageKey, mode);
      } catch {}
      try {
        window.dispatchEvent(new CustomEvent("seip-theme-change", { detail: mode }));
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
  <svg className="size-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path d="M10 2a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 10 2ZM10 15a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 10 15ZM10 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM15.657 5.404a.75.75 0 1 0-1.06-1.06l-1.061 1.06a.75.75 0 0 0 1.06 1.06l1.06-1.06ZM6.464 14.596a.75.75 0 1 0-1.06-1.06l-1.06 1.06a.75.75 0 0 0 1.06 1.06l1.06-1.06ZM18 10a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 18 10ZM5 10a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 5 10ZM14.596 15.657a.75.75 0 0 0 1.06-1.06l-1.06-1.061a.75.75 0 1 0-1.06 1.06l1.06 1.06ZM5.404 6.464a.75.75 0 0 0 1.06-1.06l-1.06-1.06a.75.75 0 1 0-1.061 1.06l1.06 1.06Z" />
  </svg>
);

const MoonIcon = () => (
  <svg className="size-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M7.455 2.004a.75.75 0 0 1 .26.77 7 7 0 0 0 9.958 7.967.75.75 0 0 1 1.067.853A8.5 8.5 0 1 1 6.647 1.921a.75.75 0 0 1 .808.083Z" clipRule="evenodd" />
  </svg>
);

const SystemIcon = () => (
  <svg className="size-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M2 4.25A2.25 2.25 0 0 1 4.25 2h11.5A2.25 2.25 0 0 1 18 4.25v8.5A2.25 2.25 0 0 1 15.75 15h-3.105a3.501 3.501 0 0 0 1.1 1.677A.75.75 0 0 1 13.26 18H6.74a.75.75 0 0 1-.484-1.323A3.501 3.501 0 0 0 7.355 15H4.25A2.25 2.25 0 0 1 2 12.75v-8.5Zm1.5 0a.75.75 0 0 1 .75-.75h11.5a.75.75 0 0 1 .75.75v7.5a.75.75 0 0 1-.75.75H4.25a.75.75 0 0 1-.75-.75v-7.5Z" clipRule="evenodd" />
  </svg>
);

/**
 * Theme switcher button (`variant="icon"` toggles light/dark; `variant="segmented"` lets user pick light/system/dark).
 * @param {{variant?: "icon"|"segmented", className?: string, storageKey?: string}} props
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
      <div
        role="group"
        aria-label="Tema de apariencia"
        className={cn("inline-flex items-center gap-0.5 rounded-ui border border-border bg-surface-2 p-0.5", className)}
      >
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
              className={cn(
                "inline-flex size-7 items-center justify-center rounded-md transition-colors",
                focusRing,
                active ? "bg-surface text-fg shadow-xs" : "text-muted hover:text-fg"
              )}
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
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-ui border border-border bg-surface text-fg transition-colors hover:bg-surface-2",
        focusRing,
        className
      )}
    >
      {resolved === "dark" ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}

export default ThemeToggle;
