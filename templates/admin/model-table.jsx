"use client";

import { useMemo, useSyncExternalStore } from "react";
import { Badge, DataTable } from "{{UI_IMPORT}}";

const subscribeNoop = () => () => {};

/**
 * Local date/time text without hydration mismatches: the server (and the first client render)
 * print a fixed UTC format; after hydration the browser's own locale and time zone are used.
 */
function LocalDate({ value, mode = "datetime" }) {
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value ?? "");
  if (!hydrated) {
    const iso = date.toISOString();
    return mode === "time" ? iso.slice(11, 19) : `${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
  }
  return mode === "time" ? date.toLocaleTimeString() : date.toLocaleString();
}

function formatCellValue(col, value) {
  if (value === null || value === undefined || value === "") {
    return <span className="text-body-secondary">—</span>;
  }

  if (col.type === "boolean" || col.type === "bool") {
    const active = value === true || value === 1 || value === "1" || value === "true";
    return (
      <Badge tone={active ? "success" : "neutral"} dot>
        {active ? "Sí" : "No"}
      </Badge>
    );
  }

  if (col.key === "role") {
    const tone = value === "superadmin" ? "primary" : value === "admin" ? "info" : "neutral";
    return <Badge tone={tone}>{String(value)}</Badge>;
  }

  if (col.type === "datetime" || col.type === "date" || col.type === "timestamp") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return (
        <span className="seip-tabular small text-body-secondary">
          <LocalDate value={parsed} />
        </span>
      );
    }
  }

  if (typeof value === "object") {
    const text = JSON.stringify(value);
    return (
      <code className="d-inline-block text-truncate rounded px-1 font-monospace small bg-body-tertiary" style={{ maxWidth: "16rem" }} title={text}>
        {text}
      </code>
    );
  }

  const str = String(value);
  return str.length > 80 ? <span title={str}>{str.slice(0, 80)}…</span> : str;
}

export function ModelTable({ columns = [], data = [], total = 0, query = {}, primaryKey = "id" }) {
  const enrichedColumns = useMemo(
    () =>
      columns.map((col) => ({
        ...col,
        render: (_row, value) => formatCellValue(col, value),
      })),
    [columns]
  );

  return (
    <DataTable
      mode="url"
      exportable={false}
      columns={enrichedColumns}
      data={data}
      total={total}
      query={query}
      rowKey={primaryKey}
      dense
    />
  );
}

export default ModelTable;
