"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { Alert, Badge, Button, Card, CardBody, CardHeader, Input, Select, useConfirmOptional } from "{{UI_IMPORT}}";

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

function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

function levelTone(level) {
  switch (String(level || "").toLowerCase()) {
    case "error":
      return "danger";
    case "warn":
      return "warning";
    case "audit":
      return "primary";
    default:
      return "neutral";
  }
}

export function LogsViewer({ initialLogs }) {
  const [logs, setLogs] = useState(
    initialLogs || { logDir: "", dates: [], files: [], entries: [], total: 0 }
  );
  const [date, setDate] = useState("");
  const [type, setType] = useState("");
  const [level, setLevel] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const confirm = useConfirmOptional();

  const fetchLogs = useCallback(
    async (overrides = {}) => {
      const nextDate = overrides.date !== undefined ? overrides.date : date;
      const nextType = overrides.type !== undefined ? overrides.type : type;
      const nextLevel = overrides.level !== undefined ? overrides.level : level;
      const nextSearch = overrides.search !== undefined ? overrides.search : search;

      const qs = new URLSearchParams();
      if (nextDate) qs.set("date", nextDate);
      if (nextType) qs.set("type", nextType);
      if (nextLevel) qs.set("level", nextLevel);
      if (nextSearch) qs.set("search", nextSearch);

      setLoading(true);
      try {
        const res = await fetch(`/api/admin/logs?${qs.toString()}`, { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          setLogs(data);
        }
      } catch {
        setFeedback({ tone: "danger", message: "No se pudieron cargar los logs." });
      } finally {
        setLoading(false);
      }
    },
    [date, type, level, search]
  );

  const handleClear = async (clearAll = false) => {
    const ok = confirm
      ? await confirm({
          title: "¿Eliminar archivos de log?",
          description: clearAll
            ? "Se eliminarán todos los archivos de log del servidor. Esta acción no se puede deshacer."
            : "Se eliminarán los archivos de log que coinciden con el filtro actual.",
          confirmText: "Eliminar",
          danger: true,
        })
      : window.confirm("¿Eliminar los archivos de log seleccionados?");
    if (!ok) return;
    setClearing(true);
    setFeedback(null);
    try {
      const qs = new URLSearchParams();
      if (!clearAll) {
        if (date) qs.set("date", date);
        if (type) qs.set("type", type);
      }
      const res = await fetch(`/api/admin/logs?${qs.toString()}`, { method: "DELETE" });
      if (res.ok) {
        const data = await res.json();
        if (data.logs) setLogs(data.logs);
        setFeedback({
          tone: "success",
          message: `Logs limpiados (${data.deletedFiles ?? 0} archivo(s) eliminados).`,
        });
        if (clearAll) {
          setDate("");
          setType("");
          setLevel("");
          setSearch("");
        }
      } else {
        setFeedback({ tone: "danger", message: "Error al limpiar los logs." });
      }
    } catch {
      setFeedback({ tone: "danger", message: "Error de red al limpiar los logs." });
    } finally {
      setClearing(false);
    }
  };

  const typeOptions = useMemo(() => {
    const set = new Set(["error", "app", "audit", "request"]);
    for (const f of logs.files || []) {
      if (f.type) set.add(f.type);
    }
    return [
      { value: "", label: "Todos los tipos" },
      ...Array.from(set)
        .sort()
        .map((t) => ({ value: t, label: `${t}.log` })),
    ];
  }, [logs.files]);

  const dateOptions = useMemo(
    () => [
      { value: "", label: "Todas las fechas" },
      ...(logs.dates || []).map((d) => ({ value: d, label: d })),
    ],
    [logs.dates]
  );

  const levelOptions = [
    { value: "", label: "Todos los niveles" },
    { value: "error", label: "Error" },
    { value: "warn", label: "Warning" },
    { value: "info", label: "Info" },
    { value: "audit", label: "Audit" },
  ];

  const hasFilters = Boolean(date || type || level || search);
  const safeLogDir = logs.logDir ? logs.logDir.split(/[/\\]/).filter(Boolean).pop() || "logs" : "logs";

  return (
    <div className="d-flex flex-column gap-4">
      {feedback && <Alert tone={feedback.tone} title={feedback.message} />}

      <Card>
        <CardHeader
          title="Filtros y archivos de log"
          description={`Carpeta ${safeLogDir}/ · ${logs.total || 0} entradas`}
        />
        <CardBody className="d-flex flex-column gap-3">
          <div className="row g-2 align-items-end">
            <div className="col-12 col-md-4">
              <Select
                size="sm"
                aria-label="Filtrar por fecha"
                value={date}
                options={dateOptions}
                onChange={(e) => {
                  const v = e.target.value;
                  setDate(v);
                  fetchLogs({ date: v });
                }}
              />
            </div>
            <div className="col-12 col-md-4">
              <Select
                size="sm"
                aria-label="Filtrar por tipo"
                value={type}
                options={typeOptions}
                onChange={(e) => {
                  const v = e.target.value;
                  setType(v);
                  fetchLogs({ type: v });
                }}
              />
            </div>
            <div className="col-12 col-md-4">
              <Select
                size="sm"
                aria-label="Filtrar por nivel"
                value={level}
                options={levelOptions}
                onChange={(e) => {
                  const v = e.target.value;
                  setLevel(v);
                  fetchLogs({ level: v });
                }}
              />
            </div>
            <div className="col-12 col-md">
              <Input
                size="sm"
                className="mb-0"
                aria-label="Buscar en logs"
                placeholder="Buscar mensaje o stack..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") fetchLogs();
                }}
              />
            </div>
            <div className="col-12 col-md-auto d-flex flex-wrap align-items-center gap-2">
              <Button variant="tonal" size="sm" loading={loading} onClick={() => fetchLogs()}>
                Filtrar
              </Button>
              {hasFilters && (
                <Button
                  variant="flat"
                  size="sm"
                  onClick={() => {
                    setDate("");
                    setType("");
                    setLevel("");
                    setSearch("");
                    fetchLogs({ date: "", type: "", level: "", search: "" });
                  }}
                >
                  Limpiar filtros
                </Button>
              )}
              <Button variant="danger-outline" size="sm" loading={clearing} onClick={() => handleClear(true)}>
                Eliminar logs
              </Button>
            </div>
          </div>

          {logs.files && logs.files.length > 0 && (
            <div className="d-flex flex-wrap gap-2 pt-1">
              {logs.files.slice(0, 12).map((f) => (
                <button
                  key={`${f.date}-${f.filename}`}
                  type="button"
                  onClick={() => {
                    setDate(f.date);
                    setType(f.type);
                    fetchLogs({ date: f.date, type: f.type });
                  }}
                  className="mdl-chip border-0"
                  style={{ cursor: "pointer" }}
                >
                  <span className="font-monospace">{f.date}/{f.filename}</span>
                  <span className="opacity-75">({formatBytes(f.size)})</span>
                </button>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <div className="list-group list-group-flush">
          {!logs.entries || logs.entries.length === 0 ? (
            <div className="p-5 text-center small text-body-secondary">
              No hay registros de log para los filtros seleccionados.
            </div>
          ) : (
            logs.entries.map((entry, idx) => (
              <div key={`${entry.ts}-${idx}`} className="list-group-item d-flex flex-column gap-2 py-3">
                <div className="d-flex flex-wrap align-items-center gap-2">
                  <Badge tone={levelTone(entry.level)} dot>
                    {String(entry.level || "info").toUpperCase()}
                  </Badge>
                  <Badge tone="neutral">{entry.type || "app"}.log</Badge>
                  <span className="small font-monospace text-body-secondary">
                    {entry.ts ? <LocalDate value={entry.ts} /> : entry.date}
                  </span>
                </div>

                <p className="mb-0 small fw-medium text-break">{entry.message}</p>

                {entry.meta && (
                  <details className="rounded border bg-body-tertiary px-3 py-2 small">
                    <summary className="fw-medium text-body-secondary" style={{ cursor: "pointer" }}>
                      Ver detalles y stack trace
                    </summary>
                    <pre className="mt-2 mb-0 overflow-auto font-monospace" style={{ fontSize: "0.75rem" }}>
                      {JSON.stringify(entry.meta, null, 2)}
                    </pre>
                  </details>
                )}
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}

export default LogsViewer;
