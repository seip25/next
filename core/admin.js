import fs from "node:fs";
import path from "node:path";
import Config from "./config.js";
import TableQuery from "./table.js";

const SENSITIVE_COL_RE = /(password|passwd|secret|otp_secret|otp_recovery|recovery_codes|otp_last_step|token|hash|private_key)/i;

const FRIENDLY_HEADERS = {
  id: "ID",
  email: "Email",
  name: "Nombre",
  title: "Título",
  role: "Rol",
  roles: "Roles",
  status: "Estado",
  active: "Activo",
  enabled: "Habilitado",
  otp_enabled: "2FA",
  last_login_at: "Último acceso",
  created_at: "Creado",
  updated_at: "Actualizado",
  deleted_at: "Eliminado",
};

function isSensitiveColumn(col, def) {
  return Boolean(def?.hidden === true || SENSITIVE_COL_RE.test(String(col || "")));
}

function formatHeader(name) {
  const raw = String(name || "").trim();
  const lower = raw.toLowerCase();
  if (FRIENDLY_HEADERS[lower]) return FRIENDLY_HEADERS[lower];
  return raw
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function serializeValue(val) {
  if (val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "bigint") return val.toString();
  if (Buffer.isBuffer(val)) return `[Buffer ${val.length}B]`;
  return val;
}

function sanitizeRow(row, allowedKeys) {
  const out = {};
  if (!row || typeof row !== "object") return out;
  for (const key of allowedKeys) {
    if (SENSITIVE_COL_RE.test(key)) continue;
    if (Object.hasOwn(row, key)) {
      out[key] = serializeValue(row[key]);
    }
  }
  return out;
}

/**
 * Helpers to inspect `@seip/nextjs` Models and serve read-only Admin views
 * powered by `TableQuery` and `<DataTable mode="url">`.
 */
class AdminKit {
  /**
   * Introspects a `Model` subclass into serializable column descriptors and
   * `TableQuery` whitelists while excluding sensitive/hidden fields.
   * @param {Function} ModelClass
   * @param {Object} [overrides={}]
   */
  static introspectModel(ModelClass, overrides = {}) {
    if (!ModelClass || typeof ModelClass.toDDL !== "function" || !ModelClass.table) {
      throw new Error("[ADMIN ERROR] introspectModel requires a Model subclass with static table and schema.");
    }

    const primaryKey = ModelClass.primaryKey || "id";
    const schema = ModelClass.schema || {};
    const excludeSet = new Set(Array.isArray(overrides.exclude) ? overrides.exclude : []);

    const schemaEntries = Object.entries(schema).map(([key, def]) => [key, def || {}]);
    if (ModelClass.timestamps !== false) {
      if (!schema.created_at) schemaEntries.push(["created_at", { type: "datetime" }]);
      if (!schema.updated_at) schemaEntries.push(["updated_at", { type: "datetime" }]);
    }
    if (ModelClass.softDelete && !schema.deleted_at) {
      schemaEntries.push(["deleted_at", { type: "datetime" }]);
    }

    const filterWhitelist = Array.isArray(overrides.filterable) ? new Set(overrides.filterable) : null;
    const rawCols = [];

    for (const [key, def] of schemaEntries) {
      if (excludeSet.has(key) || isSensitiveColumn(key, def)) continue;
      const type = String(def.type || "string").toLowerCase();
      const searchable =
        def.searchable !== false &&
        ["string", "varchar", "text", "char", "email", "uuid"].includes(type);
      const sortable = def.sortable !== false && !["json", "blob"].includes(type);

      let filter = null;
      if (!filterWhitelist || filterWhitelist.has(key)) {
        if (type === "boolean" || type === "bool") {
          filter = {
            type: "select",
            options: [
              { value: "true", label: "Sí" },
              { value: "false", label: "No" },
            ],
          };
        } else if (Array.isArray(def.enum) && def.enum.length > 0) {
          filter = { type: "select", options: def.enum.map(String) };
        } else if (Array.isArray(overrides.filterOptions?.[key])) {
          filter = { type: "select", options: overrides.filterOptions[key] };
        } else if (
          (filterWhitelist && filterWhitelist.has(key)) ||
          /^(role|status|state|type|category)$/i.test(key)
        ) {
          filter = { type: "text" };
        }
      }

      rawCols.push({
        key,
        header: overrides.labels?.[key] || formatHeader(key),
        type,
        sortable,
        searchable,
        filter,
        hideOnMobile: key === "updated_at" || key === "deleted_at" || type === "json",
      });
    }

    // Choose a readable primary column for mobile card titles.
    const preferredPrimary =
      overrides.primaryColumn ||
      rawCols.find((c) => /^(email|name|title|username|slug)$/i.test(c.key))?.key ||
      rawCols.find((c) => c.key !== primaryKey && c.searchable)?.key ||
      rawCols[0]?.key ||
      primaryKey;

    const columns = rawCols.map(({ searchable: _s, ...col }) => ({
      ...col,
      primary: col.key === preferredPrimary,
    }));

    const searchable = Array.isArray(overrides.searchable)
      ? overrides.searchable.filter((k) => columns.some((c) => c.key === k))
      : rawCols.filter((c) => c.searchable).map((c) => c.key);

    const sortable = Array.isArray(overrides.sortable)
      ? overrides.sortable.filter((k) => columns.some((c) => c.key === k))
      : rawCols.filter((c) => c.sortable).map((c) => c.key);

    const filterable = Array.isArray(overrides.filterable)
      ? overrides.filterable.filter((k) => columns.some((c) => c.key === k))
      : rawCols.filter((c) => Boolean(c.filter)).map((c) => c.key);

    const baseSlug = overrides.slug || String(ModelClass.table || ModelClass.name || "model");
    const slug = baseSlug
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "model";

    const label = overrides.label || ModelClass.label || formatHeader(slug);
    const defaultSort =
      overrides.defaultSort !== undefined
        ? overrides.defaultSort
        : sortable.includes(primaryKey)
          ? primaryKey
          : sortable[0] || null;
    const defaultDir = overrides.defaultDir === "asc" ? "asc" : "desc";

    return {
      model: ModelClass,
      table: ModelClass.table,
      primaryKey,
      slug,
      label,
      columns,
      searchable,
      sortable,
      filterable,
      defaultSort,
      defaultDir,
    };
  }

  /**
   * Detects whether the project has the optional Go SSE metrics route (`route.go`)
   * scaffolded by `npx seip make:go`, avoiding spurious 404 requests in Node-only setups.
   * @param {string} [appRoot]
   * @returns {boolean}
   */
  static hasGoMetricsStream(appRoot = Config.appDir()) {
    const base = path.resolve(appRoot || process.cwd());
    return (
      fs.existsSync(path.join(base, "src", "app", "api", "admin", "metrics", "stream", "route.go")) ||
      fs.existsSync(path.join(base, "app", "api", "admin", "metrics", "stream", "route.go"))
    );
  }

  /**
   * Registers an array of Models (or `{ model, ...overrides }` configs, or custom read-only
   * data sources `{ slug, label, columns, query }`) for the Admin Panel.
   * @param {Array<Function|Object>} entries
   */
  static registerModels(entries = []) {
    const list = [];
    const bySlug = {};
    const usedSlugs = new Set();

    for (const item of entries || []) {
      let introspected;
      if (item && typeof item === "object" && typeof item.query === "function" && !item.model) {
        const rawSlug = String(item.slug || item.label || "resource")
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, "-")
          .replace(/^-+|-+$/g, "") || "resource";
        const primaryKey = item.primaryKey || "id";
        const columns = (item.columns || []).map((c, idx) => {
          const key = typeof c === "string" ? c : c.key;
          return {
            key,
            header: (typeof c === "object" && c.header) || formatHeader(key),
            type: (typeof c === "object" && c.type) || "string",
            sortable: typeof c === "object" ? c.sortable !== false : true,
            filter: (typeof c === "object" && c.filter) || null,
            hideOnMobile: Boolean(typeof c === "object" && c.hideOnMobile),
            primary: typeof c === "object" && c.primary !== undefined ? Boolean(c.primary) : idx === 0,
          };
        });
        introspected = {
          model: null,
          customQuery: item.query,
          table: item.table || rawSlug,
          primaryKey,
          slug: rawSlug,
          label: item.label || formatHeader(rawSlug),
          columns,
          searchable: Array.isArray(item.searchable) ? item.searchable : columns.map((c) => c.key),
          sortable: Array.isArray(item.sortable) ? item.sortable : columns.filter((c) => c.sortable).map((c) => c.key),
          filterable: Array.isArray(item.filterable) ? item.filterable : columns.filter((c) => Boolean(c.filter)).map((c) => c.key),
          defaultSort: item.defaultSort ?? primaryKey,
          defaultDir: item.defaultDir === "asc" ? "asc" : "desc",
        };
      } else {
        const isObj = item && typeof item === "object" && typeof item.model === "function";
        const ModelClass = isObj ? item.model : item;
        const overrides = isObj ? item : {};
        introspected = this.introspectModel(ModelClass, overrides);
      }

      let slug = introspected.slug;
      let suffix = 2;
      while (usedSlugs.has(slug)) {
        slug = `${introspected.slug}-${suffix}`;
        suffix += 1;
      }
      usedSlugs.add(slug);

      const entry = { ...introspected, slug };
      list.push(entry);
      bySlug[slug] = entry;
    }

    const menu = list.map(({ slug, label, table, primaryKey }) => ({
      slug,
      label,
      table,
      primaryKey,
    }));

    return { list, bySlug, menu };
  }

  /**
   * Executes a read-only paginated query for a registered model (or custom read-only source)
   * using URL `searchParams` and sanitizes rows for Next.js Client Components.
   * @param {ReturnType<typeof AdminKit.introspectModel>} entry
   * @param {URLSearchParams|Record<string, any>} searchParams
   * @param {Object} [options={}]
   */
  static async queryModel(entry, searchParams = {}, options = {}) {
    if (!entry || (!entry.model && typeof entry.customQuery !== "function")) {
      throw new Error("[ADMIN ERROR] Invalid registered model entry.");
    }

    const query = TableQuery.parse(searchParams, {
      sortable: entry.sortable,
      filterable: entry.filterable,
      defaultSort: entry.defaultSort,
      defaultDir: entry.defaultDir,
      defaultLimit: options.defaultLimit ?? 10,
      maxLimit: options.maxLimit ?? 100,
    });

    const allowedKeys = entry.columns.map((c) => c.key).filter((k) => !SENSITIVE_COL_RE.test(k));

    if (typeof entry.customQuery === "function") {
      const customRes = await entry.customQuery(query, options);
      const rawRows = Array.isArray(customRes) ? customRes : customRes?.data || [];
      const total = Array.isArray(customRes) ? rawRows.length : Number(customRes?.total ?? rawRows.length);
      const data = rawRows.map((row) => sanitizeRow(row, allowedKeys));
      const limit = query.limit || 10;
      const page = query.page || 1;
      return {
        data,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        query,
      };
    }

    const res = await TableQuery.paginate(entry.model, query, {
      searchable: entry.searchable,
      sortable: entry.sortable,
      filterable: entry.filterable,
      select: allowedKeys.length > 0 ? allowedKeys : [entry.primaryKey],
      maxLimit: options.maxLimit ?? 100,
      withDeleted: options.withDeleted ?? false,
      withHidden: false,
      hydrate: options.hydrate ?? false,
      ...(options.db ? { db: options.db } : {}),
    });

    const data = (res.data || []).map((row) => sanitizeRow(row, allowedKeys));

    return {
      data,
      total: res.total,
      page: res.page,
      limit: res.limit,
      totalPages: res.totalPages,
      query: res.query,
    };
  }
}

export { AdminKit };
export default AdminKit;
