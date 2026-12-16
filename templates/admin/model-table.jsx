"use client";

import { useMemo } from "react";
import { Badge, DataTable } from "{{UI_IMPORT}}";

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
      return <span className="seip-tabular small text-body-secondary">{parsed.toLocaleString()}</span>;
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
