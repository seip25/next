"use client";
import { useId, useRef, useState } from "react";
import { cn } from "./utils";

/**
 * Accessible Material Tabs (Bootstrap .nav-tabs.mdl-tabs or .nav-pills).
 */
export function Tabs({ tabs = [], value, defaultValue, onChange, variant = "underline", className, panelClassName }) {
  const baseId = useId();
  const [internal, setInternal] = useState(defaultValue ?? tabs[0]?.id);
  const active = value ?? internal;
  const refs = useRef({});

  const select = (id) => {
    if (value === undefined) setInternal(id);
    onChange?.(id);
  };

  const onKeyDown = (e) => {
    const enabled = tabs.filter((t) => !t.disabled);
    const idx = enabled.findIndex((t) => t.id === active);
    let next = null;
    if (e.key === "ArrowRight") next = enabled[(idx + 1) % enabled.length];
    if (e.key === "ArrowLeft") next = enabled[(idx - 1 + enabled.length) % enabled.length];
    if (e.key === "Home") next = enabled[0];
    if (e.key === "End") next = enabled[enabled.length - 1];
    if (next) {
      e.preventDefault();
      select(next.id);
      refs.current[next.id]?.focus();
    }
  };

  const current = tabs.find((t) => t.id === active);

  return (
    <div className={className}>
      <div
        role="tablist"
        onKeyDown={onKeyDown}
        className={cn(
          "nav flex-nowrap overflow-x-auto",
          variant === "underline" ? "nav-tabs mdl-tabs" : "nav-pills gap-1"
        )}
      >
        {tabs.map((t) => {
          const selected = t.id === active;
          return (
            <button
              key={t.id}
              ref={(el) => (refs.current[t.id] = el)}
              role="tab"
              type="button"
              id={`${baseId}-tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              disabled={t.disabled}
              onClick={() => select(t.id)}
              className={cn("nav-link d-inline-flex align-items-center gap-2 text-nowrap", selected && "active")}
            >
              {t.label}
              {t.badge}
            </button>
          );
        })}
      </div>
      {current?.content !== undefined && (
        <div
          role="tabpanel"
          id={`${baseId}-panel-${active}`}
          aria-labelledby={`${baseId}-tab-${active}`}
          tabIndex={0}
          className={cn("pt-3", panelClassName)}
        >
          {current.content}
        </div>
      )}
    </div>
  );
}

export default Tabs;
