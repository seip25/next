"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Badge, Button, Card, CardBody, CardHeader, Input, StatCard, cn } from "{{UI_IMPORT}}";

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
  if (bytes === null || bytes === undefined || !Number.isFinite(Number(bytes))) return "n/a";
  const num = Number(bytes);
  if (num <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(num) / Math.log(1024)));
  const scaled = num / 1024 ** exp;
  return `${exp === 0 ? Math.round(scaled) : scaled.toFixed(1)} ${units[exp]}`;
}

function formatUptime(sec) {
  if (sec === null || sec === undefined || !Number.isFinite(Number(sec))) return "n/a";
  const s = Math.max(0, Math.floor(Number(sec)));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

function meterBarClass(pct) {
  if (pct == null) return "bg-muted/40";
  if (pct >= 90) return "bg-danger";
  if (pct >= 75) return "bg-warning";
  return "bg-primary";
}

function MeterRow({ label, percent, detail }) {
  const pct = percent == null ? null : Math.max(0, Math.min(100, Number(percent)));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-fg">{label}</span>
        <span className="tabular-nums text-muted">{detail}</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
        <div
          className={cn("h-full rounded-full transition-all", meterBarClass(pct))}
          role="progressbar"
          aria-valuenow={pct ?? 0}
          aria-valuemin={0}
          aria-valuemax={100}
          style={{ width: `${pct ?? 0}%` }}
        />
      </div>
    </div>
  );
}

export function MetricsDashboard({
  initialMetrics,
  initialCache = null,
  streamEndpoint = null,
  pollEndpoint = "/api/admin/metrics",
  cacheEndpoint = "/api/admin/cache",
}) {
  const [metrics, setMetrics] = useState(initialMetrics);
  const [cacheStats, setCacheStats] = useState(initialCache);
  const [mode, setMode] = useState("poll");
  const [paused, setPaused] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [purgeTag, setPurgeTag] = useState("");
  const [cacheMsg, setCacheMsg] = useState("");

  const fetchOnce = useCallback(async () => {
    setRefreshing(true);
    try {
      const [metricsRes, cacheRes] = await Promise.all([
        fetch(pollEndpoint, { cache: "no-store" }),
        fetch(cacheEndpoint, { cache: "no-store" }).catch(() => null),
      ]);
      if (metricsRes.ok) {
        const data = await metricsRes.json();
        setMetrics(data);
      }
      if (cacheRes?.ok) {
        const cData = await cacheRes.json();
        setCacheStats(cData);
      }
    } catch {
      // Keep last known metrics on transient network errors
    } finally {
      setRefreshing(false);
    }
  }, [pollEndpoint, cacheEndpoint]);

  const purgeCache = useCallback(
    async (tagOnly = "") => {
      setClearingCache(true);
      setCacheMsg("");
      try {
        const payload = tagOnly.trim() ? { tag: tagOnly.trim() } : {};
        const res = await fetch(cacheEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.stats) setCacheStats(data.stats);
          if (data.action === "revalidate") {
            setCacheMsg(`Tag revalidado: ${(data.tags || []).join(", ")}`);
            setPurgeTag("");
          } else {
            setCacheMsg(`Caché limpiada (${data.cleared ?? 0} entradas · prefijo ${data.prefix || cacheStats?.prefix || "app"})`);
          }
        } else {
          setCacheMsg("No se pudo limpiar la caché.");
        }
      } catch {
        setCacheMsg("Error de red al limpiar caché.");
      } finally {
        setClearingCache(false);
      }
    },
    [cacheEndpoint, cacheStats?.prefix]
  );

  useEffect(() => {
    if (paused) {
      setMode("paused");
      return;
    }

    let timer = null;
    let es = null;
    let cancelled = false;

    const startPolling = () => {
      if (cancelled || timer) return;
      setMode("poll");
      timer = setInterval(fetchOnce, 5000);
    };

    if (typeof EventSource !== "undefined" && streamEndpoint) {
      try {
        es = new EventSource(streamEndpoint);
        es.addEventListener("metrics", (ev) => {
          if (cancelled) return;
          try {
            const next = JSON.parse(ev.data);
            setMode("sse");
            setMetrics((prev) => ({
              ...prev,
              ...next,
              database: next.database ?? prev?.database,
            }));
          } catch {
            // Ignore malformed frame
          }
        });
        es.onerror = () => {
          if (es) {
            es.close();
            es = null;
          }
          startPolling();
        };
      } catch {
        startPolling();
      }
    } else {
      startPolling();
    }

    return () => {
      cancelled = true;
      if (es) es.close();
      if (timer) clearInterval(timer);
    };
  }, [paused, streamEndpoint, fetchOnce]);

  const cpu = metrics?.cpu || {};
  const mem = metrics?.memory || {};
  const disk = metrics?.disk || null;
  const proc = metrics?.process || {};
  const host = metrics?.host || {};
  const db = metrics?.database || null;

  const cpuValue = cpu.usagePercent != null ? `${cpu.usagePercent}%` : "n/a";
  const ramValue = mem.usedPercent != null ? `${mem.usedPercent}%` : "n/a";
  const diskValue = disk?.usedPercent != null ? `${disk.usedPercent}%` : "n/a";
  const procRss = proc?.memory?.rss;
  const runtimeLabel = proc.runtime === "go" ? `Go ${proc.goVersion || ""}` : `Node ${proc.nodeVersion || ""}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge tone={mode === "sse" ? "success" : mode === "paused" ? "neutral" : "info"} dot>
            {mode === "sse" ? "SSE en vivo (Go)" : mode === "paused" ? "Pausado" : "Polling 5s (Node)"}
          </Badge>
          {metrics?.timestamp && (
            <span className="text-xs tabular-nums text-muted">
              Actualizado: <LocalDate value={metrics.timestamp} mode="time" />
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="xs" onClick={() => setPaused((p) => !p)}>
            {paused ? "Reanudar" : "Pausar"}
          </Button>
          <Button variant="tonal" size="xs" loading={refreshing} onClick={fetchOnce}>
            Actualizar
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="CPU del servidor"
          value={cpuValue}
          delta={`${cpu.cores || 0} núcleos · load ${(cpu.loadAvg || []).join(" / ") || "n/a"}`}
        />
        <StatCard
          label="Memoria RAM"
          value={ramValue}
          delta={`${formatBytes(mem.used)} / ${formatBytes(mem.total)}`}
        />
        <StatCard
          label="Disco"
          value={diskValue}
          delta={disk ? `${formatBytes(disk.used)} / ${formatBytes(disk.total)}` : "No disponible"}
        />
        <StatCard
          label="Proceso"
          value={runtimeLabel.trim() || "n/a"}
          delta={`RSS ${formatBytes(procRss)} · activo ${formatUptime(proc.uptimeSeconds)}`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-12">
        <Card className="xl:col-span-7">
          <CardHeader title="Uso de recursos" description="Telemetría real del sistema donde corre la aplicación" />
          <CardBody className="space-y-4">
            <MeterRow
              label="CPU"
              percent={cpu.usagePercent}
              detail={cpu.usagePercent != null ? `${cpu.usagePercent}% (${cpu.cores} cores)` : "n/a"}
            />
            <MeterRow
              label="RAM del sistema"
              percent={mem.usedPercent}
              detail={`${formatBytes(mem.used)} usadas · ${formatBytes(mem.free)} libres`}
            />
            <MeterRow
              label="Almacenamiento en disco"
              percent={disk?.usedPercent ?? null}
              detail={disk ? `${formatBytes(disk.used)} usadas · ${formatBytes(disk.available)} disponibles` : "n/a"}
            />
          </CardBody>
        </Card>

        <Card className="xl:col-span-5">
          <CardHeader title="Entorno, BD y caché" />
          <CardBody className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Host</span>
              <span className="truncate font-mono text-fg">{host.hostname || "n/a"}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Sistema</span>
              <span className="font-mono text-fg">{host.platform || proc.platform || "n/a"} / {proc.arch || "n/a"}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Uptime host</span>
              <span className="tabular-nums text-fg">{formatUptime(host.uptimeSeconds)}</span>
            </div>
            {proc?.memory?.heapUsed != null && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">{proc.runtime === "go" ? "Heap Go" : "Heap JS"}</span>
                <span className="tabular-nums text-fg">
                  {formatBytes(proc.memory.heapUsed)} / {formatBytes(proc.memory.heapTotal)}
                </span>
              </div>
            )}
            {db && (
              <div className="mt-2 space-y-2 border-t border-border pt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Base de datos ({db.type})</span>
                  <Badge tone={db.connected ? "success" : "danger"} dot>
                    {db.connected ? `${db.latencyMs ?? 0} ms` : "Sin conexión"}
                  </Badge>
                </div>
                {db.sizeBytes != null && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted">Tamaño SQLite</span>
                    <span className="tabular-nums text-fg">{formatBytes(db.sizeBytes)}</span>
                  </div>
                )}
              </div>
            )}
            {cacheStats && (
              <div className="mt-2 space-y-2.5 border-t border-border pt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Caché ({cacheStats.driver})</span>
                  <Badge tone="neutral">{cacheStats.prefix}</Badge>
                </div>
                <div className="flex items-center justify-between gap-2 text-muted">
                  <span>{cacheStats.size ?? 0} claves · {cacheStats.hits ?? 0} hits</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    loading={clearingCache}
                    onClick={() => purgeCache("")}
                  >
                    Purgar todo
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-44 flex-1">
                    <Input
                      size="sm"
                      aria-label="Purgar tag de caché"
                      placeholder="Tag (ej. model:users)"
                      value={purgeTag}
                      onChange={(e) => setPurgeTag(e.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    className="shrink-0"
                    disabled={!purgeTag.trim()}
                    loading={clearingCache}
                    onClick={() => purgeCache(purgeTag)}
                  >
                    Purgar tag
                  </Button>
                </div>
                {cacheMsg && (
                  <div className="pt-0.5 text-xs text-primary">{cacheMsg}</div>
                )}
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

export default MetricsDashboard;
