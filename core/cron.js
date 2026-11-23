const PRESETS = {
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
  "@every_minute": "* * * * *",
};

const MONTH_NAMES = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const DOW_NAMES = {
  sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6,
};

function replaceNames(field, map) {
  return field.toLowerCase().replace(/[a-z]{3}/g, (token) => (token in map ? String(map[token]) : token));
}

function parseField(raw, min, max, nameMap = null, normalizeSeven = false) {
  const cleaned = nameMap ? replaceNames(String(raw).trim(), nameMap) : String(raw).trim();
  if (!cleaned) {
    throw new Error(`[CRON ERROR] Empty cron field.`);
  }

  const values = new Set();
  const isWildcard = cleaned === "*";

  for (const part of cleaned.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) throw new Error(`[CRON ERROR] Invalid cron segment in '${raw}'.`);

    const stepParts = trimmed.split("/");
    if (stepParts.length > 2) {
      throw new Error(`[CRON ERROR] Invalid step syntax '${trimmed}'.`);
    }

    const rangePart = stepParts[0];
    const step = stepParts[1] !== undefined ? Number.parseInt(stepParts[1], 10) : 1;
    if (!Number.isInteger(step) || step <= 0 || (stepParts[1] !== undefined && !/^\d+$/.test(stepParts[1]))) {
      throw new Error(`[CRON ERROR] Invalid step '${stepParts[1]}' in '${raw}'.`);
    }

    let start;
    let end;

    if (rangePart === "*") {
      start = min;
      end = max;
    } else if (rangePart.includes("-")) {
      const bounds = rangePart.split("-");
      if (bounds.length !== 2 || !/^\d+$/.test(bounds[0]) || !/^\d+$/.test(bounds[1])) {
        throw new Error(`[CRON ERROR] Invalid range '${rangePart}' in '${raw}'.`);
      }
      start = Number.parseInt(bounds[0], 10);
      end = Number.parseInt(bounds[1], 10);
    } else {
      if (!/^\d+$/.test(rangePart)) {
        throw new Error(`[CRON ERROR] Invalid value '${rangePart}' in '${raw}'.`);
      }
      start = Number.parseInt(rangePart, 10);
      end = stepParts[1] !== undefined ? max : start;
    }

    const upperLimit = normalizeSeven ? 7 : max;
    if (start < min || end > upperLimit || start > end) {
      throw new Error(`[CRON ERROR] Value out of range [${min}-${upperLimit}] in '${raw}'.`);
    }

    for (let v = start; v <= end; v += step) {
      values.add(normalizeSeven && v === 7 ? 0 : v);
    }
  }

  return { values, isWildcard };
}

function getDateParts(date, timezone = null) {
  if (!timezone) {
    return {
      minute: date.getMinutes(),
      hour: date.getHours(),
      dom: date.getDate(),
      month: date.getMonth() + 1,
      dow: date.getDay(),
    };
  }
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour12: false,
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    weekday: "short",
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const dow = DOW_NAMES[String(parts.weekday || "").slice(0, 3).toLowerCase()] ?? 0;
  const hour = Number(parts.hour) === 24 ? 0 : Number(parts.hour);
  return {
    minute: Number(parts.minute),
    hour,
    dom: Number(parts.day),
    month: Number(parts.month),
    dow,
  };
}

// Shared across Next.js HMR / module re-evaluations in the same process.
const cronRegistry = (globalThis.__seip_next_cron ??= {
  jobs: new Map(),
  counter: 0,
});

/**
 * Lightweight zero-dependency Cron scheduler for Next.js `instrumentation.js`, VPS, and PM2.
 */
class Cron {
  /**
   * Parses a standard 5-field cron expression (or preset like `@daily`, `@hourly`).
   * Format: `<minute> <hour> <dayOfMonth> <month> <dayOfWeek>`
   * @param {string} expr
   */
  static parse(expr) {
    if (typeof expr !== "string" || !expr.trim()) {
      throw new Error("[CRON ERROR] Cron expression must be a non-empty string.");
    }
    const raw = expr.trim();
    const expanded = PRESETS[raw.toLowerCase()] || raw;
    const fields = expanded.split(/\s+/);
    if (fields.length !== 5) {
      throw new Error(
        `[CRON ERROR] Invalid cron expression '${expr}'. Expected 5 fields: "min hour dom month dow" or a preset (@daily, @hourly, ...).`
      );
    }

    return {
      expr: raw,
      minute: parseField(fields[0], 0, 59),
      hour: parseField(fields[1], 0, 23),
      dom: parseField(fields[2], 1, 31),
      month: parseField(fields[3], 1, 12, MONTH_NAMES),
      dow: parseField(fields[4], 0, 6, DOW_NAMES, true),
    };
  }

  /**
   * Returns `true` when `expr` is a valid 5-field cron expression or preset.
   * @param {string} expr
   * @returns {boolean}
   */
  static validate(expr) {
    try {
      this.parse(expr);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Tests whether a given Date matches the cron expression.
   * Follows standard Vixie cron semantics: when both day-of-month and day-of-week
   * are restricted (neither is `*`), matching either satisfies the day condition.
   * @param {string|Object} exprOrParsed
   * @param {Date} [date=new Date()]
   * @param {string|null} [timezone=null]
   * @returns {boolean}
   */
  static matches(exprOrParsed, date = new Date(), timezone = null) {
    const parsed = typeof exprOrParsed === "string" ? this.parse(exprOrParsed) : exprOrParsed;
    const { minute, hour, dom, month, dow } = getDateParts(date, timezone);

    if (!parsed.minute.values.has(minute)) return false;
    if (!parsed.hour.values.has(hour)) return false;
    if (!parsed.month.values.has(month)) return false;

    const domMatch = parsed.dom.values.has(dom);
    const dowMatch = parsed.dow.values.has(dow);

    if (!parsed.dom.isWildcard && !parsed.dow.isWildcard) {
      return domMatch || dowMatch;
    }
    return domMatch && dowMatch;
  }

  /**
   * Computes the next Date strictly after `fromDate` that matches `expr`.
   * @param {string} expr
   * @param {Date} [fromDate=new Date()]
   * @param {string|null} [timezone=null]
   * @returns {Date|null}
   */
  static nextRun(expr, fromDate = new Date(), timezone = null) {
    const parsed = this.parse(expr);
    const cursor = new Date(fromDate.getTime());
    cursor.setSeconds(0, 0);
    cursor.setMinutes(cursor.getMinutes() + 1);

    // Search up to 4 years (covers leap years like Feb 29).
    const maxIterations = 4 * 366 * 24 * 60;
    for (let i = 0; i < maxIterations; i++) {
      if (this.matches(parsed, cursor, timezone)) {
        return new Date(cursor.getTime());
      }
      cursor.setMinutes(cursor.getMinutes() + 1);
    }
    return null;
  }

  /**
   * Computes the next `count` scheduled run timestamps.
   * @param {string} expr
   * @param {number} [count=5]
   * @param {Date} [fromDate=new Date()]
   * @param {string|null} [timezone=null]
   * @returns {Date[]}
   */
  static nextRuns(expr, count = 5, fromDate = new Date(), timezone = null) {
    const results = [];
    let current = fromDate;
    const limit = Math.max(0, Math.min(100, Number(count) || 5));
    for (let i = 0; i < limit; i++) {
      const next = this.nextRun(expr, current, timezone);
      if (!next) break;
      results.push(next);
      current = next;
    }
    return results;
  }

  /**
   * Schedules a recurring task in-process.
   * If a job with the same `name` already exists (e.g. Next.js HMR), the previous one
   * is cleanly stopped before replacing it.
   *
   * @param {string} expr - 5-field cron expression or preset
   * @param {Function} task - Async or sync task function
   * @param {Object} [options={}]
   * @param {string} [options.name]
   * @param {boolean} [options.preventOverlap=true]
   * @param {boolean} [options.runOnInit=false]
   * @param {boolean} [options.autoStart=true]
   * @param {string} [options.timezone]
   * @param {Function} [options.onError]
   */
  static schedule(expr, task, options = {}) {
    if (typeof task !== "function") {
      throw new Error("[CRON ERROR] Task must be a function.");
    }
    const parsed = this.parse(expr);
    const {
      name = `job_${++cronRegistry.counter}`,
      preventOverlap = true,
      runOnInit = false,
      autoStart = true,
      timezone = null,
      onError = null,
    } = options;

    // Replace existing job with the same name to prevent duplicate schedules on reload.
    if (cronRegistry.jobs.has(name)) {
      cronRegistry.jobs.get(name).stop();
    }

    const state = {
      name,
      expr: parsed.expr,
      timezone,
      running: false,
      active: false,
      timer: null,
      lastRunAt: null,
      lastDurationMs: null,
      lastError: null,
      runs: 0,
      lastMinuteKey: null,
    };

    const execute = async (trigger = "schedule") => {
      if (preventOverlap && state.running) return false;
      state.running = true;
      const started = Date.now();
      state.lastRunAt = new Date(started);
      try {
        await task({ name: state.name, trigger, scheduledAt: state.lastRunAt });
        state.lastError = null;
        state.runs += 1;
        return true;
      } catch (err) {
        state.lastError = err?.message || String(err);
        if (typeof onError === "function") {
          try {
            await onError(err, { name: state.name, trigger });
          } catch {}
        } else {
          console.error(`[CRON ERROR] Job '${state.name}' failed:`, err);
        }
        return false;
      } finally {
        state.lastDurationMs = Date.now() - started;
        state.running = false;
      }
    };

    const scheduleTick = () => {
      if (!state.active) return;
      const now = Date.now();
      // Wake up right after the start of the next minute.
      const msUntilNextMinute = 60000 - (now % 60000) + 25;
      state.timer = setTimeout(() => {
        if (!state.active) return;
        const tickDate = new Date();
        const minuteKey = Math.floor(tickDate.getTime() / 60000);
        if (minuteKey !== state.lastMinuteKey && Cron.matches(parsed, tickDate, timezone)) {
          state.lastMinuteKey = minuteKey;
          execute("schedule");
        }
        scheduleTick();
      }, msUntilNextMinute);
      state.timer.unref?.();
    };

    const handle = {
      name,
      expr: parsed.expr,
      start() {
        if (state.active) return handle;
        state.active = true;
        scheduleTick();
        return handle;
      },
      stop() {
        state.active = false;
        if (state.timer) {
          clearTimeout(state.timer);
          state.timer = null;
        }
        return handle;
      },
      runNow() {
        return execute("manual");
      },
      status() {
        return {
          name: state.name,
          expr: state.expr,
          timezone: state.timezone,
          active: state.active,
          running: state.running,
          runs: state.runs,
          lastRunAt: state.lastRunAt,
          lastDurationMs: state.lastDurationMs,
          lastError: state.lastError,
          nextRunAt: state.active ? Cron.nextRun(parsed.expr, new Date(), timezone) : null,
        };
      },
    };

    cronRegistry.jobs.set(name, handle);

    if (autoStart) handle.start();
    if (runOnInit) execute("init");

    return handle;
  }

  static get(name) {
    return cronRegistry.jobs.get(name) || null;
  }

  static list() {
    return [...cronRegistry.jobs.values()].map((job) => job.status());
  }

  static stop(name) {
    const job = cronRegistry.jobs.get(name);
    if (!job) return false;
    job.stop();
    cronRegistry.jobs.delete(name);
    return true;
  }

  static stopAll() {
    for (const job of cronRegistry.jobs.values()) {
      job.stop();
    }
    cronRegistry.jobs.clear();
  }
}

export { Cron };
export default Cron;
