"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cn, focusRing, lockBodyScroll } from "./utils";

/**
 * Command Palette (Ctrl+K / Cmd+K) built on native `<dialog>`.
 * Supports grouped actions, keyboard navigation, search filtering, and Next.js navigation (`href`).
 *
 * @example
 * <CommandPalette
 *   items={[
 *     { group: "Navegación", label: "Dashboard", href: "/dashboard", shortcut: "G D" },
 *     { group: "Acciones", label: "Nuevo usuario", onSelect: () => openModal() },
 *   ]}
 * />
 */
export function CommandPalette({
  items = [],
  open: controlledOpen,
  onOpenChange,
  shortcutKey = "k",
  placeholder = "Buscar comando o página…",
  emptyText = "No se encontraron comandos.",
  className,
}) {
  const router = useRouter();
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const titleId = useId();

  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;

  const setOpen = (next) => {
    const value = typeof next === "function" ? next(open) : next;
    if (!isControlled) setInternalOpen(value);
    onOpenChange?.(value);
  };

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  // Global Cmd+K / Ctrl+K shortcut.
  useEffect(() => {
    if (!shortcutKey) return;
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === shortcutKey.toLowerCase()) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcutKey, open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      setQuery("");
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
    if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    return lockBodyScroll();
  }, [open]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return items;
    return items.filter((item) => {
      const haystack = [item.label, item.group, item.description, ...(item.keywords || [])]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [items, query]);

  const grouped = useMemo(() => {
    const map = new Map();
    filtered.forEach((item, flatIdx) => {
      const g = item.group || "General";
      if (!map.has(g)) map.set(g, []);
      map.get(g).push({ ...item, _idx: flatIdx });
    });
    return [...map.entries()];
  }, [filtered]);

  const runItem = (item) => {
    if (!item || item.disabled) return;
    setOpen(false);
    if (item.onSelect) {
      item.onSelect(item);
    } else if (item.href) {
      if (/^https?:\/\//i.test(item.href)) {
        window.location.href = item.href;
      } else {
        router.push(item.href);
      }
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length === 0 ? 0 : (i + 1) % filtered.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length === 0 ? 0 : (i - 1 + filtered.length) % filtered.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered[activeIndex]) runItem(filtered[activeIndex]);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        setOpen(false);
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) setOpen(false);
      }}
      className={cn(
        "mx-auto mt-[12vh] w-[calc(100%-2rem)] max-w-xl rounded-ui border border-border bg-surface p-0 text-fg shadow-2xl open:animate-ui-pop-in",
        className
      )}
    >
      {open && (
        <div className="flex max-h-[70dvh] flex-col">
          <h2 id={titleId} className="sr-only">Paleta de comandos</h2>
          <div className="flex items-center gap-2 border-b border-border px-3.5 py-2.5">
            <svg className="size-4 shrink-0 text-muted" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fillRule="evenodd" d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM2 9a7 7 0 1 1 12.45 4.39l3.08 3.08a.75.75 0 1 1-1.06 1.06l-3.08-3.08A7 7 0 0 1 2 9Z" clipRule="evenodd" />
            </svg>
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              aria-label={placeholder}
              className="flex-1 bg-transparent text-sm text-fg placeholder:text-muted outline-none"
            />
            <kbd className="rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-muted">ESC</kbd>
          </div>

          <div className="flex-1 overflow-y-auto p-2" role="listbox">
            {grouped.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted">{emptyText}</p>
            ) : (
              grouped.map(([groupName, groupItems]) => (
                <div key={groupName} className="mb-2 last:mb-0">
                  <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                    {groupName}
                  </div>
                  {groupItems.map((item) => {
                    const isActive = item._idx === activeIndex;
                    return (
                      <button
                        key={item.id || `${groupName}-${item.label}-${item._idx}`}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        disabled={item.disabled}
                        onMouseEnter={() => setActiveIndex(item._idx)}
                        onClick={() => runItem(item)}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors disabled:opacity-50",
                          focusRing,
                          isActive ? "bg-primary/10 text-primary" : "text-fg hover:bg-surface-2"
                        )}
                      >
                        {item.icon && <span className="shrink-0 text-muted">{item.icon}</span>}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{item.label}</span>
                          {item.description && <span className="block truncate text-xs text-muted">{item.description}</span>}
                        </span>
                        {item.shortcut && (
                          <kbd className="rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[11px] text-muted">
                            {item.shortcut}
                          </kbd>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}

export default CommandPalette;
