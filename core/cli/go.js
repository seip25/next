import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import colors from "../util/colors.js";
import AdminKit from "../admin.js";

const TEMPLATE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "templates", "go");

export const GO_TEMPLATE_FILES = [
  "auth.go",
  "cache.go",
  "sse.go",
  "webhooks.go",
  "metrics.go",
  "metrics_linux.go",
  "metrics_other.go",
  "metrics_stream_route.go",
  "sse_route.go",
];

const INTERNAL_SEIP_FILES = [
  "auth.go",
  "cache.go",
  "sse.go",
  "webhooks.go",
  "metrics.go",
  "metrics_linux.go",
  "metrics_other.go",
];

function detectAppDir(cwd, customDir = null) {
  if (customDir) return path.resolve(cwd, customDir);
  return fs.existsSync(path.join(cwd, "src")) ? path.join(cwd, "src", "app") : path.join(cwd, "app");
}

function detectModelsDirForCwd(cwd) {
  if (fs.existsSync(path.join(cwd, "src", "models"))) return path.join(cwd, "src", "models");
  if (fs.existsSync(path.join(cwd, "src"))) return path.join(cwd, "src", "models");
  if (fs.existsSync(path.join(cwd, "app", "models"))) return path.join(cwd, "app", "models");
  return path.join(cwd, "models");
}

function defaultModuleName(cwd) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(cwd, "package.json"), "utf8"));
    const slug = String(pkg?.name || path.basename(cwd) || "app")
      .toLowerCase()
      .replace(/^@/, "")
      .replace(/[^a-z0-9/_-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return `example.com/${slug || "app"}`;
  } catch {
    return "example.com/app";
  }
}

function ensureGoModule(cwd) {
  const goModPath = path.join(cwd, "go.mod");
  if (fs.existsSync(goModPath)) {
    const content = fs.readFileSync(goModPath, "utf8");
    const match = content.match(/^\s*module\s+([^\s]+)/m);
    if (match?.[1]) {
      return { moduleName: match[1].trim(), created: false, goModPath };
    }
  }
  const moduleName = defaultModuleName(cwd);
  fs.writeFileSync(goModPath, `module ${moduleName}\n\ngo 1.24\n`, "utf8");
  return { moduleName, created: true, goModPath };
}

function copyTemplateFile(srcName, destPath, replacements = {}, force = false, cwd = process.cwd()) {
  let content = fs.readFileSync(path.join(TEMPLATE_DIR, srcName), "utf8");
  for (const [token, value] of Object.entries(replacements)) {
    content = content.replaceAll(token, value);
  }
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  if (fs.existsSync(destPath) && !force) {
    return { status: "skipped", path: path.relative(cwd, destPath).split(path.sep).join("/") };
  }
  fs.writeFileSync(destPath, content, "utf8");
  return { status: "copied", path: path.relative(cwd, destPath).split(path.sep).join("/") };
}

function sanitizeRouteSegments(raw) {
  const clean = String(raw || "")
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .replace(/^api\//, "");
  if (!clean) {
    throw new Error("[GO ERROR] Debes indicar un nombre de ruta válido (ej: notifications).");
  }
  const segments = clean.split("/").filter(Boolean);
  for (const seg of segments) {
    if (seg === "." || seg === ".." || !/^[a-zA-Z0-9_\[\].()-]+$/.test(seg)) {
      throw new Error(`[GO ERROR] Segmento de ruta inválido '${seg}'.`);
    }
  }
  return segments;
}

async function resolveModelInfo(cwd, target) {
  const modelsDir = detectModelsDirForCwd(cwd);
  const needle = String(target || "").trim().toLowerCase();
  if (!needle) {
    throw new Error("[GO ERROR] Debes indicar el nombre del modelo (ej: npx seip make:go model User).");
  }

  if (fs.existsSync(modelsDir)) {
    const files = fs
      .readdirSync(modelsDir)
      .filter((f) => (f.endsWith(".js") || f.endsWith(".mjs")) && !f.endsWith(".d.ts"));
    for (const file of files) {
      const base = path.basename(file, path.extname(file)).toLowerCase();
      try {
        const mod = await import(pathToFileURL(path.join(modelsDir, file)).href);
        const ModelClass = mod.default || mod[Object.keys(mod)[0]];
        if (!ModelClass || typeof ModelClass.toDDL !== "function" || !ModelClass.table) continue;
        const className = String(ModelClass.name || "").toLowerCase();
        const tableName = String(ModelClass.table || "").toLowerCase();
        if (base === needle || className === needle || tableName === needle) {
          return AdminKit.introspectModel(ModelClass);
        }
      } catch {
        // Ignore broken model files during lookup
      }
    }
  }

  const safeTable = needle.replace(/[^a-z0-9_]/g, "");
  if (!safeTable) {
    throw new Error(`[GO ERROR] Nombre de modelo/tabla inválido '${target}'.`);
  }
  return {
    table: safeTable,
    primaryKey: "id",
    slug: safeTable.replace(/_/g, "-"),
    columns: [{ key: "id" }],
    defaultSort: "id",
    defaultDir: "desc",
  };
}

function buildModelGoRoute({ moduleName, info }) {
  const safeTable = /^[a-zA-Z0-9_]+$/.test(info.table) ? info.table : "items";
  const safeCols = (info.columns || [])
    .map((c) => c.key)
    .filter((k) => /^[a-zA-Z0-9_]+$/.test(k));
  if (safeCols.length === 0) safeCols.push("id");
  const sortCol = safeCols.includes(info.defaultSort) ? info.defaultSort : safeCols[0];
  const sortDir = info.defaultDir === "asc" ? "ASC" : "DESC";

  const colLiterals = safeCols.map((c) => `"${c}"`).join(", ");
  const selectCols = safeCols.join(", ");

  return `package route

import (
\t"database/sql"
\t"encoding/json"
\t"net/http"
\t"os"
\t"strconv"
\t"strings"

\t"${moduleName}/internal/seip"
\t// Instala y descomenta el driver SQL de tu base de datos en go.mod:
\t// _ "modernc.org/sqlite"
\t// _ "github.com/lib/pq"
\t// _ "github.com/go-sql-driver/mysql"
)

var allowedCols = []string{${colLiterals}}

func GET(w http.ResponseWriter, r *http.Request) {
\tseip.RequireAuth(handleList)(w, r)
}

func handleList(w http.ResponseWriter, r *http.Request) {
\tpage := parsePositiveInt(r.URL.Query().Get("page"), 1, 100000)
\tlimit := parsePositiveInt(r.URL.Query().Get("limit"), 20, 100)
\toffset := (page - 1) * limit

\tdb, dialect, err := openAppDB()
\tif err != nil {
\t\tw.Header().Set("Content-Type", "application/json")
\t\tw.WriteHeader(http.StatusServiceUnavailable)
\t\t_ = json.NewEncoder(w).Encode(map[string]any{
\t\t\t"error":   true,
\t\t\t"message": err.Error(),
\t\t})
\t\treturn
\t}
\tdefer db.Close()

\tvar total int64
\tif err := db.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM ${safeTable}").Scan(&total); err != nil {
\t\thttp.Error(w, "Database query error", http.StatusInternalServerError)
\t\treturn
\t}

\tquery := "SELECT ${selectCols} FROM ${safeTable} ORDER BY ${sortCol} ${sortDir} LIMIT ? OFFSET ?"
\tif dialect == "postgres" {
\t\tquery = "SELECT ${selectCols} FROM ${safeTable} ORDER BY ${sortCol} ${sortDir} LIMIT $1 OFFSET $2"
\t}

\trows, err := db.QueryContext(r.Context(), query, limit, offset)
\tif err != nil {
\t\thttp.Error(w, "Database query error", http.StatusInternalServerError)
\t\treturn
\t}
\tdefer rows.Close()

\titems := make([]map[string]any, 0)
\tfor rows.Next() {
\t\tvals := make([]any, len(allowedCols))
\t\tptrs := make([]any, len(allowedCols))
\t\tfor i := range vals {
\t\t\tptrs[i] = &vals[i]
\t\t}
\t\tif err := rows.Scan(ptrs...); err != nil {
\t\t\thttp.Error(w, "Row scan failed", http.StatusInternalServerError)
\t\t\treturn
\t\t}
\t\trowMap := make(map[string]any, len(allowedCols))
\t\tfor i, col := range allowedCols {
\t\t\tif b, ok := vals[i].([]byte); ok {
\t\t\t\trowMap[col] = string(b)
\t\t\t} else {
\t\t\t\trowMap[col] = vals[i]
\t\t\t}
\t\t}
\t\titems = append(items, rowMap)
\t}

\tw.Header().Set("Content-Type", "application/json")
\t_ = json.NewEncoder(w).Encode(map[string]any{
\t\t"data":  items,
\t\t"total": total,
\t\t"page":  page,
\t\t"limit": limit,
\t})
}

func openAppDB() (*sql.DB, string, error) {
\tdrivers := sql.Drivers()
\tif len(drivers) == 0 {
\t\treturn nil, "", httpErr("No hay driver database/sql registrado. Agrega modernc.org/sqlite, lib/pq o go-sql-driver/mysql.")
\t}
\tdbURL := strings.TrimSpace(os.Getenv("DATABASE_URL"))
\tdbType := strings.ToLower(strings.TrimSpace(os.Getenv("DB_TYPE")))
\tif dbType == "" {
\t\tswitch {
\t\tcase strings.HasPrefix(dbURL, "postgres"):
\t\t\tdbType = "postgres"
\t\tcase strings.HasPrefix(dbURL, "mysql"):
\t\t\tdbType = "mysql"
\t\tdefault:
\t\t\tdbType = "sqlite"
\t\t}
\t}

\tvar driverName, dsn string
\tswitch dbType {
\tcase "postgres", "pg", "postgresql":
\t\tdriverName = "postgres"
\t\tdsn = dbURL
\tcase "mysql", "mariadb":
\t\tdriverName = "mysql"
\t\tdsn = strings.TrimPrefix(dbURL, "mysql://")
\tdefault:
\t\tdriverName = drivers[0]
\t\tfor _, d := range drivers {
\t\t\tif strings.Contains(d, "sqlite") {
\t\t\t\tdriverName = d
\t\t\t\tbreak
\t\t\t}
\t\t}
\t\tdsn = os.Getenv("DB_FILE")
\t\tif dsn == "" {
\t\t\tdsn = "database/app.db"
\t\t}
\t}

\tdb, err := sql.Open(driverName, dsn)
\treturn db, dbType, err
}

type strErr string

func (e strErr) Error() string { return string(e) }
func httpErr(msg string) error { return strErr(msg) }

func parsePositiveInt(raw string, fallback, max int) int {
\tn, err := strconv.Atoi(strings.TrimSpace(raw))
\tif err != nil || n < 1 {
\t\treturn fallback
\t}
\tif max > 0 && n > max {
\t\treturn max
\t}
\treturn n
}
`;
}

/**
 * Enables `experimental.goRoutes` in next.config.* (without it `next build` fails with
 * "route.go requires experimental.goRoutes: true"). Returns "patched" | "already" | "manual".
 */
export function ensureGoRoutesConfig(cwd) {
  const candidates = ["next.config.mjs", "next.config.ts", "next.config.js"];
  const existing = candidates.map((c) => path.join(cwd, c)).find((p) => fs.existsSync(p));
  if (!existing) {
    fs.writeFileSync(
      path.join(cwd, "next.config.mjs"),
      `/** @type {import('next').NextConfig} */\nconst nextConfig = {\n  output: "standalone",\n  experimental: { goRoutes: true },\n};\n\nexport default nextConfig;\n`,
      "utf8"
    );
    return { status: "patched", file: "next.config.mjs" };
  }
  const file = path.basename(existing);
  const content = fs.readFileSync(existing, "utf8");
  if (/goRoutes\s*:\s*true/.test(content)) return { status: "already", file };
  if (/goRoutes\s*:/.test(content)) return { status: "manual", file };

  let patched = content;
  if (/experimental\s*:\s*\{/.test(content)) {
    patched = content.replace(/(experimental\s*:\s*\{)/, "$1 goRoutes: true,");
  } else {
    patched = content.replace(
      /(const\s+nextConfig(?:\s*:\s*NextConfig)?\s*=\s*\{)/,
      "$1\n  experimental: { goRoutes: true },"
    );
  }
  if (patched === content) return { status: "manual", file };
  fs.writeFileSync(existing, patched, "utf8");
  return { status: "patched", file };
}

/**
 * Scaffolds Go Route Handlers (`route.go` for Next.js 16.5+ `experimental.goRoutes`)
 * and the `internal/seip` Go package (Auth compatible with @seip/nextjs, SSE Hub, and OS metrics).
 *
 * @param {string} [subcommand="init"] - "init" | "sse" | "model"
 * @param {string|null} [target=null] - Route topic for "sse" or Model name for "model"
 * @param {{ cwd?: string, dir?: string, force?: boolean, silent?: boolean }} [options={}]
 */
export async function makeGo(subcommand = "init", target = null, options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const log = options.silent ? () => {} : console.log;
  const force = Boolean(options.force);
  const cmd = String(subcommand || "init").toLowerCase();

  const { moduleName, created: createdGoMod } = ensureGoModule(cwd);
  const appDir = detectAppDir(cwd, options.dir || null);
  const internalDir = path.join(cwd, "internal", "seip");

  const copied = [];
  const skipped = [];

  for (const file of INTERNAL_SEIP_FILES) {
    const res = copyTemplateFile(file, path.join(internalDir, file), { "{{MODULE}}": moduleName }, force, cwd);
    (res.status === "copied" ? copied : skipped).push(res.path);
  }

  if (cmd === "init") {
    const streamDest = path.join(appDir, "api", "admin", "metrics", "stream", "route.go");
    const res = copyTemplateFile("metrics_stream_route.go", streamDest, { "{{MODULE}}": moduleName }, force, cwd);
    (res.status === "copied" ? copied : skipped).push(res.path);
  } else if (cmd === "sse") {
    const segments = sanitizeRouteSegments(target);
    const topic = segments.join("/");
    const sseDest = path.join(appDir, "api", ...segments, "route.go");
    const res = copyTemplateFile(
      "sse_route.go",
      sseDest,
      { "{{MODULE}}": moduleName, "{{TOPIC}}": topic },
      force,
      cwd
    );
    (res.status === "copied" ? copied : skipped).push(res.path);
  } else if (cmd === "model") {
    const info = await resolveModelInfo(cwd, target);
    const routeDest = path.join(appDir, "api", info.slug, "route.go");
    if (fs.existsSync(routeDest) && !force) {
      skipped.push(path.relative(cwd, routeDest).split(path.sep).join("/"));
    } else {
      fs.mkdirSync(path.dirname(routeDest), { recursive: true });
      fs.writeFileSync(routeDest, buildModelGoRoute({ moduleName, info }), "utf8");
      copied.push(path.relative(cwd, routeDest).split(path.sep).join("/"));
    }
  } else {
    throw new Error(`[GO ERROR] Subcomando desconocido '${subcommand}'. Usa: init | sse <ruta> | model <Modelo>.`);
  }

  log(colors.bold.green(`\n[OK] Scaffold Go (${cmd}) listo`));
  if (createdGoMod) log(colors.gray(`  Creado go.mod (module ${moduleName})`));
  if (copied.length > 0) log(colors.gray(`  Copiados: ${copied.join(", ")}`));
  if (skipped.length > 0) log(colors.yellow(`  Ya existían (--force para reemplazar): ${skipped.join(", ")}`));

  const goConfig = ensureGoRoutesConfig(cwd);
  if (goConfig.status === "patched") {
    log(colors.gray(`  ${goConfig.file}: experimental.goRoutes habilitado`));
  } else if (goConfig.status === "manual") {
    log(colors.bold("\nHabilita Go Route Handlers en next.config (Next.js 16.5+ con Turbopack y Go >= 1.24):"));
    log(colors.gray("  export default { experimental: { goRoutes: true } };"));
  }
  log(
    colors.yellow(
      "  Nota: los route.go se compilan para el SO donde corres `next build`; para una VPS Linux haz el build en Linux\n" +
        "  (en WSL, sobre una copia del proyecto en el disco de Linux, no en /mnt/c: npm install ahí rompe los módulos de Windows).\n"
    )
  );

  return { moduleName, createdGoMod, appDir, internalDir, copied, skipped, nextConfig: goConfig };
}

export default makeGo;
