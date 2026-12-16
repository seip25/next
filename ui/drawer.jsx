"use client";
import { useEffect, useId, useRef } from "react";
import { cn, lockBodyScroll } from "./utils";

const placements = {
  right: "seip-drawer-right",
  left: "seip-drawer-left",
  bottom: "seip-drawer-bottom",
  top: "seip-drawer-top",
};

/**
 * Side panel / bottom sheet on native <dialog> styled for Bootstrap 5 + @seip/bootstrap-material.
 */
export function Drawer({ open, onClose, side = "right", title, footer, className, children }) {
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
        onClose?.();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose?.();
      }}
      aria-labelledby={title ? titleId : undefined}
      className={cn("seip-drawer", placements[side] || placements.right, className)}
    >
      {open && (
        <div className="d-flex flex-column h-100">
          {side === "bottom" && (
            <div className="mx-auto mt-2 rounded-pill bg-secondary-subtle" style={{ width: "2.5rem", height: "5px" }} aria-hidden="true" />
          )}
          <div className="d-flex align-items-center justify-content-between gap-3 border-bottom px-3 py-3">
            <h2 id={titleId} className="h6 mb-0 fw-semibold">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Cerrar" className="btn-close" />
          </div>
          <div className="flex-grow-1 overflow-auto p-3 small">{children}</div>
          {footer && (
            <div className="d-flex flex-wrap justify-content-end gap-2 border-top px-3 py-2">
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

export default Drawer;
