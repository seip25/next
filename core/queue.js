import { database } from "./database.js";
import Logger from "./logger.js";

const GLOBAL_KEY = "__seipQueueState";

function getState() {
  if (!globalThis[GLOBAL_KEY]) {
    globalThis[GLOBAL_KEY] = {
      handlers: new Map(),
      ensuredDbs: new WeakMap(),
      customDb: null,
      table: "_seip_jobs",
      timer: null,
      ticking: false,
    };
  }
  return globalThis[GLOBAL_KEY];
}

function assertIdent(name) {
  const clean = String(name || "").trim();
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(clean)) {
    throw new Error(`[QUEUE ERROR] Invalid table identifier '${name}'.`);
  }
  return clean;
}

async function ensureTable(db, table) {
  const state = getState();
  let set = state.ensuredDbs.get(db);
  if (set && set.has(table)) return;

  await db.init();
  const dbType = db.type || "sqlite";
  let ddl;
  if (dbType === "postgres") {
    ddl = `CREATE TABLE IF NOT EXISTS ${table} (
      id SERIAL PRIMARY KEY,
      queue VARCHAR(120) NOT NULL DEFAULT 'default',
      name VARCHAR(191) NOT NULL,
      payload TEXT NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      run_at BIGINT NOT NULL,
      last_error TEXT,
      locked_at BIGINT,
      completed_at BIGINT,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    )`;
  } else if (dbType === "mysql") {
    ddl = `CREATE TABLE IF NOT EXISTS ${table} (
      id INT AUTO_INCREMENT PRIMARY KEY,
      queue VARCHAR(120) NOT NULL DEFAULT 'default',
      name VARCHAR(191) NOT NULL,
      payload LONGTEXT NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'pending',
      attempts INT NOT NULL DEFAULT 0,
      max_attempts INT NOT NULL DEFAULT 3,
      run_at BIGINT NOT NULL,
      last_error TEXT,
      locked_at BIGINT NULL,
      completed_at BIGINT NULL,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL,
      INDEX idx_${table}_status_run (status, run_at)
    )`;
  } else {
    ddl = `CREATE TABLE IF NOT EXISTS ${table} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      queue TEXT NOT NULL DEFAULT 'default',
      name TEXT NOT NULL,
      payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      run_at INTEGER NOT NULL,
      last_error TEXT,
      locked_at INTEGER,
      completed_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`;
  }

  await db.query(ddl);
  if (dbType !== "mysql") {
    try {
      await db.query(
        `CREATE INDEX IF NOT EXISTS idx_${table}_status_run ON ${table} (status, run_at)`
      );
    } catch {
      // ignore index creation issues
    }
  }

  if (!set) {
    set = new Set();
    state.ensuredDbs.set(db, set);
  }
  set.add(table);
}

function getDb(options = {}) {
  return options.db || getState().customDb || database;
}

function getTable(options = {}) {
  return assertIdent(options.table || getState().table || "_seip_jobs");
}

function safeParseJson(raw) {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export class Queue {
  static useDatabase(db) {
    getState().customDb = db || null;
    return this;
  }

  static setTable(tableName) {
    getState().table = assertIdent(tableName);
    return getState().table;
  }

  static define(name, handler) {
    if (!name || typeof handler !== "function") {
      throw new Error("[QUEUE ERROR] Queue.define(name, handler) requires a job name and function.");
    }
    getState().handlers.set(String(name), handler);
    return this;
  }

  static register(name, handler) {
    return this.define(name, handler);
  }

  static getHandler(name) {
    return getState().handlers.get(String(name)) || null;
  }

  static clearHandlers() {
    getState().handlers.clear();
  }

  static async enqueue(name, payload = {}, options = {}) {
    if (!name) {
      throw new Error("[QUEUE ERROR] Job name is required.");
    }
    const db = getDb(options);
    const table = getTable(options);
    await ensureTable(db, table);

    const now = Date.now();
    const delayMs =
      options.delayMs !== undefined
        ? Number(options.delayMs) || 0
        : (Number(options.delaySeconds) || 0) * 1000;
    const runAt =
      options.runAt !== undefined
        ? options.runAt instanceof Date
          ? options.runAt.getTime()
          : Number(options.runAt)
        : now + Math.max(0, delayMs);

    const queueName = String(options.queue || "default").trim() || "default";
    const maxAttempts = Math.max(1, Number(options.maxAttempts) || 3);
    const serialized = JSON.stringify(payload ?? {});

    const returning = db.type === "postgres" ? " RETURNING id" : "";
    const inserted = await db.query(
      `INSERT INTO ${table} (queue, name, payload, status, attempts, max_attempts, run_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)${returning}`,
      [queueName, String(name), serialized, "pending", 0, maxAttempts, runAt, now, now]
    );

    const id = Array.isArray(inserted)
      ? inserted[0]?.id ?? null
      : inserted && typeof inserted === "object"
      ? inserted.id ?? inserted.insertId ?? null
      : inserted;

    return {
      id,
      queue: queueName,
      name: String(name),
      status: "pending",
      runAt,
      maxAttempts,
    };
  }

  static async processNext(options = {}) {
    const db = getDb(options);
    const table = getTable(options);
    await ensureTable(db, table);

    const now = options.now !== undefined ? Number(options.now) : Date.now();
    const queueFilter = options.queue ? String(options.queue).trim() : null;

    let selectSql = `SELECT * FROM ${table} WHERE status = ? AND run_at <= ?`;
    const selectParams = ["pending", now];
    if (queueFilter) {
      selectSql += ` AND queue = ?`;
      selectParams.push(queueFilter);
    }
    selectSql += ` ORDER BY run_at ASC, id ASC LIMIT 1`;

    const rows = await db.query(selectSql, selectParams);
    const job = Array.isArray(rows) ? rows[0] : null;
    if (!job) {
      return { processed: false };
    }

    const claimed = await db.query(
      `UPDATE ${table} SET status = ?, locked_at = ?, updated_at = ? WHERE id = ? AND status = ?`,
      ["processing", now, now, job.id, "pending"]
    );
    const affected =
      typeof claimed === "number"
        ? claimed
        : Number(claimed?.affectedRows ?? claimed?.changes ?? 1);
    if (!affected) {
      return { processed: false };
    }

    const handler = this.getHandler(job.name);
    const parsedPayload = safeParseJson(job.payload);
    const nextAttempts = (Number(job.attempts) || 0) + 1;
    const maxAttempts = Number(job.max_attempts) || 3;

    if (!handler) {
      const msg = `No handler registered for job '${job.name}'`;
      await db.query(
        `UPDATE ${table} SET status = ?, attempts = ?, last_error = ?, updated_at = ? WHERE id = ?`,
        ["failed", nextAttempts, msg, Date.now(), job.id]
      );
      await Logger.error(msg, { source: "Queue", jobId: job.id, name: job.name });
      return { processed: true, id: job.id, name: job.name, status: "failed", error: msg };
    }

    try {
      await handler(parsedPayload, {
        id: job.id,
        name: job.name,
        queue: job.queue,
        attempts: nextAttempts,
        maxAttempts,
      });
      const doneNow = Date.now();
      await db.query(
        `UPDATE ${table} SET status = ?, attempts = ?, completed_at = ?, last_error = NULL, updated_at = ? WHERE id = ?`,
        ["completed", nextAttempts, doneNow, doneNow, job.id]
      );
      return { processed: true, id: job.id, name: job.name, status: "completed" };
    } catch (err) {
      const failNow = Date.now();
      const errMsg = err?.message || String(err || "Unknown error");
      if (nextAttempts < maxAttempts) {
        const backoffMs =
          options.backoffMs !== undefined
            ? Number(options.backoffMs)
            : Math.min(300_000, 1000 * Math.pow(2, nextAttempts - 1));
        await db.query(
          `UPDATE ${table} SET status = ?, attempts = ?, run_at = ?, last_error = ?, locked_at = NULL, updated_at = ? WHERE id = ?`,
          ["pending", nextAttempts, failNow + Math.max(0, backoffMs), errMsg, failNow, job.id]
        );
        return {
          processed: true,
          id: job.id,
          name: job.name,
          status: "retrying",
          attempts: nextAttempts,
          error: errMsg,
        };
      }

      await db.query(
        `UPDATE ${table} SET status = ?, attempts = ?, last_error = ?, updated_at = ? WHERE id = ?`,
        ["failed", nextAttempts, errMsg, failNow, job.id]
      );
      await Logger.error(err instanceof Error ? err : errMsg, {
        source: "Queue",
        jobId: job.id,
        name: job.name,
        attempts: nextAttempts,
      });
      return {
        processed: true,
        id: job.id,
        name: job.name,
        status: "failed",
        attempts: nextAttempts,
        error: errMsg,
      };
    }
  }

  static start(options = {}) {
    const state = getState();
    this.stop();

    const intervalMs = Math.max(50, Number(options.intervalMs) || 1000);
    const maxPerTick = Math.max(1, Number(options.concurrency) || 5);

    const tick = async () => {
      if (state.ticking) return;
      state.ticking = true;
      try {
        for (let i = 0; i < maxPerTick; i++) {
          const res = await this.processNext(options);
          if (!res.processed) break;
        }
      } catch {
        // errors handled inside processNext
      } finally {
        state.ticking = false;
      }
    };

    state.timer = setInterval(tick, intervalMs);
    if (options.unref) {
      state.timer.unref?.();
    }
    if (options.immediate !== false) {
      void tick();
    }
    return this;
  }

  static stop() {
    const state = getState();
    if (state.timer) {
      clearInterval(state.timer);
      state.timer = null;
    }
    state.ticking = false;
  }

  static async stats(options = {}) {
    const db = getDb(options);
    const table = getTable(options);
    await ensureTable(db, table);

    let sql = `SELECT status, COUNT(*) AS cnt FROM ${table}`;
    const params = [];
    if (options.queue) {
      sql += ` WHERE queue = ?`;
      params.push(String(options.queue));
    }
    sql += ` GROUP BY status`;

    const rows = await db.query(sql, params);
    const out = { pending: 0, processing: 0, completed: 0, failed: 0, total: 0 };
    if (Array.isArray(rows)) {
      for (const row of rows) {
        const key = String(row.status || "");
        const count = Number(row.cnt) || 0;
        if (key in out) out[key] = count;
        out.total += count;
      }
    }
    return out;
  }

  static async list(options = {}) {
    const db = getDb(options);
    const table = getTable(options);
    await ensureTable(db, table);

    const where = [];
    const params = [];
    if (options.status) {
      where.push("status = ?");
      params.push(String(options.status));
    }
    if (options.queue) {
      where.push("queue = ?");
      params.push(String(options.queue));
    }
    if (options.name) {
      where.push("name = ?");
      params.push(String(options.name));
    }

    const limit = Math.max(1, Math.min(500, Number(options.limit) || 50));
    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const rows = await db.query(
      `SELECT * FROM ${table} ${whereSql} ORDER BY id DESC LIMIT ?`,
      [...params, limit]
    );
    return (Array.isArray(rows) ? rows : []).map((r) => ({
      ...r,
      payload: safeParseJson(r.payload),
    }));
  }

  static async retry(jobId, options = {}) {
    const db = getDb(options);
    const table = getTable(options);
    await ensureTable(db, table);

    const now = Date.now();
    const res = await db.query(
      `UPDATE ${table} SET status = ?, attempts = 0, run_at = ?, last_error = NULL, locked_at = NULL, updated_at = ? WHERE id = ?`,
      ["pending", now, now, jobId]
    );
    return res;
  }
}

export default Queue;
