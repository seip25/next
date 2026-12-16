"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { cn } from "./utils";

/**
 * Material Dropdown menu (closes on outside click and Esc).
 */
export function Dropdown({ trigger, items = [], align = "end", className, menuClassName }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (!root.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const itemClass = (item) => cn("seip-menu-item", item.danger && "text-danger");

  return (
    <div ref={root} className={cn("position-relative d-inline-block", className)}>
      <span onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}>
        {trigger}
      </span>
      {open && (
        <div
          role="menu"
          className={cn("seip-menu", align === "end" ? "end-0" : "start-0", menuClassName)}
        >
          {items.map((item, i) => {
            if (item.type === "separator") {
              return <hr key={i} className="dropdown-divider my-1" role="separator" />;
            }
            if (item.type === "label") {
              return <div key={i} className="px-2 py-1 small fw-semibold text-body-secondary">{item.label}</div>;
            }
            const content = (
              <>
                {item.icon}
                <span className="flex-grow-1">{item.label}</span>
                {item.shortcut && <kbd className="small text-body-secondary">{item.shortcut}</kbd>}
              </>
            );
            if (item.href) {
              const external = /^(https?:|mailto:|tel:)/i.test(item.href) || item.target === "_blank";
              const rel = item.target === "_blank" ? item.rel || "noopener noreferrer" : item.rel;
              return external ? (
                <a key={i} role="menuitem" href={item.href} target={item.target} rel={rel} className={itemClass(item)} onClick={() => setOpen(false)}>
                  {content}
                </a>
              ) : (
                <Link key={i} role="menuitem" href={item.href} target={item.target} className={itemClass(item)} onClick={() => setOpen(false)}>
                  {content}
                </Link>
              );
            }
            return (
              <button
                key={i}
                role="menuitem"
                type="button"
                disabled={item.disabled}
                className={itemClass(item)}
                onClick={() => {
                  setOpen(false);
                  item.onClick?.();
                }}
              >
                {content}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default Dropdown;
