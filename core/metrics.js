import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Config from "./config.js";
import { database } from "./database.js";

const cpuState = (globalThis.__seip_next_cpu_snapshot ??= {
  prev: null,
});

function round(val, decimals = 1) {
  if (!Number.isFinite(val)) return null;
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function sampleCpuTimes() {
  const cpus = os.cpus();
  if (!Array.isArray(cpus) || cpus.length === 0) return null;
  let active = 0;
  let total = 0;
  for (const cpu of cpus) {
    const t = cpu.times || {};
    const idle = Number(t.idle || 0);
    const nonIdle = Number(t.user || 0) + Number(t.nice || 0) + Number(t.sys || 0) + Number(t.irq || 0);
    active += nonIdle;
    total += nonIdle + idle;
  }
  return {
    active,
    total,
    at: Date.now(),
    cores: cpus.length,
    model: cpus[0]?.model ? String(cpus[0].model).trim() : null,
  };
}

async function measureCpu(sampleMs = 100) {
  const now = Date.now();
  let prev = cpuState.prev;
  let curr = sampleCpuTimes();
  if (!curr) {
    return { usagePercent: null, cores: 0, model: null, loadAvg: os.loadavg() };
  }

  // On cold start or stale snapshot (> 60s), take a short non-blocking delta sample if sampleMs > 0
  if ((!prev || now - prev.at > 60000 || curr.total <= prev.total) && sampleMs > 0) {
    prev = curr;
    await new Promise((resolve) => setTimeout(resolve, Math.min(500, sampleMs)));
    curr = sampleCpuTimes() || curr;
  }

  cpuState.prev = curr;

  let usagePercent = null;
  if (prev && curr.total > prev.total) {
    const dActive = curr.active - prev.active;
    const dTotal = curr.total - prev.total;
    if (dTotal > 0) {
      usagePercent = Math.max(0, Math.min(100, round((dActive / dTotal) * 100, 1)));
    }
  }

  return {
    usagePercent,
    cores: curr.cores,
    model: curr.model,
    loadAvg: os.loadavg().map((n) => round(n, 2)),
  };
}

function measureDisk(diskPath = process.cwd()) {
  const target = path.resolve(diskPath || process.cwd());
  try {
    if (typeof fs.statfsSync !== "function") return null;
    const stats = fs.statfsSync(target);
    const blockSize = Number(stats.bsize || 0);
    const total = Number(stats.blocks || 0) * blockSize;
    const free = Number(stats.bfree || 0) * blockSize;
    const available = Number(stats.bavail || 0) * blockSize;
    const used = Math.max(0, total - free);
    const usedPercent = total > 0 ? round((used / total) * 100, 1) : null;
    return {
      path: target,
      total,
      used,
      free,
      available,
      usedPercent,
    };
  } catch {
    return null;
  }
}

async function measureDatabase(dbInstance = null) {
  const targetDb = dbInstance || database;
  const info = {
    type: targetDb?.type || "unknown",
    connected: false,
    latencyMs: null,
    sizeBytes: null,
  };
  if (!targetDb || typeof targetDb.query !== "function") return info;

  const t0 = performance.now();
  try {
    await targetDb.query("SELECT 1 AS ok", [], { return_row: true, silent: true });
    info.connected = true;
    info.latencyMs = round(performance.now() - t0, 2);
  } catch (err) {
    info.connected = false;
    info.error = err?.message || "Database unavailable";
  }

  if (info.type === "sqlite" && targetDb.sqliteConfig?.filename && targetDb.sqliteConfig.filename !== ":memory:") {
    try {
      const baseDir = Config.isDesktop() ? Config.userDataDir() : Config.appDir();
      const dbFile = path.isAbsolute(targetDb.sqliteConfig.filename)
        ? targetDb.sqliteConfig.filename
        : path.resolve(baseDir, targetDb.sqliteConfig.filename);
      if (fs.existsSync(dbFile)) {
        info.sizeBytes = fs.statSync(dbFile).size;
      }
    } catch {
      // Ignore stat failure
    }
  }

  return info;
}

/**
 * Honest server & process telemetry (CPU, RAM, disk, Node process, and optional DB ping).
 * Never fabricates numbers: unavailable OS counters are reported as `null`.
 */
class Metrics {
  /**
   * Collects live system and process metrics.
   * @param {{ diskPath?: string, includeDb?: boolean, db?: any, sampleMs?: number }} [options={}]
   */
  static async collect(options = {}) {
    const {
      diskPath = Config.appDir(),
      includeDb = false,
      db = null,
      sampleMs = 100,
    } = options;

    const [cpu, dbInfo] = await Promise.all([
      measureCpu(sampleMs),
      includeDb ? measureDatabase(db) : Promise.resolve(null),
    ]);

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);
    const procMem = process.memoryUsage();

    const payload = {
      timestamp: new Date().toISOString(),
      cpu,
      memory: {
        total: totalMem,
        free: freeMem,
        used: usedMem,
        usedPercent: totalMem > 0 ? round((usedMem / totalMem) * 100, 1) : null,
      },
      disk: measureDisk(diskPath),
      process: {
        pid: process.pid,
        runtime: "node",
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        env: process.env.NODE_ENV || "development",
        uptimeSeconds: Math.floor(process.uptime()),
        memory: {
          rss: procMem.rss,
          heapTotal: procMem.heapTotal,
          heapUsed: procMem.heapUsed,
          external: procMem.external,
          arrayBuffers: procMem.arrayBuffers ?? 0,
        },
      },
      host: {
        hostname: os.hostname(),
        uptimeSeconds: Math.floor(os.uptime()),
        platform: os.platform(),
        release: os.release(),
      },
    };

    if (includeDb) {
      payload.database = dbInfo;
    }

    return payload;
  }

  /**
   * Formats byte counts into human-readable units (B, KB, MB, GB, TB).
   * @param {number|null|undefined} bytes
   * @param {number} [decimals=1]
   * @returns {string}
   */
  static formatBytes(bytes, decimals = 1) {
    if (bytes === null || bytes === undefined || !Number.isFinite(Number(bytes))) return "n/a";
    const num = Number(bytes);
    if (num <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB", "PB"];
    const exp = Math.min(units.length - 1, Math.floor(Math.log(num) / Math.log(1024)));
    const scaled = num / 1024 ** exp;
    return `${exp === 0 ? Math.round(scaled) : scaled.toFixed(decimals)} ${units[exp]}`;
  }
}

export { Metrics };
export default Metrics;
