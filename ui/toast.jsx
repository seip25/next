"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "./utils";

const ToastContext = createContext(null);
const emitter = typeof window !== "undefined" ? (window.__seip_ui_toast ??= new EventTarget()) : null;
let counter = 0;

const tones = {
  default: "",
  success: "tone-success",
  error: "tone-error",
  warning: "tone-warning",
  info: "tone-info",
  loading: "",
};

const icons = {
  success: <path d="M16.7 5.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 1.4-1.4L8 12.6l7.3-7.3a1 1 0 0 1 1.4 0Z" />,
  error: <path d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM8.7 7.3a1 1 0 0 0-1.4 1.4L8.6 10l-1.3 1.3a1 1 0 1 0 1.4 1.4l1.3-1.3 1.3 1.3a1 1 0 0 0 1.4-1.4L11.4 10l1.3-1.3a1 1 0 0 0-1.4-1.4L10 8.6 8.7 7.3Z" />,
  warning: <path d="M8.3 2.9a2 2 0 0 1 3.4 0l6.1 10.6A2 2 0 0 1 16.1 16.5H3.9a2 2 0 0 1-1.7-3L8.3 2.9ZM10 7a1 1 0 0 0-1 1v3a1 1 0 1 0 2 0V8a1 1 0 0 0-1-1Zm0 8a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" />,
  info: <path d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm1-11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Zm-2 2a1 1 0 0 0 0 2v3a1 1 0 0 0 1 1h1a1 1 0 1 0 0-2V10a1 1 0 0 0-1-1H9Z" />,
};
const iconColor = {
  success: "text-success",
  error: "text-danger",
  warning: "text-warning",
  info: "text-info",
};

const positionStyles = {
  "top-right": { top: "1rem", right: "1rem", alignItems: "flex-end" },
  "top-left": { top: "1rem", left: "1rem", alignItems: "flex-start" },
  "top-center": { top: "1rem", left: "50%", transform: "translateX(-50%)", alignItems: "center" },
  "bottom-right": { bottom: "1rem", right: "1rem", alignItems: "flex-end" },
  "bottom-left": { bottom: "1rem", left: "1rem", alignItems: "flex-start" },
  "bottom-center": { bottom: "1rem", left: "50%", transform: "translateX(-50%)", alignItems: "center" },
};

function ToastItem({ t, onDismiss }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (t.type === "loading" || t.duration === Infinity || paused) return;
    const timer = setTimeout(() => onDismiss(t.id), t.duration);
    return () => clearTimeout(timer);
  }, [t, paused, onDismiss]);

  return (
    <div
      role={t.type === "error" ? "alert" : "status"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={cn("seip-toast-card", tones[t.type] || tones.default)}
    >
      {t.type === "loading" ? (
        <span className="spinner-border spinner-border-sm text-secondary mt-1 flex-shrink-0" aria-hidden="true" />
      ) : icons[t.type] ? (
        <svg className={cn("mt-1 flex-shrink-0", iconColor[t.type])} width="18" height="18" viewBox="0 0 20 20" fill="currentColor" fillRule="evenodd" clipRule="evenodd" aria-hidden="true">
          {icons[t.type]}
        </svg>
      ) : null}
      <div className="flex-grow-1">
        <div className="fw-medium">{t.message}</div>
        {t.description && <div className="mt-1 small text-body-secondary">{t.description}</div>}
        {t.action && (
          <button
            type="button"
            className="btn btn-flat btn-flat-primary seip-btn-xs mt-2 px-1"
            onClick={() => {
              t.action.onClick?.();
              onDismiss(t.id);
            }}
          >
            {t.action.label}
          </button>
        )}
      </div>
      <button type="button" aria-label="Cerrar" onClick={() => onDismiss(t.id)} className="btn-close btn-sm" />
    </div>
  );
}

function Snackbar({ item, onDismiss }) {
  useEffect(() => {
    if (!item || item.duration === Infinity) return;
    const timer = setTimeout(onDismiss, item.duration);
    return () => clearTimeout(timer);
  }, [item, onDismiss]);

  if (!item) return null;
  return (
    <div role="status" aria-live="polite" className="mdl-snackbar is-open">
      <span className="mdl-snackbar-text">{item.message}</span>
      {item.action && (
        <button
          type="button"
          className="mdl-snackbar-action"
          onClick={() => {
            item.action.onClick?.();
            onDismiss();
          }}
        >
          {item.action.label}
        </button>
      )}
    </div>
  );
}

export function ToastProvider({ position = "bottom-right", duration = 4000, max = 5, children }) {
  const [toasts, setToasts] = useState([]);
  const [snack, setSnack] = useState(null);
  const defaults = useRef({ duration });
  defaults.current.duration = duration;

  const dismiss = useCallback((id) => setToasts((list) => (id === undefined ? [] : list.filter((t) => t.id !== id))), []);

  const push = useCallback(
    (type, message, options = {}) => {
      const id = options.id ?? `t${++counter}`;
      const item = { id, type, message, duration: defaults.current.duration, ...options };
      setToasts((list) => {
        const exists = list.some((t) => t.id === id);
        const next = exists ? list.map((t) => (t.id === id ? item : t)) : [...list, item];
        return next.slice(-max);
      });
      return id;
    },
    [max]
  );

  const api = useMemo(() => {
    const toast = (message, options) => push("default", message, options);
    toast.success = (m, o) => push("success", m, o);
    toast.error = (m, o) => push("error", m, o);
    toast.warning = (m, o) => push("warning", m, o);
    toast.info = (m, o) => push("info", m, o);
    toast.loading = (m, o) => push("loading", m, o);
    toast.dismiss = dismiss;
    toast.promise = async (promise, msgs = {}) => {
      const id = push("loading", msgs.loading ?? "Cargando…");
      try {
        const value = await (typeof promise === "function" ? promise() : promise);
        const text = typeof msgs.success === "function" ? msgs.success(value) : msgs.success ?? "Listo";
        push("success", text, { id });
        return value;
      } catch (err) {
        const text = typeof msgs.error === "function" ? msgs.error(err) : msgs.error ?? "Ocurrió un error";
        push("error", text, { id });
        throw err;
      }
    };
    toast.fromResult = (result, okText = "Guardado") => {
      if (!result) return;
      if (result.success === false || result.error || result.errors?.length) {
        const rawMsg = Array.isArray(result.message) ? result.message[0] : result.message;
        const msg = (typeof rawMsg === "string" && rawMsg) || result.errors?.[0]?.message || "Revisa los datos";
        return push("error", msg);
      }
      const okMsg = Array.isArray(result.message) ? result.message[0] : result.message;
      return push("success", typeof okMsg === "string" && okMsg ? okMsg : okText);
    };
    const snackbar = {
      show: (message, options = {}) => setSnack({ message, duration: 5000, ...options, key: ++counter }),
      dismiss: () => setSnack(null),
    };
    return { toast, snackbar };
  }, [push, dismiss]);

  useEffect(() => {
    if (!emitter) return;
    const onToast = (e) => {
      const { type, message, options } = e.detail;
      if (type === "snackbar") api.snackbar.show(message, options);
      else if (type === "dismiss") api.toast.dismiss(message);
      else push(type, message, options);
    };
    emitter.addEventListener("toast", onToast);
    return () => emitter.removeEventListener("toast", onToast);
  }, [api, push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" className="seip-toast-stack" style={positionStyles[position] || positionStyles["bottom-right"]}>
        {toasts.map((t) => (
          <ToastItem key={t.id} t={t} onDismiss={dismiss} />
        ))}
      </div>
      <Snackbar key={snack?.key} item={snack} onDismiss={api.snackbar.dismiss} />
    </ToastContext.Provider>
  );
}

export function useToastOptional() {
  return useContext(ToastContext)?.toast ?? null;
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast() requires <ToastProvider> or <UIProvider> in a parent layout.");
  return ctx.toast;
}

export function useSnackbar() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useSnackbar() requires <ToastProvider> or <UIProvider> in a parent layout.");
  return ctx.snackbar;
}

const emit = (type) => (message, options) => emitter?.dispatchEvent(new CustomEvent("toast", { detail: { type, message, options } }));

export const toast = Object.assign(emit("default"), {
  success: emit("success"),
  error: emit("error"),
  warning: emit("warning"),
  info: emit("info"),
  loading: emit("loading"),
  dismiss: (id) => emit("dismiss")(id),
  fromResult: (result, okText = "Guardado") => {
    if (!result) return;
    if (result.success === false || result.error || result.errors?.length) {
      const rawMsg = Array.isArray(result.message) ? result.message[0] : result.message;
      const msg = (typeof rawMsg === "string" && rawMsg) || result.errors?.[0]?.message || "Revisa los datos";
      return emit("error")(msg);
    }
    const okMsg = Array.isArray(result.message) ? result.message[0] : result.message;
    return emit("success")(typeof okMsg === "string" && okMsg ? okMsg : okText);
  },
  promise: async (promise, msgs = {}) => {
    const id = `t${++counter}`;
    emit("loading")(msgs.loading ?? "Cargando…", { id });
    try {
      const value = await (typeof promise === "function" ? promise() : promise);
      const text = typeof msgs.success === "function" ? msgs.success(value) : msgs.success ?? "Listo";
      emit("success")(text, { id });
      return value;
    } catch (err) {
      const text = typeof msgs.error === "function" ? msgs.error(err) : msgs.error ?? "Ocurrió un error";
      emit("error")(text, { id });
      throw err;
    }
  },
});
export const snackbar = { show: emit("snackbar") };

export default ToastProvider;
