"use client";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { cn, lockBodyScroll } from "./utils";
import { Button } from "./button";

const sizes = {
  sm: "seip-dialog-sm",
  md: "seip-dialog-md",
  lg: "seip-dialog-lg",
  xl: "seip-dialog-xl",
  full: "seip-dialog-full",
};

/**
 * Modal built on native <dialog> styled with Bootstrap 5 + @seip/bootstrap-material.
 */
export function Modal({ open, onClose, title, description, footer, size = "md", dismissible = true, className, children }) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    return lockBodyScroll();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (dismissible) onClose?.();
      }}
      onClick={(e) => {
        if (dismissible && e.target === ref.current) onClose?.();
      }}
      aria-labelledby={title ? titleId : undefined}
      className={cn("seip-dialog", sizes[size] || sizes.md, className)}
    >
      {open && (
        <div className="modal-content d-flex flex-column" style={{ maxHeight: "calc(100dvh - 4rem)" }}>
          {(title || dismissible) && (
            <div className="modal-header d-flex align-items-start justify-content-between gap-3">
              <div className="flex-grow-1">
                {title && <h2 id={titleId} className="modal-title mb-0">{title}</h2>}
                {description && <p className="mb-0 mt-1 small text-body-secondary">{description}</p>}
              </div>
              {dismissible && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Cerrar"
                  className="btn-close flex-shrink-0 ms-auto"
                />
              )}
            </div>
          )}
          {children != null && children !== false ? (
            <div className="modal-body flex-grow-1 overflow-auto small">{children}</div>
          ) : (
            <div className="py-2" />
          )}
          {footer && <div className="modal-footer flex-wrap gap-2">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/** Convenience state hook: const modal = useDisclosure(); */
export function useDisclosure(initial = false) {
  const [open, setOpen] = useState(initial);
  return {
    open,
    onOpen: useCallback(() => setOpen(true), []),
    close: useCallback(() => setOpen(false), []),
    toggle: useCallback(() => setOpen((v) => !v), []),
    setOpen,
  };
}

const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const resolver = useRef(null);

  const confirm = useCallback((options = {}) => {
    return new Promise((resolve) => {
      resolver.current = resolve;
      setState(typeof options === "string" ? { title: options } : options);
    });
  }, []);

  const finish = (value) => {
    resolver.current?.(value);
    resolver.current = null;
    setState(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal
        open={Boolean(state)}
        onClose={() => finish(false)}
        size="sm"
        title={state?.title ?? "¿Estás seguro?"}
        description={state?.description}
        footer={
          <>
            <Button variant="flat" onClick={() => finish(false)}>{state?.cancelText ?? "Cancelar"}</Button>
            <Button variant={state?.danger ? "danger-ghost" : "flat-primary"} onClick={() => finish(true)} autoFocus>
              {state?.confirmText ?? "Aceptar"}
            </Button>
          </>
        }
      >
        {state?.content}
      </Modal>
    </ConfirmContext.Provider>
  );
}

export function useConfirmOptional() {
  return useContext(ConfirmContext);
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm() requires <ConfirmProvider> or <UIProvider> in a parent layout.");
  return ctx;
}

export default Modal;
