"use client";

import { useCallback, useMemo, useState } from "react";
import { Alert, Badge, Button, Card, CardBody, CardHeader, Input, Select } from "{{UI_IMPORT}}";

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

  return (
    <div className="space-y-4">
      {feedback && (
        <Alert tone={feedback.tone} title={feedback.message} />
      )}

      <Card>
        <CardHeader
          title="Filtros y archivos de log"
          description={`Directorio: ${logs.logDir || "logs"} · ${logs.total || 0} entradas`}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Select
              aria-label="Filtrar por fecha"
              value={date}
              options={dateOptions}
              onChange={(e) => {
                const v = e.target.value;
                setDate(v);
                fetchLogs({ date: v });
              }}
            />
            <Select
              aria-label="Filtrar por tipo"
              value={type}
              options={typeOptions}
              onChange={(e) => {
                const v = e.target.value;
                setType(v);
                fetchLogs({ type: v });
              }}
            />
            <Select
              aria-label="Filtrar por nivel"
              value={level}
              options={levelOptions}
              onChange={(e) => {
                const v = e.target.value;
                setLevel(v);
                fetchLogs({ level: v });
              }}
            />
            <Input
              aria-label="Buscar en logs"
              placeholder="Buscar mensaje o stack..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") fetchLogs();
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" loading={loading} onClick={() => fetchLogs()}>
                Filtrar
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={clearing}
                onClick={() => handleClear(true)}
              >
                Limpiar todo
              </Button>
            </div>
          </div>

          {logs.files && logs.files.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {logs.files.slice(0, 12).map((f) => (
                <button
                  key={`${f.date}-${f.filename}`}
                  type="button"
                  onClick={() => {
                    setDate(f.date);
                    setType(f.type);
                    fetchLogs({ date: f.date, type: f.type });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-ui border border-border bg-surface-2 px-2.5 py-1 text-xs font-mono text-fg transition hover:border-primary/50 hover:text-primary"
                >
                  <span>{f.date}/{f.filename}</span>
                  <span className="text-muted">({formatBytes(f.size)})</span>
                </button>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardBody className="divide-y divide-border p-0">
          {!logs.entries || logs.entries.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-muted">
              No hay registros de log para los filtros seleccionados.
            </div>
          ) : (
            logs.entries.map((entry, idx) => (
              <div key={`${entry.ts}-${idx}`} className="space-y-2 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={levelTone(entry.level)} dot>
                      {String(entry.level || "info").toUpperCase()}
                    </Badge>
                    <Badge tone="neutral">{entry.type || "app"}.log</Badge>
                    <span className="text-xs font-mono text-muted">
                      {entry.ts ? new Date(entry.ts).toLocaleString() : entry.date}
                    </span>
                  </div>
                </div>

                <p className="text-sm font-medium text-fg break-words">{entry.message}</p>

                {entry.meta && (
                  <details className="rounded-ui border border-border bg-surface-2/60 px-3 py-2 text-xs">
                    <summary className="cursor-pointer select-none font-medium text-muted hover:text-fg">
                      Ver detalles y stack trace
                    </summary>
                    <pre className="mt-2 overflow-x-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-fg">
                      {JSON.stringify(entry.meta, null, 2)}
                    </pre>
                  </details>
                )}
              </div>
            ))
          )}
        </CardBody>
      </Card>
    </div>
  );
}

export default LogsViewer;
