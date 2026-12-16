"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "./utils";
import { Input } from "./input";
import { Select } from "./select";
import { Button, buttonClasses } from "./button";
import { Pagination } from "./pagination";
import { Skeleton } from "./skeleton";
import { EmptyState } from "./empty-state";
import { Spinner } from "./spinner";
import { Dropdown } from "./dropdown";
import { useConfirmOptional } from "./modal";
import { useToastOptional } from "./toast";
import Link from "next/link";

const DEFAULT_LABELS = {
  search: "Buscar…",
  all: "Todos",
  rowsPerPage: "Filas",
  showing: (from, to, total) => `Mostrando ${from}–${to} de ${total}`,
  empty: "Sin resultados",
  emptyDescription: "Prueba con otra búsqueda o quita filtros.",
  export: "Exportar CSV",
  selected: (n) => `${n} seleccionado${n === 1 ? "" : "s"}`,
  clear: "Limpiar filtros",
  actions: "Acciones",
  more: "Más acciones",
};

const getValue = (row, col) => (col.accessor ? col.accessor(row) : row?.[col.key]);

function compare(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (a instanceof Date && b instanceof Date) return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

function toCsv(rows, columns) {
  const esc = (v) => {
    let s = v == null ? "" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const cols = columns.filter((c) => c.export !== false && c.key);
  const head = cols.map((c) => esc(typeof c.header === "string" ? c.header : c.key)).join(",");
  const body = rows.map((r) => cols.map((c) => esc(c.exportValue ? c.exportValue(r) : getValue(r, c))).join(","));
  return "\uFEFF" + [head, ...body].join("\n");
}

function downloadCsv(filename, content) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function queryToSearch(query, baseSearch = "") {
  const params = new URLSearchParams(baseSearch);
  for (const key of [...params.keys()]) {
    if (["q", "page", "limit", "sort", "dir"].includes(key) || key.startsWith("f_")) params.delete(key);
  }
  if (query.search) params.set("q", query.search);
  if (query.page > 1) params.set("page", String(query.page));
  if (query.limit) params.set("limit", String(query.limit));
  if (query.sort) {
    params.set("sort", query.sort);
    params.set("dir", query.dir || "asc");
  }
  for (const [k, v] of Object.entries(query.filters || {})) if (v !== "" && v != null) params.set(`f_${k}`, String(v));
  const s = params.toString();
  return s ? `?${s}` : "";
}

/**
 * Responsive Material DataTable (Bootstrap 5 + @seip/bootstrap-material).
 * Desktop renders `.mdl-table-card` + `.table.mdl-table`; below `md` each row renders as a stacked card.
 */
export function DataTable({
  columns = [],
  data = [],
  rowKey = "id",
  mode = "client",
  total: totalProp,
  query: initialQuery,
  onQueryChange,
  loading: loadingProp = false,
  searchable = true,
  pageSize = 10,
  pageSizeOptions = [10, 25, 50, 100],
  selectable = false,
  onSelectionChange,
  bulkActions,
  actions,
  exportable = false,
  onRowClick,
  emptyState,
  dense = false,
  striped = false,
  stickyHeader = false,
  rowActions,
  rowActionsMode = "auto",
  labels: labelsProp,
  className,
  caption,
}) {
  const labels = { ...DEFAULT_LABELS, ...labelsProp };
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const loading = loadingProp || isPending;

  const [query, setQuery] = useState(() => ({
    page: 1,
    limit: pageSize,
    search: "",
    sort: null,
    dir: "asc",
    filters: {},
    ...initialQuery,
  }));
  const [searchInput, setSearchInput] = useState(query.search || "");
  const [selected, setSelected] = useState(() => new Map());
  const first = useRef(true);
  const syncedFromProp = useRef(false);

  const keyOf = (row, i) => (typeof rowKey === "function" ? rowKey(row) : row?.[rowKey] ?? i);

  const serializedInitial = initialQuery ? JSON.stringify(initialQuery) : "";
  useEffect(() => {
    if (!initialQuery || mode === "client") return;
    const merged = {
      page: 1,
      limit: pageSize,
      search: "",
      sort: null,
      dir: "asc",
      filters: {},
      ...initialQuery,
    };
    setQuery((prev) => {
      if (JSON.stringify(prev) === JSON.stringify(merged)) return prev;
      syncedFromProp.current = true;
      return merged;
    });
    setSearchInput(merged.search || "");
  }, [serializedInitial, mode, pageSize]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (searchInput === (query.search || "")) return;
    const t = setTimeout(() => setQuery((q) => ({ ...q, search: searchInput, page: 1 })), mode === "client" ? 150 : 350);
    return () => clearTimeout(t);
  }, [searchInput]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (syncedFromProp.current) {
      syncedFromProp.current = false;
      return;
    }
    if (mode === "url") {
      startTransition(() => router.replace(`${pathname}${queryToSearch(query, window.location.search)}`, { scroll: false }));
    } else if (mode === "server") {
      onQueryChange?.(query);
    }
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  const processed = useMemo(() => {
    if (mode !== "client") return data;
    let rows = data;
    const term = (query.search || "").trim().toLowerCase();
    if (term) {
      const searchCols = columns.filter((c) => c.searchable !== false && (c.key || c.accessor));
      rows = rows.filter((r) => searchCols.some((c) => String(getValue(r, c) ?? "").toLowerCase().includes(term)));
    }
    for (const [key, value] of Object.entries(query.filters || {})) {
      if (value === "" || value == null) continue;
      const col = columns.find((c) => c.key === key);
      if (!col) continue;
      rows =
        col.filter?.type === "text"
          ? rows.filter((r) => String(getValue(r, col) ?? "").toLowerCase().includes(String(value).toLowerCase()))
          : rows.filter((r) => String(getValue(r, col) ?? "") === String(value));
    }
    if (query.sort) {
      const col = columns.find((c) => c.key === query.sort);
      if (col) {
        const factor = query.dir === "desc" ? -1 : 1;
        rows = [...rows].sort((a, b) => (col.sortFn ? col.sortFn(a, b) : compare(getValue(a, col), getValue(b, col))) * factor);
      }
    }
    return rows;
  }, [data, columns, query, mode]);

  const total = mode === "client" ? processed.length : totalProp ?? data.length;
  const totalPages = Math.max(1, Math.ceil(total / query.limit));
  const page = Math.min(query.page, totalPages);
  const rows = mode === "client" ? processed.slice((page - 1) * query.limit, page * query.limit) : data;
  const from = total === 0 ? 0 : (page - 1) * query.limit + 1;
  const to = Math.min(total, page * query.limit);

  const update = (patch) => setQuery((q) => ({ ...q, ...patch }));
  const toggleSort = (col) => {
    if (!col.sortable) return;
    setQuery((q) =>
      q.sort !== col.key ? { ...q, sort: col.key, dir: "asc" } : q.dir === "asc" ? { ...q, dir: "desc" } : { ...q, sort: null, dir: "asc" }
    );
  };

  const selectedRows = useMemo(() => [...selected.values()], [selected]);
  useEffect(() => {
    onSelectionChange?.(selectedRows);
  }, [selectedRows]); // eslint-disable-line react-hooks/exhaustive-deps
  const pageEntries = rows.map((r, i) => [keyOf(r, i), r]);
  const allOnPage = pageEntries.length > 0 && pageEntries.every(([k]) => selected.has(k));
  const toggleAll = () =>
    setSelected((s) => {
      const next = new Map(s);
      pageEntries.forEach(([k, row]) => (allOnPage ? next.delete(k) : next.set(k, row)));
      return next;
    });
  const toggleOne = (k, row) =>
    setSelected((s) => {
      const next = new Map(s);
      next.has(k) ? next.delete(k) : next.set(k, row);
      return next;
    });
  const clearSelection = () => setSelected(new Map());

  const filterCols = columns.filter((c) => c.filter);
  const hasActiveFilters = Boolean(query.search) || Object.values(query.filters || {}).some((v) => v !== "" && v != null);
  const filterOptions = (col) => {
    if (col.filter.options !== "auto") return col.filter.options || [];
    const values = new Set(data.map((r) => getValue(r, col)).filter((v) => v !== null && v !== undefined && v !== ""));
    return [...values].sort(compare).map(String);
  };

  const align = (col) => (col.align === "right" ? "text-end" : col.align === "center" ? "text-center" : "text-start");
  const cell = (row, col, k) => {
    if (col.isActions) return renderRowActions(row, k);
    const value = getValue(row, col);
    return col.render ? col.render(row, value) : value == null || value === "" ? <span className="text-body-secondary">—</span> : String(value);
  };

  const confirm = useConfirmOptional();
  const toast = useToastOptional();
  const [busy, setBusy] = useState(null);

  const runAction = async (action, row, k) => {
    if (action.confirm) {
      const opts =
        typeof action.confirm === "function"
          ? action.confirm(row)
          : action.confirm === true
            ? { title: `¿${action.label}?` }
            : action.confirm;
      const full = { danger: action.danger, confirmText: action.label, ...opts };
      const ok = confirm ? await confirm(full) : window.confirm(full.title || `¿${action.label}?`);
      if (!ok) return;
    }
    setBusy(`${k}:${action.label}`);
    try {
      const result = await action.onClick?.(row);
      const isResult = result && typeof result === "object" && ("success" in result || "errors" in result || "message" in result);
      if (toast && isResult) toast.fromResult(result, action.successMessage);
      else if (toast && action.successMessage) toast.success(action.successMessage);
      const failed = isResult && (result.success === false || result.errors?.length);
      if (!failed && mode !== "client" && action.refresh !== false) startTransition(() => router.refresh());
    } catch (err) {
      if (toast) toast.error(err?.message || "Ocurrió un error");
      else console.error(err);
    } finally {
      setBusy(null);
    }
  };

  const renderRowActions = (row, k, forceButtons = false) => {
    const list = (rowActions || []).filter((a) => !a.hidden?.(row));
    if (list.length === 0) return null;
    const asMenu = !forceButtons && (rowActionsMode === "menu" || (rowActionsMode === "auto" && list.length > 3));
    if (asMenu) {
      return (
        <Dropdown
          trigger={<button type="button" aria-label={labels.more} className={buttonClasses({ variant: "ghost", size: "icon-sm" })}>⋯</button>}
          items={list.map((a) => ({
            label: a.label,
            icon: a.icon,
            danger: a.danger,
            disabled: a.disabled?.(row),
            href: a.href ? a.href(row) : undefined,
            target: a.target,
            onClick: a.href ? undefined : () => runAction(a, row, k),
          }))}
        />
      );
    }
    const iconsOnly = rowActionsMode === "icons" && !forceButtons;
    return (
      <div className={cn("d-flex flex-wrap align-items-center gap-1", forceButtons ? "justify-content-start" : "justify-content-end")}>
        {list.map((a) => {
          const variant = a.variant || (a.danger ? "danger-ghost" : "flat-primary");
          const cls = buttonClasses({ variant, size: iconsOnly && a.icon ? "icon-sm" : "xs" });
          const content = iconsOnly && a.icon ? a.icon : <>{a.icon}{a.label}</>;
          const disabled = a.disabled?.(row);
          if (a.href) {
            return (
              <Link
                key={a.label}
                href={a.href(row)}
                target={a.target}
                aria-label={a.label}
                title={iconsOnly ? a.label : undefined}
                aria-disabled={disabled || undefined}
                className={cls}
                onClick={(e) => e.stopPropagation()}
              >
                {content}
              </Link>
            );
          }
          const isBusy = busy === `${k}:${a.label}`;
          return (
            <button
              key={a.label}
              type="button"
              aria-label={a.label}
              title={iconsOnly ? a.label : undefined}
              disabled={disabled || isBusy}
              className={cls}
              onClick={(e) => { e.stopPropagation(); runAction(a, row, k); }}
            >
              {isBusy ? <Spinner size="xs" label="" /> : null}
              {content}
            </button>
          );
        })}
      </div>
    );
  };

  const actionsColumn = rowActions?.length
    ? { key: "__actions", header: <span className="visually-hidden">{labels.actions}</span>, align: "right", searchable: false, export: false, hideOnMobile: true, isActions: true }
    : null;
  const allColumns = actionsColumn ? [...columns, actionsColumn] : columns;
  const primaryCol = columns.find((c) => c.primary) || columns[0];

  const exportCsv = () => {
    const name = typeof exportable === "string" ? exportable : "export.csv";
    downloadCsv(name.endsWith(".csv") ? name : `${name}.csv`, toCsv(mode === "client" ? processed : rows, columns));
  };

  const SortIcon = ({ col }) => {
    const active = query.sort === col.key;
    return (
      <svg width="14" height="14" className={cn("flex-shrink-0", active ? "text-primary" : "text-body-secondary opacity-75")} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        {active && query.dir === "desc" ? (
          <path d="M10 14l-4-5h8l-4 5Z" />
        ) : active ? (
          <path d="M10 6l4 5H6l4-5Z" />
        ) : (
          <path d="M10 3l3.5 4.5h-7L10 3Zm0 14l-3.5-4.5h7L10 17Z" />
        )}
      </svg>
    );
  };

  return (
    <div className={cn("d-flex flex-column gap-3", className)}>
      {/* Toolbar */}
      {(searchable || filterCols.length > 0 || actions || exportable) && (
        <div className="d-flex flex-column flex-sm-row flex-wrap align-items-sm-end gap-2">
          {searchable && (
            <div style={{ minWidth: "15rem" }}>
              <Input
                type="search"
                size="sm"
                className="mb-0"
                aria-label={labels.search}
                placeholder={labels.search}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                leftIcon={
                  <svg width="15" height="15" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                    <path fillRule="evenodd" d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM2 9a7 7 0 1 1 12.45 4.39l3.08 3.08a.75.75 0 1 1-1.06 1.06l-3.08-3.08A7 7 0 0 1 2 9Z" clipRule="evenodd" />
                  </svg>
                }
              />
            </div>
          )}
          {filterCols.map((col) =>
            col.filter.type === "text" ? (
              <div key={col.key} style={{ minWidth: "11rem" }}>
                <Input
                  size="sm"
                  className="mb-0"
                  aria-label={col.filter.label || col.header}
                  placeholder={col.filter.label || (typeof col.header === "string" ? col.header : col.key)}
                  value={query.filters?.[col.key] ?? ""}
                  onChange={(e) => update({ filters: { ...query.filters, [col.key]: e.target.value }, page: 1 })}
                />
              </div>
            ) : (
              <div key={col.key} style={{ minWidth: "12rem" }}>
                <Select
                  size="sm"
                  aria-label={col.filter.label || col.header}
                  placeholder={`${col.filter.label || col.header}: ${labels.all}`}
                  options={filterOptions(col)}
                  value={query.filters?.[col.key] ?? ""}
                  onChange={(e) => update({ filters: { ...query.filters, [col.key]: e.target.value }, page: 1 })}
                />
              </div>
            )
          )}
          {hasActiveFilters && (
            <Button
              variant="flat"
              size="sm"
              onClick={() => {
                setSearchInput("");
                update({ search: "", filters: {}, page: 1 });
              }}
            >
              {labels.clear}
            </Button>
          )}
          <div className="d-flex align-items-center gap-2 ms-sm-auto">
            {loading && <Spinner size="sm" />}
            {exportable && (
              <Button variant="outline" size="sm" onClick={exportCsv}>
                {labels.export}
              </Button>
            )}
            {actions}
          </div>
        </div>
      )}

      {/* Bulk actions */}
      {selectable && selected.size > 0 && (
        <div className="alert alert-primary d-flex flex-wrap align-items-center gap-3 py-2 mb-0 small">
          <span className="fw-semibold">{labels.selected(selected.size)}</span>
          {bulkActions?.(selectedRows, clearSelection)}
          <button type="button" className="btn-close btn-sm ms-auto" aria-label="Limpiar selección" onClick={clearSelection} />
        </div>
      )}

      {/* Material Table Card */}
      <div className={cn("mdl-table-card", loading && rows.length > 0 && "opacity-75")}>
        {/* Desktop table */}
        <div
          className="table-responsive d-none d-md-block"
          style={stickyHeader ? { maxHeight: "70vh", overflowY: "auto" } : undefined}
        >
          <table className={cn("table mdl-table align-middle mb-0", dense && "table-sm", striped && "table-striped")}>
            {caption && <caption className="visually-hidden">{caption}</caption>}
            <thead className={stickyHeader ? "sticky-top" : undefined}>
              <tr>
                {selectable && (
                  <th style={{ width: "2.5rem" }}>
                    <input
                      type="checkbox"
                      aria-label="Seleccionar página"
                      checked={allOnPage}
                      onChange={toggleAll}
                      className="form-check-input m-0"
                    />
                  </th>
                )}
                {allColumns.map((col) => (
                  <th
                    key={col.key ?? col.header}
                    scope="col"
                    style={col.width ? { width: col.width } : undefined}
                    aria-sort={query.sort === col.key ? (query.dir === "desc" ? "descending" : "ascending") : undefined}
                    className={cn(align(col), col.headerClassName)}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col)}
                        className={cn(
                          "btn btn-link p-0 text-decoration-none text-reset d-inline-flex align-items-center gap-1 fw-medium small",
                          col.align === "right" && "flex-row-reverse"
                        )}
                      >
                        <span>{col.header}</span>
                        <SortIcon col={col} />
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0
                ? Array.from({ length: Math.min(query.limit, 5) }, (_, i) => (
                    <tr key={`s${i}`}>
                      {selectable && <td />}
                      {allColumns.map((col) => (
                        <td key={col.key ?? col.header}>
                          <Skeleton style={{ height: "1rem", width: "75%" }} />
                        </td>
                      ))}
                    </tr>
                  ))
                : rows.map((row, i) => {
                    const k = keyOf(row, i);
                    return (
                      <tr
                        key={k}
                        onClick={onRowClick ? () => onRowClick(row) : undefined}
                        style={onRowClick ? { cursor: "pointer" } : undefined}
                        className={selected.has(k) ? "table-active" : undefined}
                      >
                        {selectable && (
                          <td onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              aria-label="Seleccionar fila"
                              checked={selected.has(k)}
                              onChange={() => toggleOne(k, row)}
                              className="form-check-input m-0"
                            />
                          </td>
                        )}
                        {allColumns.map((col) => (
                          <td
                            key={col.key ?? col.header}
                            className={cn(align(col), col.className)}
                            onClick={col.isActions ? (e) => e.stopPropagation() : undefined}
                          >
                            {cell(row, col, k)}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </div>

        {/* Mobile responsive cards */}
        <ul className="list-group list-group-flush d-md-none">
          {loading && rows.length === 0
            ? Array.from({ length: 3 }, (_, i) => (
                <li key={`s${i}`} className="list-group-item d-flex flex-column gap-2 py-3">
                  <Skeleton style={{ height: "1rem", width: "50%" }} />
                  <Skeleton style={{ height: "1rem", width: "75%" }} />
                </li>
              ))
            : rows.map((row, i) => {
                const k = keyOf(row, i);
                return (
                  <li
                    key={k}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    style={onRowClick ? { cursor: "pointer" } : undefined}
                    className={cn("list-group-item py-3", selected.has(k) && "bg-primary-subtle")}
                  >
                    <div className="d-flex align-items-start gap-2 mb-2">
                      {selectable && (
                        <input
                          type="checkbox"
                          aria-label="Seleccionar fila"
                          checked={selected.has(k)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleOne(k, row)}
                          className="form-check-input mt-1"
                        />
                      )}
                      <div className="flex-grow-1 fw-semibold">{primaryCol && cell(row, primaryCol)}</div>
                    </div>
                    <div className="d-flex flex-column gap-1 small">
                      {columns
                        .filter((c) => c !== primaryCol && !c.hideOnMobile)
                        .map((col) => (
                          <div key={col.key ?? col.header} className="d-flex justify-content-between gap-3">
                            <span className="text-body-secondary">{col.header}</span>
                            <span className="text-end text-break">{cell(row, col)}</span>
                          </div>
                        ))}
                    </div>
                    {rowActions?.length > 0 && (
                      <div className="mt-3 pt-2 border-top">{renderRowActions(row, k, true)}</div>
                    )}
                  </li>
                );
              })}
        </ul>

        {!loading && rows.length === 0 && (
          emptyState ?? <EmptyState title={labels.empty} description={hasActiveFilters ? labels.emptyDescription : undefined} />
        )}
      </div>

      {/* Footer */}
      <div className="d-flex flex-column-reverse flex-sm-row align-items-center justify-content-between gap-2 small text-body-secondary">
        <div className="d-flex align-items-center gap-3">
          <span className="seip-tabular">{labels.showing(from, to, total)}</span>
          {pageSizeOptions?.length > 1 && (
            <div style={{ width: "5rem" }}>
              <Select
                aria-label={labels.rowsPerPage}
                size="sm"
                value={query.limit}
                options={pageSizeOptions}
                onChange={(e) => update({ limit: Number(e.target.value), page: 1 })}
              />
            </div>
          )}
        </div>
        <Pagination page={page} totalPages={totalPages} onPageChange={(p) => update({ page: p })} />
      </div>
    </div>
  );
}

export default DataTable;
