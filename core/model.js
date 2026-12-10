import { randomUUID } from "node:crypto";
import { database } from "./database.js";
import Hash from "./hash.js";
import Validator from "./validate.js";
import Cache from "./cache.js";

/**
 * Attempts Next.js cache revalidation if running inside Next.js server environment.
 * @param {string|string[]} tags
 */
async function tryRevalidateTag(tags) {
  await Cache.revalidate(tags, "max");
}

/**
 * Normalizes values before binding them as SQL parameters.
 * Dialect-specific conversion (booleans, Date, JSON) happens in Database.query().
 * @param {any} value
 * @returns {any}
 */
function normalizeBind(value) {
  if (value === undefined) return null;
  return value;
}

/**
 * Parses an integer option (LIMIT/OFFSET) or throws instead of emitting "LIMIT NaN".
 * @param {any} value
 * @param {string} name
 * @returns {number}
 */
function toSafeInt(value, name) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`[MODEL ERROR] Invalid ${name} '${value}'. Expected a non-negative integer.`);
  }
  return n;
}

function assertIdentifier(col, label = "column identifier") {
  if (typeof col !== "string" || !/^[a-zA-Z0-9_]+$/.test(col)) {
    throw new Error(`[MODEL ERROR] Invalid ${label} '${col}'`);
  }
  return col;
}

function isPlainEqualityValue(val) {
  if (val === null || val instanceof Date) return true;
  if (typeof val === "object") return false;
  return val !== undefined;
}

/**
 * Builds parameterized WHERE clauses from a condition object, validating column identifiers.
 * Throws instead of silently dropping conditions: a dropped condition turns a filtered
 * query into a full-table one (and a filtered DELETE into a mass delete).
 * @param {Object} where
 * @returns {{whereClauses: string[], params: any[], whereSql: string}}
 */
function buildWhere(where) {
  const whereClauses = [];
  const params = [];
  const opMap = {
    $gt: ">",
    $gte: ">=",
    $lt: "<",
    $lte: "<=",
    $ne: "!=",
    $like: "LIKE",
  };

  for (const [col, val] of Object.entries(where || {})) {
    assertIdentifier(col);

    if (val === undefined) {
      throw new Error(`[MODEL ERROR] Condition value for '${col}' is undefined.`);
    }

    if (Array.isArray(val)) {
      if (val.length === 0) {
        whereClauses.push("1 = 0");
      } else {
        whereClauses.push(`${col} IN (${val.map(() => "?").join(", ")})`);
        params.push(...val.map(normalizeBind));
      }
    } else if (val === null) {
      whereClauses.push(`${col} IS NULL`);
    } else if (val instanceof Date) {
      whereClauses.push(`${col} = ?`);
      params.push(normalizeBind(val));
    } else if (typeof val === "object") {
      let added = false;

      for (const [op, opVal] of Object.entries(val)) {
        if (op === "$in" || op === "$nin") {
          if (!Array.isArray(opVal)) {
            throw new Error(`[MODEL ERROR] Operator ${op} for '${col}' requires an array.`);
          }
          if (opVal.length > 0) {
            whereClauses.push(`${col} ${op === "$in" ? "IN" : "NOT IN"} (${opVal.map(() => "?").join(", ")})`);
            params.push(...opVal.map(normalizeBind));
          } else {
            whereClauses.push(op === "$in" ? "1 = 0" : "1 = 1");
          }
          added = true;
        } else if (op === "$notNull" || op === "$null") {
          if (opVal !== true) {
            throw new Error(`[MODEL ERROR] Operator ${op} for '${col}' must be true (omit it otherwise).`);
          }
          whereClauses.push(op === "$null" ? `${col} IS NULL` : `${col} IS NOT NULL`);
          added = true;
        } else if (op === "$ne" && opVal === null) {
          whereClauses.push(`${col} IS NOT NULL`);
          added = true;
        } else if (opMap[op]) {
          whereClauses.push(`${col} ${opMap[op]} ?`);
          params.push(normalizeBind(opVal));
          added = true;
        } else {
          throw new Error(`[MODEL ERROR] Unsupported condition operator '${op}' for column '${col}'.`);
        }
      }

      if (!added) {
        throw new Error(
          `[MODEL ERROR] Empty condition object for column '${col}'. ` +
            "Use explicit operators ($gt, $in, $like, ...) or a plain value."
        );
      }
    } else {
      whereClauses.push(`${col} = ?`);
      params.push(normalizeBind(val));
    }
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";
  return { whereClauses, params, whereSql };
}

/**
 * Validates and builds an ORDER BY clause.
 * @param {string|string[]} [order]
 * @returns {string}
 */
function buildOrder(order) {
  if (!order) return "";
  const rawParts = Array.isArray(order) ? order : String(order).split(",");
  const safeParts = [];

  for (const part of rawParts) {
    const trimmed = String(part).trim();
    if (!trimmed) continue;
    if (!/^[a-zA-Z0-9_]+(\s+(ASC|DESC))?$/i.test(trimmed)) {
      throw new Error(`[MODEL ERROR] Invalid ORDER BY expression '${trimmed}'`);
    }
    safeParts.push(trimmed);
  }

  return safeParts.length > 0 ? `ORDER BY ${safeParts.join(", ")}` : "";
}

function buildSelect(select) {
  if (!select || select === "*") return "*";
  const cols = Array.isArray(select)
    ? select
    : String(select)
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
  if (cols.length === 0) return "*";
  return cols.map((c) => assertIdentifier(c, "SELECT column")).join(", ");
}

const FLUENT_OPS = new Set(["=", "!=", "<>", ">", ">=", "<", "<=", "LIKE", "NOT LIKE"]);

/**
 * Fluent Query Builder returned by `Model.query()`.
 */
class ModelQuery {
  constructor(modelClass) {
    this.model = modelClass;
    this._select = null;
    this._conditions = []; // Array<{ connector: 'AND'|'OR', sql: string, params: any[], hasDeletedAt: boolean }>
    this._orders = [];
    this._limit = null;
    this._offset = null;
    this._withDeleted = false;
    this._withHidden = false;
    this._hydrate = undefined;
    this._oneMany = [];
    this._belongsTo = [];
  }

  select(...cols) {
    const flat = cols.flat().filter(Boolean);
    this._select = flat.length > 0 ? flat : null;
    return this;
  }

  _addCondition(connector, colOrObj, opOrVal, maybeVal) {
    if (typeof colOrObj === "object" && colOrObj !== null) {
      const { whereClauses, params } = buildWhere(colOrObj);
      if (whereClauses.length > 0) {
        const sql = whereClauses.length > 1 ? `(${whereClauses.join(" AND ")})` : whereClauses[0];
        this._conditions.push({
          connector,
          sql,
          params,
          hasDeletedAt: "deleted_at" in colOrObj,
        });
      }
      return this;
    }

    const col = assertIdentifier(colOrObj);
    if (arguments.length === 3) {
      // (connector, col, val)
      const val = opOrVal;
      const { whereClauses, params } = buildWhere({ [col]: val });
      this._conditions.push({
        connector,
        sql: whereClauses[0],
        params,
        hasDeletedAt: col === "deleted_at",
      });
      return this;
    }

    const op = String(opOrVal || "=").trim().toUpperCase();
    if (!FLUENT_OPS.has(op)) {
      throw new Error(`[MODEL ERROR] Unsupported query operator '${opOrVal}'.`);
    }
    if (maybeVal === undefined) {
      throw new Error(`[MODEL ERROR] Condition value for '${col}' is undefined.`);
    }
    if (maybeVal === null) {
      if (op === "=") {
        this._conditions.push({ connector, sql: `${col} IS NULL`, params: [], hasDeletedAt: col === "deleted_at" });
      } else if (op === "!=" || op === "<>") {
        this._conditions.push({ connector, sql: `${col} IS NOT NULL`, params: [], hasDeletedAt: col === "deleted_at" });
      } else {
        throw new Error(`[MODEL ERROR] Operator '${op}' cannot be used with NULL.`);
      }
      return this;
    }

    this._conditions.push({
      connector,
      sql: `${col} ${op} ?`,
      params: [normalizeBind(maybeVal)],
      hasDeletedAt: col === "deleted_at",
    });
    return this;
  }

  where(colOrObj, opOrVal, maybeVal) {
    if (arguments.length <= 2) return this._addCondition("AND", colOrObj, opOrVal);
    return this._addCondition("AND", colOrObj, opOrVal, maybeVal);
  }

  orWhere(colOrObj, opOrVal, maybeVal) {
    if (arguments.length <= 2) return this._addCondition("OR", colOrObj, opOrVal);
    return this._addCondition("OR", colOrObj, opOrVal, maybeVal);
  }

  whereIn(col, values) {
    return this._addCondition("AND", { [col]: { $in: values } });
  }

  whereNotIn(col, values) {
    return this._addCondition("AND", { [col]: { $nin: values } });
  }

  whereNull(col) {
    return this._addCondition("AND", { [col]: { $null: true } });
  }

  whereNotNull(col) {
    return this._addCondition("AND", { [col]: { $notNull: true } });
  }

  orderBy(col, dir = "ASC") {
    const cleanCol = assertIdentifier(col);
    const cleanDir = String(dir || "ASC").trim().toUpperCase();
    if (cleanDir !== "ASC" && cleanDir !== "DESC") {
      throw new Error(`[MODEL ERROR] Invalid ORDER BY direction '${dir}'.`);
    }
    this._orders.push(`${cleanCol} ${cleanDir}`);
    return this;
  }

  limit(n) {
    this._limit = toSafeInt(n, "limit");
    return this;
  }

  offset(n) {
    this._offset = toSafeInt(n, "offset");
    return this;
  }

  withDeleted(enabled = true) {
    this._withDeleted = Boolean(enabled);
    return this;
  }

  withHidden(enabled = true) {
    this._withHidden = Boolean(enabled);
    return this;
  }

  hydrate(mode = true) {
    this._hydrate = mode;
    return this;
  }

  with(relations = {}) {
    if (relations.oneMany) {
      const list = Array.isArray(relations.oneMany) ? relations.oneMany : [relations.oneMany];
      this._oneMany.push(...list);
    }
    if (relations.belongsTo) {
      const list = Array.isArray(relations.belongsTo) ? relations.belongsTo : [relations.belongsTo];
      this._belongsTo.push(...list);
    }
    return this;
  }

  _compileWhere() {
    const parts = [];
    const params = [];
    let mentionsDeletedAt = false;

    for (let i = 0; i < this._conditions.length; i++) {
      const c = this._conditions[i];
      if (c.hasDeletedAt) mentionsDeletedAt = true;
      if (i === 0) {
        parts.push(c.sql);
      } else {
        parts.push(`${c.connector} ${c.sql}`);
      }
      params.push(...c.params);
    }

    let expr = parts.join(" ");
    if (this.model.softDelete && !this._withDeleted && !mentionsDeletedAt) {
      expr = expr ? `(${expr}) AND deleted_at IS NULL` : "deleted_at IS NULL";
    }

    return {
      whereSql: expr ? `WHERE ${expr}` : "",
      whereExpr: expr,
      params,
    };
  }

  _formatOptions() {
    return {
      withHidden: this._withHidden,
      ...(this._hydrate !== undefined ? { hydrate: this._hydrate } : {}),
    };
  }

  async get() {
    const selectSql = buildSelect(this._select);
    const { whereSql, params } = this._compileWhere();
    const orderSql = this._orders.length > 0 ? `ORDER BY ${this._orders.join(", ")}` : "";
    let limitSql = "";
    if (this._limit !== null) {
      limitSql = `LIMIT ${this._limit}`;
      if (this._offset !== null) limitSql += ` OFFSET ${this._offset}`;
    } else if (this._offset !== null) {
      // Standard SQL requires LIMIT with OFFSET in SQLite/MySQL.
      limitSql = `LIMIT -1 OFFSET ${this._offset}`;
    }

    const sql = `SELECT ${selectSql} FROM ${this.model.table} ${whereSql} ${orderSql} ${limitSql}`.trim();
    const rows = (await this.model.getDatabase().query(sql, params)) || [];
    const fmtOpts = this._formatOptions();
    const results = rows.map((r) => this.model.formatRow(r, fmtOpts));

    if (results.length > 0) {
      await this.model._attachRelations(results, {
        oneMany: this._oneMany.length > 0 ? this._oneMany : null,
        belongsTo: this._belongsTo.length > 0 ? this._belongsTo : null,
        withDeleted: this._withDeleted,
        withHidden: this._withHidden,
        hydrate: this._hydrate,
      });
    }

    return results;
  }

  async first() {
    const prevLimit = this._limit;
    this._limit = 1;
    try {
      const rows = await this.get();
      return rows[0] || null;
    } finally {
      this._limit = prevLimit;
    }
  }

  async count() {
    const { whereSql, params } = this._compileWhere();
    const sql = `SELECT COUNT(*) as total FROM ${this.model.table} ${whereSql}`.trim();
    const row = await this.model.getDatabase().query(sql, params, { return_row: true });
    return Number(row?.total || row?.count || 0);
  }

  async exists() {
    return (await this.count()) > 0;
  }

  async pluck(col) {
    const cleanCol = assertIdentifier(col);
    const { whereSql, params } = this._compileWhere();
    const orderSql = this._orders.length > 0 ? `ORDER BY ${this._orders.join(", ")}` : "";
    let limitSql = "";
    if (this._limit !== null) {
      limitSql = `LIMIT ${this._limit}`;
      if (this._offset !== null) limitSql += ` OFFSET ${this._offset}`;
    }
    const sql = `SELECT ${cleanCol} FROM ${this.model.table} ${whereSql} ${orderSql} ${limitSql}`.trim();
    const rows = (await this.model.getDatabase().query(sql, params)) || [];
    const fmtOpts = this._formatOptions();
    return rows.map((r) => this.model.formatRow(r, fmtOpts)[cleanCol]);
  }

  async paginate(options = {}) {
    const page = Math.max(1, parseInt(options.page, 10) || 1);
    const limit = Math.max(1, parseInt(options.limit, 10) || 10);
    const selectSql = buildSelect(this._select);
    const { whereSql, params } = this._compileWhere();
    const orderSql = this._orders.length > 0 ? `ORDER BY ${this._orders.join(", ")}` : "";
    const sql = `SELECT ${selectSql} FROM ${this.model.table} ${whereSql} ${orderSql}`.trim();

    const result = await this.model.getDatabase().paginate(sql, params, {
      page,
      limit,
      ...(options.maxLimit !== undefined ? { maxLimit: options.maxLimit } : {}),
    });
    const fmtOpts = this._formatOptions();
    result.data = result.data.map((r) => this.model.formatRow(r, fmtOpts));

    if (result.data.length > 0 && (this._oneMany.length > 0 || this._belongsTo.length > 0)) {
      await this.model._attachRelations(result.data, {
        oneMany: this._oneMany.length > 0 ? this._oneMany : null,
        belongsTo: this._belongsTo.length > 0 ? this._belongsTo : null,
        withDeleted: this._withDeleted,
        withHidden: this._withHidden,
        hydrate: this._hydrate,
      });
    }
    return result;
  }

  async delete(options = {}) {
    if (this._conditions.length === 0) {
      throw new Error("[MODEL ERROR] Refusing to run DELETE without WHERE conditions.");
    }
    const { whereExpr, params } = this._compileWhere();
    let sql;
    const execParams = [...params];

    if (this.model.softDelete && !options.force) {
      const now = new Date();
      if (this.model.timestamps) {
        sql = `UPDATE ${this.model.table} SET deleted_at = ?, updated_at = ? WHERE ${whereExpr}`;
        execParams.unshift(now, now);
      } else {
        sql = `UPDATE ${this.model.table} SET deleted_at = ? WHERE ${whereExpr}`;
        execParams.unshift(now);
      }
    } else {
      sql = `DELETE FROM ${this.model.table} WHERE ${whereExpr}`;
    }

    const changes = await this.model.getDatabase().query(sql, execParams);
    await this.model.invalidateCache();
    return changes;
  }
}

/**
 * Lightweight ActiveRecord Model for Next.js and Node.js.
 * Provides schema validation, relationships, soft deletes, optional hydration,
 * fluent Query Builder, DDL generation, and automatic Next.js cache revalidation.
 */
class Model {
  static table = "models";
  static primaryKey = "id";
  static timestamps = true;
  static softDelete = false;
  /**
   * Opt-in automatic row hydration (`json` -> object, `boolean` -> true/false,
   * and with `"dates"` also `date`/`datetime`/`timestamp` -> Date).
   * Disabled by default to preserve raw SQLite/MySQL row shapes for backwards compatibility.
   * @type {boolean|"dates"}
   */
  static hydrate = false;
  static schema = {};
  static _dbInstance = null;

  static getDatabase() {
    return this._dbInstance || this.database || this.db || database;
  }

  static setDatabase(db) {
    this._dbInstance = db;
  }

  static getCacheTag(id = null) {
    if (id !== null && id !== undefined) {
      return Cache.tag(`model:${this.table}:${id}`);
    }
    return Cache.tag(`model:${this.table}`);
  }

  static async invalidateCache(id = null) {
    const tags = [this.getCacheTag()];
    if (id !== null && id !== undefined) {
      tags.push(this.getCacheTag(id));
    }
    await tryRevalidateTag(tags);
  }

  static query() {
    return new ModelQuery(this);
  }

  static filterHidden(row, withHidden = false) {
    if (!row || typeof row !== "object" || withHidden) return row;
    const clean = { ...row };
    for (const [col, config] of Object.entries(this.schema)) {
      if (config.hidden && col in clean) {
        delete clean[col];
      }
    }
    return clean;
  }

  /**
   * Converts raw DB column values according to `static schema` types:
   * - `json`: JSON.parse() when stored as string (SQLite)
   * - `boolean` / `bool`: converts 1/0/"1"/"0"/"true"/"false" to boolean
   * - `date` / `datetime` / `timestamp`: converts to Date when `mode === "dates"`
   * @param {Object} row
   * @param {boolean|"dates"} [mode=true]
   * @returns {Object}
   */
  static hydrateRow(row, mode = true) {
    if (!row || typeof row !== "object" || !mode) return row;
    const out = { ...row };
    for (const [col, def] of Object.entries(this.schema)) {
      if (!(col in out)) continue;
      const val = out[col];
      if (val === null || val === undefined) continue;
      const type = String(def?.type || "").toLowerCase();

      if (type === "json") {
        if (typeof val === "string") {
          try {
            out[col] = JSON.parse(val);
          } catch {
            // Keep raw string if column contains non-JSON text.
          }
        }
      } else if (type === "boolean" || type === "bool") {
        if (typeof val === "number") {
          out[col] = val !== 0;
        } else if (typeof val === "string") {
          const lower = val.trim().toLowerCase();
          if (lower === "1" || lower === "true") out[col] = true;
          else if (lower === "0" || lower === "false") out[col] = false;
        }
      } else if (mode === "dates" && (type === "date" || type === "datetime" || type === "timestamp")) {
        if (!(val instanceof Date)) {
          const d = new Date(val);
          if (!Number.isNaN(d.getTime())) out[col] = d;
        }
      }
    }
    return out;
  }

  /**
   * Applies hidden-column filtering and optional hydration to a single row.
   * @param {Object} row
   * @param {Object} [options={}]
   * @returns {Object}
   */
  static formatRow(row, options = {}) {
    if (!row || typeof row !== "object") return row;
    const clean = this.filterHidden(row, options.withHidden);
    const hydrateMode = options.hydrate !== undefined ? options.hydrate : this.hydrate;
    return hydrateMode ? this.hydrateRow(clean, hydrateMode) : clean;
  }

  static resolveForeignKey(targetModel) {
    for (const [col, def] of Object.entries(targetModel.schema)) {
      if (def.references === this.table || def.references === `${this.table}.${this.primaryKey}`) {
        return col;
      }
      if (def.references && typeof def.references === "object" && def.references.table === this.table) {
        return col;
      }
    }

    const singular = this.table.endsWith("s") ? this.table.slice(0, -1) : this.table;
    const candidates = [`${singular}_id`, `${this.table}_id`, `id_${singular}`, `id_${this.table}`];

    for (const c of candidates) {
      if (targetModel.schema[c]) {
        return c;
      }
    }

    return `${singular}_id`;
  }

  static async _attachRelations(results, options = {}) {
    if (!results || results.length === 0) return results;

    if (options.oneMany) {
      const targets = Array.isArray(options.oneMany) ? options.oneMany : [options.oneMany];
      const primaryKeys = results.map((r) => r[this.primaryKey]).filter((id) => id !== undefined && id !== null);

      for (const target of targets) {
        const fk = this.resolveForeignKey(target);
        const relatedList = primaryKeys.length > 0
          ? await target.all({
              where: { [fk]: primaryKeys },
              withDeleted: options.withDeleted,
              withHidden: options.withHidden,
              ...(options.hydrate !== undefined ? { hydrate: options.hydrate } : {}),
            })
          : [];

        const grouped = new Map();
        for (const rel of relatedList) {
          const parentId = rel[fk];
          if (!grouped.has(parentId)) grouped.set(parentId, []);
          grouped.get(parentId).push(rel);
        }

        for (const item of results) {
          item[target.table] = grouped.get(item[this.primaryKey]) || [];
        }
      }
    }

    if (options.belongsTo) {
      const parents = Array.isArray(options.belongsTo) ? options.belongsTo : [options.belongsTo];

      for (const parent of parents) {
        const fk = parent.resolveForeignKey(this);
        const parentIds = [...new Set(results.map((r) => r[fk]).filter((id) => id !== undefined && id !== null))];

        const parentList = parentIds.length > 0
          ? await parent.all({
              where: { [parent.primaryKey]: parentIds },
              withDeleted: options.withDeleted,
              withHidden: options.withHidden,
              ...(options.hydrate !== undefined ? { hydrate: options.hydrate } : {}),
            })
          : [];

        const parentMap = new Map();
        for (const p of parentList) {
          parentMap.set(p[parent.primaryKey], p);
        }

        const singularParent = parent.table.endsWith("s") ? parent.table.slice(0, -1) : parent.table;
        for (const item of results) {
          item[singularParent] = parentMap.get(item[fk]) || null;
        }
      }
    }

    return results;
  }

  static async find(idOrConditions, options = {}) {
    const where = typeof idOrConditions === "object" && idOrConditions !== null
      ? { ...idOrConditions }
      : { [this.primaryKey]: idOrConditions };

    if (this.softDelete && !options.withDeleted && !("deleted_at" in where)) {
      where.deleted_at = null;
    }

    const { params, whereSql } = buildWhere(where);
    const sql = `SELECT * FROM ${this.table} ${whereSql} LIMIT 1`;

    const row = await this.getDatabase().query(sql, params, { return_row: true });
    if (!row) return null;

    const result = this.formatRow(row, options);

    if (options.oneMany) {
      const targets = Array.isArray(options.oneMany) ? options.oneMany : [options.oneMany];
      for (const target of targets) {
        const fk = this.resolveForeignKey(target);
        const related = await target.all({
          where: { [fk]: result[this.primaryKey] },
          withDeleted: options.withDeleted,
          withHidden: options.withHidden,
          ...(options.hydrate !== undefined ? { hydrate: options.hydrate } : {}),
        });
        result[target.table] = related;
      }
    }

    if (options.belongsTo) {
      const parents = Array.isArray(options.belongsTo) ? options.belongsTo : [options.belongsTo];
      for (const parent of parents) {
        const fk = parent.resolveForeignKey(this);
        const parentId = result[fk];
        const singularParent = parent.table.endsWith("s") ? parent.table.slice(0, -1) : parent.table;
        if (parentId !== undefined && parentId !== null) {
          const parentRow = await parent.find(parentId, {
            withDeleted: options.withDeleted,
            withHidden: options.withHidden,
            ...(options.hydrate !== undefined ? { hydrate: options.hydrate } : {}),
          });
          result[singularParent] = parentRow;
        } else {
          result[singularParent] = null;
        }
      }
    }

    return result;
  }

  static async all(options = {}) {
    const where = { ...(options.where || {}) };
    if (this.softDelete && !options.withDeleted && !("deleted_at" in where)) {
      where.deleted_at = null;
    }

    const selectSql = buildSelect(options.select);
    const { params, whereSql } = buildWhere(where);
    const orderSql = buildOrder(options.order);

    let limitSql = "";
    if (options.limit !== undefined && options.limit !== null) {
      limitSql = `LIMIT ${toSafeInt(options.limit, "limit")}`;
      if (options.offset !== undefined && options.offset !== null) {
        limitSql += ` OFFSET ${toSafeInt(options.offset, "offset")}`;
      }
    } else if (options.offset !== undefined && options.offset !== null) {
      limitSql = `LIMIT -1 OFFSET ${toSafeInt(options.offset, "offset")}`;
    }

    const sql = `SELECT ${selectSql} FROM ${this.table} ${whereSql} ${orderSql} ${limitSql}`.trim();
    const rows = (await this.getDatabase().query(sql, params)) || [];
    const results = rows.map((r) => this.formatRow(r, options));

    if (results.length > 0) {
      await this._attachRelations(results, options);
    }

    return results;
  }

  static async paginate(options = {}) {
    const page = Math.max(1, parseInt(options.page, 10) || 1);
    const limit = Math.max(1, parseInt(options.limit, 10) || 10);
    const where = { ...(options.where || {}) };

    if (this.softDelete && !options.withDeleted && !("deleted_at" in where)) {
      where.deleted_at = null;
    }

    const selectSql = buildSelect(options.select);
    const { params, whereSql } = buildWhere(where);
    const orderSql = buildOrder(options.order);

    const sql = `SELECT ${selectSql} FROM ${this.table} ${whereSql} ${orderSql}`.trim();
    const result = await this.getDatabase().paginate(sql, params, {
      page,
      limit,
      ...(options.maxLimit !== undefined ? { maxLimit: options.maxLimit } : {}),
    });

    result.data = result.data.map((r) => this.formatRow(r, options));
    if (result.data.length > 0 && (options.oneMany || options.belongsTo)) {
      await this._attachRelations(result.data, options);
    }
    return result;
  }

  static async _insertOne(data = {}) {
    const payload = {};
    const cols = [];
    const placeholders = [];
    const params = [];

    const now = new Date();

    for (const [col, def] of Object.entries(this.schema)) {
      const type = String(def.type || "").toLowerCase();
      if (col === this.primaryKey && def.auto) {
        if (type === "uuid") {
          // UUID primary keys are generated in JS so the same code works on
          // SQLite/MySQL (Postgres also has a DB-side default).
          payload[col] = data[col] !== undefined ? data[col] : randomUUID();
        }
        continue;
      }

      if (col in data && data[col] !== undefined) {
        let val = data[col];
        if (def.hash && typeof val === "string" && val.length > 0) {
          const isAlreadyHashed = val.startsWith("$scrypt$") || /^\$2[aby]\$\d{2}\$/.test(val);
          if (!isAlreadyHashed) {
            val = await Hash.make(val);
          }
        }
        payload[col] = val;
      } else if (def.default !== undefined) {
        payload[col] = typeof def.default === "function" ? def.default() : def.default;
      }
    }

    if (this.timestamps) {
      if (!("created_at" in payload)) payload.created_at = now;
      if (!("updated_at" in payload)) payload.updated_at = now;
    }

    for (const [col, val] of Object.entries(payload)) {
      cols.push(col);
      placeholders.push("?");
      params.push(val !== undefined ? val : null);
    }

    if (cols.length === 0) {
      throw new Error(`[MODEL ERROR] Cannot insert into '${this.table}' with no columns or values.`);
    }

    const db = this.getDatabase();
    const returningClause = db.type === "postgres" ? ` RETURNING ${this.primaryKey}` : "";
    const sql = `INSERT INTO ${this.table} (${cols.join(", ")}) VALUES (${placeholders.join(", ")})${returningClause}`;
    const insertRes = await db.query(sql, params, db.type === "postgres" ? { return_row: true } : {});
    if (db.type === "postgres" && insertRes && typeof insertRes === "object") {
      return insertRes[this.primaryKey];
    }
    if (payload[this.primaryKey] !== undefined && payload[this.primaryKey] !== null) {
      // Explicit primary key supplied/generated by us (e.g. UUID, slug or custom numeric id).
      return payload[this.primaryKey];
    }
    return insertRes;
  }

  static async create(data = {}) {
    const insertId = await this._insertOne(data);
    await this.invalidateCache(
      insertId !== null && insertId !== undefined && typeof insertId !== "object" ? insertId : null
    );
    return insertId;
  }

  /**
   * Inserts multiple records inside a single database transaction and returns their IDs.
   * @param {Array<Object>} rows
   * @returns {Promise<Array<number|string>>}
   */
  static async createMany(rows = []) {
    if (!Array.isArray(rows) || rows.length === 0) return [];
    const ids = await this.getDatabase().transaction(async () => {
      const inserted = [];
      for (const row of rows) {
        inserted.push(await this._insertOne(row));
      }
      return inserted;
    });
    await this.invalidateCache();
    return ids;
  }

  static async update(idOrConditions, data = {}, options = {}) {
    const where = typeof idOrConditions === "object" && idOrConditions !== null
      ? { ...idOrConditions }
      : { [this.primaryKey]: idOrConditions };

    if (this.softDelete && !options.withDeleted && !("deleted_at" in where)) {
      where.deleted_at = null;
    }

    const sets = [];
    const params = [];

    for (const [col, def] of Object.entries(this.schema)) {
      if (col === this.primaryKey) continue;
      // undefined means "not provided" (e.g. optional form field), not NULL.
      if (col in data && data[col] !== undefined) {
        let val = data[col];
        if (def.hash) {
          // Empty password inputs in edit forms must not wipe the stored password hash.
          if (val === "") continue;
          if (typeof val === "string" && val.length > 0) {
            const isAlreadyHashed = val.startsWith("$scrypt$") || /^\$2[aby]\$\d{2}\$/.test(val);
            if (!isAlreadyHashed) {
              val = await Hash.make(val);
            }
          }
        }
        sets.push(`${col} = ?`);
        params.push(val);
      }
    }

    if (sets.length === 0) return 0;

    if (this.timestamps && !("updated_at" in data)) {
      sets.push("updated_at = ?");
      params.push(new Date());
    }

    const { whereClauses, params: whereParams } = buildWhere(where);
    if (whereClauses.length === 0) {
      throw new Error("[MODEL ERROR] Refusing to run UPDATE without WHERE conditions.");
    }
    params.push(...whereParams);

    const sql = `UPDATE ${this.table} SET ${sets.join(", ")} WHERE ${whereClauses.join(" AND ")}`;
    const changes = await this.getDatabase().query(sql, params);

    const targetId = typeof idOrConditions !== "object" && idOrConditions !== null ? idOrConditions : null;
    await this.invalidateCache(targetId);
    return changes;
  }

  /**
   * Atomically increments a numeric column (COALESCE(col, 0) + amount).
   * @param {number|string|Object} idOrConditions
   * @param {string} col
   * @param {number} [amount=1]
   * @param {Object} [options={}]
   * @returns {Promise<number>}
   */
  static async increment(idOrConditions, col, amount = 1, options = {}) {
    const cleanCol = assertIdentifier(col);
    const delta = Number(amount);
    if (!Number.isFinite(delta)) {
      throw new Error(`[MODEL ERROR] Invalid increment amount '${amount}'.`);
    }

    const where = typeof idOrConditions === "object" && idOrConditions !== null
      ? { ...idOrConditions }
      : { [this.primaryKey]: idOrConditions };

    if (this.softDelete && !options.withDeleted && !("deleted_at" in where)) {
      where.deleted_at = null;
    }

    const { whereClauses, params: whereParams } = buildWhere(where);
    if (whereClauses.length === 0) {
      throw new Error("[MODEL ERROR] Refusing to run INCREMENT without WHERE conditions.");
    }

    const sets = [`${cleanCol} = COALESCE(${cleanCol}, 0) + ?`];
    const params = [delta];
    if (this.timestamps) {
      sets.push("updated_at = ?");
      params.push(new Date());
    }
    params.push(...whereParams);

    const sql = `UPDATE ${this.table} SET ${sets.join(", ")} WHERE ${whereClauses.join(" AND ")}`;
    const changes = await this.getDatabase().query(sql, params);
    const targetId = typeof idOrConditions !== "object" && idOrConditions !== null ? idOrConditions : null;
    await this.invalidateCache(targetId);
    return changes;
  }

  static async decrement(idOrConditions, col, amount = 1, options = {}) {
    const delta = Number(amount);
    if (!Number.isFinite(delta)) {
      throw new Error(`[MODEL ERROR] Invalid decrement amount '${amount}'.`);
    }
    return this.increment(idOrConditions, col, -delta, options);
  }

  static async delete(idOrConditions, options = {}) {
    const where = typeof idOrConditions === "object" && idOrConditions !== null
      ? { ...idOrConditions }
      : { [this.primaryKey]: idOrConditions };

    if (Object.keys(where).length === 0) {
      throw new Error("[MODEL ERROR] Refusing to run DELETE without WHERE conditions.");
    }

    if (options.cascade && options.cascade.length > 0) {
      // All-or-nothing: a failure half-way must not leave orphaned/partially deleted rows.
      return this.getDatabase().transaction(async () => {
        const records = await this.all({ where, withDeleted: true });
        for (const rec of records) {
          const id = rec[this.primaryKey];
          for (const childModel of options.cascade) {
            if (childModel !== this) {
              const fk = this.resolveForeignKey(childModel);
              await childModel.delete({ [fk]: id }, { force: options.force });
            }
          }
        }
        return this.delete(where, { force: options.force });
      });
    }

    if (this.softDelete && !options.force && !("deleted_at" in where)) {
      where.deleted_at = null;
    }

    const { whereClauses, params } = buildWhere(where);

    let sql = "";
    if (this.softDelete && !options.force) {
      const now = new Date();
      if (this.timestamps) {
        sql = `UPDATE ${this.table} SET deleted_at = ?, updated_at = ? WHERE ${whereClauses.join(" AND ")}`;
        params.unshift(now, now);
      } else {
        sql = `UPDATE ${this.table} SET deleted_at = ? WHERE ${whereClauses.join(" AND ")}`;
        params.unshift(now);
      }
    } else {
      sql = `DELETE FROM ${this.table} WHERE ${whereClauses.join(" AND ")}`;
    }

    const changes = await this.getDatabase().query(sql, params);
    const targetId = typeof idOrConditions !== "object" && idOrConditions !== null ? idOrConditions : null;
    await this.invalidateCache(targetId);
    return changes;
  }

  static async restore(idOrConditions) {
    if (!this.softDelete) return 0;

    const where = typeof idOrConditions === "object" && idOrConditions !== null
      ? { ...idOrConditions }
      : { [this.primaryKey]: idOrConditions };

    if (!("deleted_at" in where)) {
      where.deleted_at = { $notNull: true };
    }

    const { whereClauses, params } = buildWhere(where);
    if (whereClauses.length === 0) {
      throw new Error("[MODEL ERROR] Refusing to run RESTORE without WHERE conditions.");
    }

    let sql;
    if (this.timestamps) {
      sql = `UPDATE ${this.table} SET deleted_at = NULL, updated_at = ? WHERE ${whereClauses.join(" AND ")}`;
      params.unshift(new Date());
    } else {
      sql = `UPDATE ${this.table} SET deleted_at = NULL WHERE ${whereClauses.join(" AND ")}`;
    }
    const changes = await this.getDatabase().query(sql, params);

    const targetId = typeof idOrConditions !== "object" && idOrConditions !== null ? idOrConditions : null;
    await this.invalidateCache(targetId);
    return changes;
  }

  static validator(mode = "create", lang = "es") {
    const rules = {};
    for (const [col, def] of Object.entries(this.schema)) {
      if (col === this.primaryKey && def.auto) continue;
      if (col === "created_at" || col === "updated_at" || col === "deleted_at") continue;

      const rule = { ...def };
      const type = String(def.type || "").toLowerCase();

      if (
        (type === "int" ||
          type === "integer" ||
          type === "bigint" ||
          type === "float" ||
          type === "double" ||
          type === "decimal" ||
          type === "number") &&
        rule.number === undefined
      ) {
        rule.number = true;
      } else if ((type === "boolean" || type === "bool") && rule.boolean === undefined) {
        rule.boolean = true;
      } else if ((type === "date" || type === "datetime" || type === "timestamp") && rule.date === undefined) {
        rule.date = true;
      } else if ((type === "string" || type === "") && def.length !== undefined && rule.max === undefined) {
        rule.max = def.length;
      }

      if (mode === "update") {
        rule.required = false;
      }
      rules[col] = rule;
    }

    return new Validator(rules, lang);
  }

  static async first(where = {}, options = {}) {
    return this.find(where, options);
  }

  static async pluck(col, options = {}) {
    const cleanCol = assertIdentifier(col);
    const OPTION_KEYS = new Set(["where", "order", "limit", "offset", "withDeleted", "withHidden", "hydrate"]);
    const keys = options && typeof options === "object" ? Object.keys(options) : [];
    const isQueryOptions = keys.length === 0 || keys.some((k) => OPTION_KEYS.has(k));
    const queryOpts = isQueryOptions ? { ...options, select: [cleanCol] } : { where: options, select: [cleanCol] };
    const rows = await this.all(queryOpts);
    return rows.map((r) => r[cleanCol]);
  }

  static async count(where = {}, options = {}) {
    const conds = { ...where };
    if (this.softDelete && !options.withDeleted && !("deleted_at" in conds)) {
      conds.deleted_at = null;
    }
    const { params, whereSql } = buildWhere(conds);
    const sql = `SELECT COUNT(*) as total FROM ${this.table} ${whereSql}`.trim();
    const row = await this.getDatabase().query(sql, params, { return_row: true });
    return Number(row?.total || row?.count || 0);
  }

  static async exists(where = {}, options = {}) {
    const total = await this.count(where, options);
    return total > 0;
  }

  static async firstOrCreate(where, defaults = {}) {
    const existing = await this.find(where);
    if (existing) return existing;
    const base = {};
    for (const [k, v] of Object.entries(where || {})) {
      if (isPlainEqualityValue(v)) base[k] = v;
    }
    const newId = await this.create({ ...base, ...defaults });
    return this.find(newId);
  }

  static async updateOrCreate(where, values = {}) {
    const existing = await this.find(where);
    if (existing) {
      const pk = existing[this.primaryKey];
      await this.update(pk, values);
      return this.find(pk);
    }
    const base = {};
    for (const [k, v] of Object.entries(where || {})) {
      if (isPlainEqualityValue(v)) base[k] = v;
    }
    const newId = await this.create({ ...base, ...values });
    return this.find(newId);
  }

  static columnToSQL(col, def, dialect = "sqlite") {
    const declaredType = def.type ? String(def.type).toLowerCase() : "";
    const type = declaredType || "string";
    const integerPkTypes = ["int", "integer", "bigint", "serial", "number"];
    // Auto-increment only for integer primary keys. An explicit non-integer
    // type (uuid/string) keeps its type even when `auto` is set.
    const isAutoIntegerPk =
      def.primary && (integerPkTypes.includes(type) || (def.auto === true && !declaredType));

    if (isAutoIntegerPk) {
      if (dialect === "postgres") {
        return type === "bigint" ? `${col} BIGSERIAL PRIMARY KEY` : `${col} SERIAL PRIMARY KEY`;
      }
      if (dialect === "mysql") {
        return type === "bigint" ? `${col} BIGINT AUTO_INCREMENT PRIMARY KEY` : `${col} INT AUTO_INCREMENT PRIMARY KEY`;
      }
      return `${col} INTEGER PRIMARY KEY AUTOINCREMENT`;
    }

    let typeStr = "VARCHAR(255)";
    if (type === "int" || type === "integer") typeStr = dialect === "postgres" ? "INTEGER" : "INT";
    if (type === "bigint") typeStr = "BIGINT";
    if (type === "float" || type === "double" || type === "decimal") typeStr = "DECIMAL(10,2)";
    if (type === "text") typeStr = "TEXT";
    if (type === "boolean" || type === "bool") typeStr = dialect === "sqlite" ? "INTEGER" : "BOOLEAN";
    if (type === "date" || type === "datetime" || type === "timestamp") {
      typeStr = dialect === "mysql" ? "DATETIME" : "TIMESTAMP";
    }
    if (type === "json") typeStr = dialect === "postgres" ? "JSONB" : (dialect === "sqlite" ? "TEXT" : "JSON");
    if (type === "uuid") {
      typeStr = dialect === "postgres" ? "UUID" : (dialect === "mysql" ? "CHAR(36)" : "TEXT");
    }
    if (type === "string") {
      typeStr = `VARCHAR(${def.length || 255})`;
    }

    let sqlCol = `${col} ${typeStr}`;

    if (def.primary) {
      // Non-integer primary keys (UUID, slug, string) keep their declared type.
      sqlCol += " PRIMARY KEY";
      if (!def.nullable) sqlCol += " NOT NULL";
      if (def.auto && type === "uuid" && dialect === "postgres") {
        sqlCol += " DEFAULT gen_random_uuid()";
      }
    } else if (def.required && !def.nullable) {
      sqlCol += " NOT NULL";
    }

    if (def.unique) sqlCol += " UNIQUE";

    if (def.default !== undefined && typeof def.default !== "function") {
      const defaultValue = def.default;
      let defVal;
      if (typeof defaultValue === "string") {
        defVal = `'${defaultValue.replace(/'/g, "''")}'`;
      } else if (typeof defaultValue === "boolean") {
        defVal = dialect === "postgres" ? (defaultValue ? "TRUE" : "FALSE") : (defaultValue ? "1" : "0");
      } else if (defaultValue === null) {
        defVal = "NULL";
      } else {
        defVal = String(defaultValue);
      }
      sqlCol += ` DEFAULT ${defVal}`;
    }

    return sqlCol;
  }

  static toDDL(dialect = "sqlite") {
    const columns = [];
    const foreignKeys = [];

    for (const [col, def] of Object.entries(this.schema)) {
      columns.push(`  ${this.columnToSQL(col, def, dialect)}`);

      if (def.references) {
        let refTable = "";
        let refCol = "id";
        if (typeof def.references === "string") {
          const parts = def.references.split(".");
          refTable = parts[0];
          if (parts[1]) refCol = parts[1];
        } else if (def.references && def.references.table) {
          refTable = def.references.table;
          if (def.references.column) refCol = def.references.column;
        }

        if (refTable) {
          const onAction = def.onDelete ? def.onDelete.toUpperCase() : (def.nullable ? "SET NULL" : "CASCADE");
          foreignKeys.push(`  FOREIGN KEY (${col}) REFERENCES ${refTable}(${refCol}) ON DELETE ${onAction}`);
        }
      }
    }

    if (this.timestamps) {
      if (!this.schema.created_at) {
        columns.push(dialect === "mysql" ? "  created_at DATETIME DEFAULT CURRENT_TIMESTAMP" : "  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
      }
      if (!this.schema.updated_at) {
        columns.push(dialect === "mysql" ? "  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP" : "  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP");
      }
    }

    if (this.softDelete && !this.schema.deleted_at) {
      columns.push(dialect === "mysql" ? "  deleted_at DATETIME NULL" : "  deleted_at TIMESTAMP NULL");
    }

    const allLines = columns.concat(foreignKeys);
    return `CREATE TABLE IF NOT EXISTS ${this.table} (\n${allLines.join(",\n")}\n);`;
  }
}

export { Model, ModelQuery };
export default Model;
