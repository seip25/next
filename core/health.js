import { database } from "./database.js";
import Cache from "./cache.js";
import Metrics from "./metrics.js";

export class Health {
  /**
   * Executes readiness & liveness health checks across database, cache, system memory,
   * and any custom check functions provided.
   * @param {Object} [options={}]
   * @param {boolean} [options.checkDb=true]
   * @param {boolean} [options.checkCache=true]
   * @param {boolean} [options.includeSystem=false]
   * @param {Record<string, Function>} [options.checks]
   * @param {any} [options.db]
   * @returns {Promise<{ ok: boolean, status: "ok"|"degraded"|"error", httpStatus: number, timestamp: string, uptimeSeconds: number, checks: Record<string, any>, system?: any }>}
   */
  static async check(options = {}) {
    const {
      checkDb = true,
      checkCache = true,
      includeSystem = false,
      checks = null,
      db = database,
    } = options;

    const results = {};
    let hasError = false;
    let hasDegraded = false;

    if (checkDb) {
      const start = Date.now();
      try {
        await db.init();
        await db.query("SELECT 1 AS ok");
        results.database = {
          ok: true,
          type: db.type || "sqlite",
          latencyMs: Date.now() - start,
        };
      } catch (err) {
        hasError = true;
        results.database = {
          ok: false,
          type: db?.type || "sqlite",
          latencyMs: Date.now() - start,
          error: err?.message || "Database check failed",
        };
      }
    }

    if (checkCache) {
      const ping = await Cache.ping();
      results.cache = ping;
      if (!ping.ok) {
        hasDegraded = true;
      }
    }

    if (checks && typeof checks === "object") {
      for (const [name, fn] of Object.entries(checks)) {
        if (typeof fn !== "function") continue;
        const start = Date.now();
        try {
          const out = await fn();
          const ok = out === true || (out && typeof out === "object" ? out.ok !== false : Boolean(out));
          if (!ok) {
            if (out?.critical === false) hasDegraded = true;
            else hasError = true;
          }
          results[name] =
            out && typeof out === "object"
              ? { latencyMs: Date.now() - start, ...out, ok }
              : { ok, latencyMs: Date.now() - start };
        } catch (err) {
          hasError = true;
          results[name] = {
            ok: false,
            latencyMs: Date.now() - start,
            error: err?.message || "Check failed",
          };
        }
      }
    }

    const ok = !hasError;
    const status = hasError ? "error" : hasDegraded ? "degraded" : "ok";
    const httpStatus = ok ? 200 : 503;

    const payload = {
      ok,
      status,
      httpStatus,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      checks: results,
    };

    if (includeSystem) {
      const snap = await Metrics.collect({ includeDb: false, sampleMs: 50 });
      payload.system = {
        memory: snap.memory,
        cpu: snap.cpu,
        process: snap.process,
        host: snap.host,
      };
    }

    return payload;
  }

  /**
   * Returns a Next.js App Router GET handler reporting JSON health status (200 or 503).
   * @param {Object} [options={}]
   * @returns {(request?: Request) => Promise<Response>}
   */
  static handler(options = {}) {
    return async function healthRouteHandler() {
      const report = await Health.check(options);
      const { httpStatus, ...body } = report;
      return new Response(JSON.stringify(body), {
        status: httpStatus,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      });
    };
  }
}

export default Health;
