"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "./utils";
import { Field } from "./input";

function normalizeOption(opt) {
  if (typeof opt === "string" || typeof opt === "number") {
    return { value: String(opt), label: String(opt) };
  }
  return {
    value: String(opt?.value ?? ""),
    label: String(opt?.label ?? opt?.value ?? ""),
    description: opt?.description,
    disabled: Boolean(opt?.disabled),
  };
}

/**
 * Searchable Select / Autocomplete styled with Bootstrap 5 + @seip/bootstrap-material.
 */
export function Combobox({
  name,
  id,
  label,
  hint,
  error,
  required,
  disabled,
  options = [],
  value: controlledValue,
  defaultValue = "",
  onChange,
  placeholder = "Seleccionar…",
  searchPlaceholder = "Buscar…",
  emptyText = "Sin coincidencias",
  clearable = true,
  className,
}) {
  const autoId = useId();
  const fieldId = id || autoId;
  const listboxId = `${fieldId}-listbox`;
  const rootRef = useRef(null);
  const searchRef = useRef(null);

  const [internalValue, setInternalValue] = useState(String(defaultValue ?? ""));
  const isControlled = controlledValue !== undefined;
  const currentValue = isControlled ? String(controlledValue ?? "") : internalValue;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const normalized = useMemo(() => options.map(normalizeOption), [options]);
  const selectedOption = useMemo(
    () => normalized.find((o) => o.value === currentValue) || null,
    [normalized, currentValue]
  );

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return normalized;
    return normalized.filter(
      (o) =>
        o.label.toLowerCase().includes(term) ||
        o.value.toLowerCase().includes(term) ||
        (o.description && o.description.toLowerCase().includes(term))
    );
  }, [normalized, query]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(0);
    const frame = requestAnimationFrame(() => searchRef.current?.focus());
    const onDown = (e) => {
      if (!rootRef.current?.contains(e.target)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  const selectOption = (opt) => {
    if (opt?.disabled) return;
    const nextVal = opt ? opt.value : "";
    if (!isControlled) setInternalValue(nextVal);
    onChange?.(nextVal, opt || null);
    setOpen(false);
    setQuery("");
  };

  const handleKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      setQuery("");
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((idx) => (filtered.length === 0 ? 0 : (idx + 1) % filtered.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((idx) => (filtered.length === 0 ? 0 : (idx - 1 + filtered.length) % filtered.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = filtered[activeIndex];
      if (target && !target.disabled) selectOption(target);
    }
  };

  return (
    <Field id={fieldId} label={label} hint={hint} error={error} required={required} className={className}>
      <div ref={rootRef} className="position-relative">
        {name && <input type="hidden" name={name} value={currentValue} />}
        <button
          id={fieldId}
          type="button"
          role="combobox"
          disabled={disabled}
          aria-expanded={open}
          aria-controls={listboxId}
          aria-invalid={error ? true : undefined}
          onClick={() => !disabled && setOpen((v) => !v)}
          className={cn(
            "form-control d-flex align-items-center justify-content-between gap-2 text-start",
            error && "is-invalid",
            !selectedOption && "text-body-secondary"
          )}
        >
          <span className="text-truncate">{selectedOption ? selectedOption.label : placeholder}</span>
          <span className="d-flex align-items-center gap-1 flex-shrink-0 text-body-secondary">
            {clearable && selectedOption && !disabled && (
              <span
                role="button"
                tabIndex={-1}
                aria-label="Limpiar selección"
                onClick={(e) => {
                  e.stopPropagation();
                  selectOption(null);
                }}
                className="px-1"
              >
                ✕
              </span>
            )}
            <svg width="16" height="16" style={{ transform: open ? "rotate(180deg)" : undefined, transition: "transform 150ms ease" }} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fillRule="evenodd" d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z" clipRule="evenodd" />
            </svg>
          </span>
        </button>

        {open && (
          <div className="seip-menu w-100 p-2">
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="form-control form-control-sm mb-2"
            />
            <ul id={listboxId} role="listbox" className="list-unstyled mb-0 overflow-auto" style={{ maxHeight: "14rem" }}>
              {filtered.length === 0 ? (
                <li className="px-2 py-2 text-center small text-body-secondary">{emptyText}</li>
              ) : (
                filtered.map((opt, idx) => {
                  const isSelected = opt.value === currentValue;
                  const isActive = idx === activeIndex;
                  return (
                    <li key={opt.value} role="option" aria-selected={isSelected}>
                      <button
                        type="button"
                        disabled={opt.disabled}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => selectOption(opt)}
                        className={cn(
                          "seip-menu-item justify-content-between",
                          isActive && "active",
                          isSelected && "fw-semibold text-primary"
                        )}
                      >
                        <span className="flex-grow-1 text-truncate">
                          <span className="d-block text-truncate">{opt.label}</span>
                          {opt.description && <span className="d-block text-truncate small text-body-secondary">{opt.description}</span>}
                        </span>
                        {isSelected && (
                          <svg width="16" height="16" className="flex-shrink-0 text-primary" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                            <path fillRule="evenodd" d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z" clipRule="evenodd" />
                          </svg>
                        )}
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        )}
      </div>
    </Field>
  );
}

export default Combobox;
