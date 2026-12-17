import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import colors from "../util/colors.js";
import AdminKit from "../admin.js";
import { makeUi } from "./ui.js";
import { ensureModelMigration } from "./migrate.js";

function readJsonLenient(file) {
  try {
    const raw = fs.readFileSync(file, "utf8");
    const cleaned = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

function resolveAliasBase(cwd) {
  for (const name of ["tsconfig.json", "jsconfig.json"]) {
    const cfg = readJsonLenient(path.join(cwd, name));
    const atPaths = cfg?.compilerOptions?.paths?.["@/*"];
    if (Array.isArray(atPaths) && atPaths.length > 0) {
      const pattern = String(atPaths[0]).replace(/\*$/, "").replace(/\/+$/, "");
      return path.resolve(cwd, pattern || ".");
    }
  }
  return null;
}

function resolveImportSpecifier(fromFile, targetPath, aliasRoot) {
  if (aliasRoot) {
    const rel = path.relative(aliasRoot, targetPath).split(path.sep).join("/");
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
      return `@/${rel}`;
    }
  }
  let rel = path.relative(path.dirname(fromFile), targetPath).split(path.sep).join("/");
  if (!rel.startsWith(".")) rel = `./${rel}`;
  return rel;
}

function detectProjectDirs(cwd, customAppDir = null) {
  const hasSrc = fs.existsSync(path.join(cwd, "src"));
  const appDir = customAppDir
    ? path.resolve(cwd, customAppDir)
    : path.join(cwd, hasSrc ? "src/app" : "app");

  let modelsDir;
  if (fs.existsSync(path.join(cwd, "src", "models")) || hasSrc) {
    modelsDir = path.join(cwd, "src", "models");
  } else if (fs.existsSync(path.join(cwd, "app", "models"))) {
    modelsDir = path.join(cwd, "app", "models");
  } else {
    modelsDir = path.join(cwd, "models");
  }

  const uiDir = path.join(cwd, hasSrc ? "src/ui" : "ui");
  return { appDir, modelsDir, uiDir };
}

function formatLabel(key) {
  const cleaned = String(key || "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : key;
}

function singularizeLabel(label) {
  const raw = String(label || "").trim();
  if (!raw) return "Registro";
  if (/ies$/i.test(raw) && raw.length > 4) return raw.slice(0, -3) + "y";
  if (/(?:status|datos|news|series)$/i.test(raw)) return raw;
  if (/s$/i.test(raw) && !/ss$/i.test(raw) && raw.length > 3) return raw.slice(0, -1);
  return raw;
}

async function resolveTargetModel(cwd, target) {
  const { modelsDir } = detectProjectDirs(cwd);
  const needle = String(target || "").trim().toLowerCase();
  if (!needle) {
    throw new Error("[CRUD ERROR] Debes indicar el nombre del modelo (ej: npx seip make:crud Product).");
  }
  if (!fs.existsSync(modelsDir)) {
    throw new Error(`[CRUD ERROR] No se encontró la carpeta de modelos en ${path.relative(cwd, modelsDir).split(path.sep).join("/")}.`);
  }

  const files = fs
    .readdirSync(modelsDir)
    .filter((f) => (f.endsWith(".js") || f.endsWith(".mjs")) && !f.endsWith(".d.ts"));

  for (const file of files) {
    const base = path.basename(file, path.extname(file)).toLowerCase();
    const fullPath = path.join(modelsDir, file);
    const mod = await import(`${pathToFileURL(fullPath).href}?t=${Date.now()}`);
    for (const [expKey, expVal] of Object.entries(mod)) {
      if (!expVal || typeof expVal.toDDL !== "function" || !expVal.table) continue;
      const className = String(expVal.name || "").toLowerCase();
      const tableName = String(expVal.table || "").toLowerCase();
      if (
        base === needle ||
        className === needle ||
        tableName === needle ||
        tableName === `${needle}s` ||
        `${base}s` === needle
      ) {
        return {
          filePath: fullPath,
          fileBase: path.basename(file, path.extname(file)),
          exportName: expKey,
          ModelClass: expVal,
          info: AdminKit.introspectModel(expVal),
        };
      }
    }
  }

  throw new Error(`[CRUD ERROR] Modelo '${target}' no encontrado en ${path.relative(cwd, modelsDir).split(path.sep).join("/")}.`);
}

function buildFieldList(ModelClass) {
  const pk = ModelClass.primaryKey || "id";
  const schema = ModelClass.schema || {};
  const fields = [];

  for (const [key, def] of Object.entries(schema)) {
    if (key === pk && def?.auto) continue;
    if (key === "created_at" || key === "updated_at" || key === "deleted_at") continue;
    if (def?.hidden && !def?.hash) continue;

    const rawType = String(def?.type || "string").toLowerCase();
    let kind = "text";
    if (def?.hash || key === "password") kind = "password";
    else if (def?.email) kind = "email";
    else if (Array.isArray(def?.values) && def.values.length > 0) kind = "select";
    else if (rawType === "boolean" || rawType === "bool") kind = "boolean";
    else if (rawType === "text" || rawType === "longtext") kind = "textarea";
    else if (["int", "integer", "float", "decimal", "number", "numeric"].includes(rawType)) kind = "number";
    else if (rawType === "date") kind = "date";

    fields.push({
      key,
      label: formatLabel(key),
      type: rawType,
      kind,
      required: Boolean(def?.required),
      defaultValue: def?.default !== undefined ? def.default : kind === "boolean" ? false : "",
      values: Array.isArray(def?.values) ? def.values : null,
    });
  }

  return fields;
}

function buildActionsFile({ modelImportStmt, primaryKey, isIntPk, fields, routePath, needsAuth }) {
  const boolKeys = fields.filter((f) => f.kind === "boolean").map((f) => f.key);
  const numKeys = fields.filter((f) => f.kind === "number").map((f) => f.key);
  const authProp = needsAuth ? "\n    auth: true," : "";
  const parsePk = isIntPk
    ? `const id = /^\\d+$/.test(String(raw?.[${JSON.stringify(primaryKey)}] ?? "")) ? Number(raw[${JSON.stringify(primaryKey)}]) : raw?.[${JSON.stringify(primaryKey)}];`
    : `const id = raw?.[${JSON.stringify(primaryKey)}];`;

  return `"use server";

import { redirect } from "next/navigation";
import { safeAction } from "@seip/nextjs/action";
${modelImportStmt}

const BOOLEAN_KEYS = new Set(${JSON.stringify(boolKeys)});
const NUMBER_KEYS = new Set(${JSON.stringify(numKeys)});

function normalizePayload(data) {
  const out = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (BOOLEAN_KEYS.has(k)) {
      out[k] = v === true || v === 1 || v === "1" || v === "true" || v === "on";
    } else if (NUMBER_KEYS.has(k)) {
      if (v === "" || v === null || v === undefined) continue;
      const n = Number(v);
      if (Number.isFinite(n)) out[k] = n;
    } else {
      out[k] = v;
    }
  }
  return out;
}

export const createItemAction = safeAction(
  {${authProp}
    schema: Model.validator("create"),
    revalidatePaths: [${JSON.stringify(routePath)}],
    revalidateTags: [Model],
  },
  async ({ data }) => {
    await Model.create(normalizePayload(data));
    redirect(${JSON.stringify(routePath)});
  }
);

export const updateItemAction = safeAction(
  {${authProp}
    schema: Model.validator("update"),
    revalidatePaths: [${JSON.stringify(routePath)}],
    revalidateTags: [Model],
  },
  async ({ data, raw }) => {
    ${parsePk}
    if (!id) {
      return { success: false, error: true, status: 400, message: "ID requerido para actualizar." };
    }
    await Model.update(id, normalizePayload(data));
    redirect(${JSON.stringify(routePath)});
  }
);

export const deleteItemAction = safeAction(
  {${authProp}
    revalidatePaths: [${JSON.stringify(routePath)}],
    revalidateTags: [Model],
  },
  async ({ raw }) => {
    ${parsePk}
    if (!id) {
      return { success: false, error: true, status: 400, message: "ID requerido para eliminar." };
    }
    await Model.delete(id);
    return { success: true, deletedId: id };
  }
);
`;
}

function buildFormFile({ uiImport, primaryKey, fields, label, routePath }) {
  const singular = singularizeLabel(label);
  return `"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, CardBody, CardHeader, Checkbox, Input, Select, Textarea, buttonClasses, errorFor } from ${JSON.stringify(uiImport)};
import { createItemAction, updateItemAction } from "./actions";

const FIELDS = ${JSON.stringify(fields, null, 2)};

function toInitialState(initialValues) {
  const out = {};
  for (const field of FIELDS) {
    const raw = initialValues?.[field.key];
    if (field.kind === "boolean") {
      out[field.key] =
        raw !== undefined && raw !== null
          ? raw === true || raw === 1 || raw === "1" || raw === "true"
          : Boolean(field.defaultValue);
    } else if (field.kind === "password") {
      out[field.key] = "";
    } else if (raw !== undefined && raw !== null) {
      out[field.key] = String(raw);
    } else if (field.defaultValue !== undefined && field.defaultValue !== null) {
      out[field.key] = String(field.defaultValue);
    } else {
      out[field.key] = "";
    }
  }
  return out;
}

export function CrudForm({ mode = "create", initialValues = {} }) {
  const isEdit = mode === "edit";
  const actionFn = isEdit ? updateItemAction : createItemAction;
  const [state, formAction, pending] = useActionState(actionFn, null);
  const [values, setValues] = useState(() => toInitialState(initialValues));

  const setField = (key, val) => {
    setValues((prev) => ({ ...prev, [key]: val }));
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm text-muted">
        <Link href={${JSON.stringify(routePath)}} className="hover:text-fg">
          ${label}
        </Link>
        <span>/</span>
        <span className="text-fg">{isEdit ? "Editar" : "Nuevo"}</span>
      </nav>
      <Card>
        <CardHeader
          title={isEdit ? ${JSON.stringify(`Editar ${singular}`)} : ${JSON.stringify(`Nuevo ${singular}`)}}
          description={isEdit ? "Modifica los campos necesarios y guarda los cambios" : "Completa los datos para crear el registro"}
        />
      <CardBody>
        <form action={formAction} className="space-y-4">
          {isEdit && initialValues?.[${JSON.stringify(primaryKey)}] !== undefined && (
            <input
              type="hidden"
              name={${JSON.stringify(primaryKey)}}
              value={String(initialValues[${JSON.stringify(primaryKey)}])}
            />
          )}

          {state?.error && state?.message && (
            <Alert tone="danger">{state.message}</Alert>
          )}

          {FIELDS.map((field) => {
            const err = errorFor(state?.errors, field.key);
            if (field.kind === "boolean") {
              return (
                <div key={field.key} className="py-1">
                  <input type="hidden" name={field.key} value={values[field.key] ? "true" : "false"} />
                  <Checkbox
                    label={field.label}
                    checked={Boolean(values[field.key])}
                    onChange={(e) => setField(field.key, e.target.checked)}
                    error={err}
                  />
                </div>
              );
            }

            if (field.kind === "textarea") {
              return (
                <Textarea
                  key={field.key}
                  name={field.key}
                  label={field.label}
                  value={values[field.key]}
                  onChange={(e) => setField(field.key, e.target.value)}
                  error={err}
                  required={field.required}
                />
              );
            }

            if (field.kind === "select" && Array.isArray(field.values)) {
              return (
                <Select
                  key={field.key}
                  name={field.key}
                  label={field.label}
                  value={values[field.key]}
                  options={field.values}
                  onChange={(e) => setField(field.key, e.target.value)}
                  error={err}
                  required={field.required}
                />
              );
            }

            const inputType =
              field.kind === "number"
                ? "number"
                : field.kind === "email"
                ? "email"
                : field.kind === "password"
                ? "password"
                : field.kind === "date"
                ? "date"
                : "text";

            return (
              <Input
                key={field.key}
                name={field.key}
                type={inputType}
                step={field.kind === "number" ? "any" : undefined}
                label={field.label}
                value={values[field.key]}
                onChange={(e) => setField(field.key, e.target.value)}
                error={err}
                required={!isEdit && field.required}
              />
            );
          })}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <Link href={${JSON.stringify(routePath)}} className={buttonClasses({ variant: "ghost" })}>
              Cancelar
            </Link>
            <Button type="submit" loading={pending}>
              {isEdit ? "Guardar cambios" : "Crear registro"}
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
    </div>
  );
}

export default CrudForm;
`;
}

function buildTableFile({ uiImport, primaryKey, columns, routePath }) {
  return `"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Badge, DataTable } from ${JSON.stringify(uiImport)};
import { deleteItemAction } from "./actions";

const COLUMNS = ${JSON.stringify(columns, null, 2)};
const subscribeNoop = () => () => {};

function LocalDate({ value }) {
  const hydrated = useSyncExternalStore(subscribeNoop, () => true, () => false);
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value ?? "");
  if (!hydrated) {
    const iso = d.toISOString();
    return \`\${iso.slice(0, 10)} \${iso.slice(11, 19)}\`;
  }
  return d.toLocaleString();
}

function formatCell(col, value) {
  if (value === null || value === undefined || value === "") {
    return <span className="text-muted">—</span>;
  }
  if (col.type === "boolean" || col.type === "bool") {
    const active = value === true || value === 1 || value === "1" || value === "true";
    return <Badge tone={active ? "success" : "neutral"} dot>{active ? "Sí" : "No"}</Badge>;
  }
  if (col.type === "datetime" || col.type === "date" || col.type === "timestamp") {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) {
      return <span className="tabular-nums text-xs text-muted"><LocalDate value={d} /></span>;
    }
  }
  return String(value);
}

export function CrudTable({ rows = [] }) {
  const router = useRouter();

  const tableColumns = useMemo(
    () =>
      COLUMNS.map((col) => ({
        key: col.key,
        header: col.label,
        sortable: true,
        render: (_row, value) => formatCell(col, value),
      })),
    []
  );

  const rowActions = useMemo(
    () => [
      {
        label: "Editar",
        href: (row) => \`${routePath}/\${row[${JSON.stringify(primaryKey)}]}/edit\`,
      },
      {
        label: "Eliminar",
        danger: true,
        confirm: {
          title: "¿Eliminar registro?",
          description: "Esta acción no se puede deshacer.",
          confirmText: "Eliminar",
          danger: true,
        },
        onClick: async (row) => {
          const res = await deleteItemAction({ ${primaryKey}: row[${JSON.stringify(primaryKey)}] });
          router.refresh();
          return res;
        },
      },
    ],
    [router]
  );

  return (
    <DataTable
      mode="client"
      exportable={false}
      columns={tableColumns}
      data={rows}
      rowKey={${JSON.stringify(primaryKey)}}
      rowActions={rowActions}
      searchable
      dense
    />
  );
}

export default CrudTable;
`;
}

function buildListPageFile({ modelImportStmt, uiImport, label, routePath, primaryKey, needsAuth }) {
  const singular = singularizeLabel(label);
  const backLink = needsAuth
    ? `\n        <Link href="/dashboard" className="mb-1 inline-flex items-center gap-1 text-xs text-muted hover:text-fg"><svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 19-7-7 7-7" /><path d="M19 12H5" /></svg><span>Volver al panel</span></Link>`
    : "";
  return `import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Skeleton, buttonClasses } from ${JSON.stringify(uiImport)};
${modelImportStmt}
import CrudTable from "./table";${needsAuth ? `\nimport { requireCrudSession } from "./require-session";` : ""}

// Rendered per request (connection()) inside <Suspense>: works with and without \`cacheComponents\`.
export default function CrudListPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-6xl px-4 py-8"><Skeleton className="h-56" /></div>}>
      <CrudListContent />
    </Suspense>
  );
}

async function CrudListContent() {
  await connection();${needsAuth ? "\n  await requireCrudSession();" : ""}
  const rows = await Model.all({ orderBy: { ${primaryKey}: "DESC" } });
  const plainRows = JSON.parse(JSON.stringify(rows || []));

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>${backLink}
          <h1 className="text-2xl font-semibold tracking-tight text-fg">${label}</h1>
          <p className="text-sm text-muted">Listado y gestión de registros</p>
        </div>
        <Link href="${routePath}/new" className={buttonClasses({ variant: "primary" })}>
          <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="M12 5v14" /></svg>
          <span>Nuevo ${singular}</span>
        </Link>
      </div>

      <CrudTable rows={plainRows} />
    </div>
  );
}
`;
}

function buildSessionFile({ routePath }) {
  const loginPath = `/auth/login?from=${encodeURIComponent(routePath)}`;
  return `import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";

/**
 * Generado con \`make:crud --auth\`. Llama a esto al inicio de cada página del CRUD, antes de leer datos:
 * Next.js renderiza layout y página en paralelo, así que un layout no protege los datos de la página.
 * Las Server Actions del CRUD ya exigen sesión con \`auth: true\`.
 */
export async function requireCrudSession() {
  const cookieStore = await cookies();
  return Auth.requireAuth(cookieStore, { redirectTo: ${JSON.stringify(loginPath)} });
}
`;
}

function buildNewPageFile({ uiImport, needsAuth } = {}) {
  if (needsAuth) {
    return `import { Suspense } from "react";
import { Skeleton } from ${JSON.stringify(uiImport)};
import { requireCrudSession } from "../require-session";
import CrudForm from "../form";

// Session is checked inside <Suspense> (cookies are request data): works with and without \`cacheComponents\`.
export default function NewItemPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-4xl px-4 py-8"><Skeleton className="h-64" /></div>}>
      <NewItemContent />
    </Suspense>
  );
}

async function NewItemContent() {
  await requireCrudSession();
  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <CrudForm mode="create" />
    </div>
  );
}
`;
  }
  return `import CrudForm from "../form";

export default function NewItemPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <CrudForm mode="create" />
    </div>
  );
}
`;
}

function buildEditPageFile({ modelImportStmt, uiImport, primaryKey, isIntPk, needsAuth }) {
  const idLookup = isIntPk
    ? `const lookupId = /^\\d+$/.test(String(rawId)) ? Number(rawId) : rawId;`
    : `const lookupId = rawId;`;
  return `import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Skeleton } from ${JSON.stringify(uiImport)};
${modelImportStmt}
import CrudForm from "../../form";${needsAuth ? `\nimport { requireCrudSession } from "../../require-session";` : ""}

// Rendered per request (connection()) inside <Suspense>: works with and without \`cacheComponents\`.
export default function EditItemPage({ params }) {
  return (
    <Suspense fallback={<div className="mx-auto max-w-4xl px-4 py-8"><Skeleton className="h-64" /></div>}>
      <EditItemContent params={params} />
    </Suspense>
  );
}

async function EditItemContent({ params }) {
  await connection();${needsAuth ? "\n  await requireCrudSession();" : ""}
  const resolved = await params;
  const rawId = resolved?.id;
  if (!rawId) notFound();

  ${idLookup}
  const item = await Model.find({ ${primaryKey}: lookupId });
  if (!item) notFound();

  const plainItem = JSON.parse(JSON.stringify(item));

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <CrudForm mode="edit" initialValues={plainItem} />
    </div>
  );
}
`;
}

function writeIfChangedOrAllowed(destPath, content, force, cwd, copied, skipped, backedUp) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  if (fs.existsSync(destPath)) {
    const existing = fs.readFileSync(destPath, "utf8");
    if (!force) {
      skipped.push(path.relative(cwd, destPath).split(path.sep).join("/"));
      return;
    }
    if (existing !== content) {
      const bakPath = `${destPath}.bak`;
      fs.writeFileSync(bakPath, existing, "utf8");
      backedUp.push(path.relative(cwd, bakPath).split(path.sep).join("/"));
    }
  }
  fs.writeFileSync(destPath, content, "utf8");
  copied.push(path.relative(cwd, destPath).split(path.sep).join("/"));
}

export async function makeCrud(modelTarget, options = {}) {
  const cwd = path.resolve(options.cwd || process.cwd());
  const log = options.silent ? () => {} : console.log;
  const force = Boolean(options.force);
  const needsAuth = Boolean(options.auth);

  const { appDir, uiDir } = detectProjectDirs(cwd, options.dir || null);
  const aliasRoot = resolveAliasBase(cwd);
  const { filePath, exportName, ModelClass, info } = await resolveTargetModel(cwd, modelTarget);

  const rawSlug = String(options.route || info.slug || info.table.replace(/_/g, "-"))
    .trim()
    .replace(/^\/+|\/+$/g, "");
  if (!rawSlug || rawSlug.includes("..")) {
    throw new Error(`[CRUD ERROR] Ruta inválida '${rawSlug}'.`);
  }

  const routePath = `/${rawSlug}`;
  const crudDir = path.join(appDir, ...rawSlug.split("/"));
  const primaryKey = info.primaryKey || "id";
  const pkType = String(ModelClass.schema?.[primaryKey]?.type || "int").toLowerCase();
  const isIntPk = ["int", "integer", "bigint"].includes(pkType);
  const label = info.label || formatLabel(info.table);
  const fields = buildFieldList(ModelClass);

  const tableColumns = [
    { key: primaryKey, label: formatLabel(primaryKey), type: "int" },
    ...fields
      .filter((f) => f.kind !== "password")
      .slice(0, 6)
      .map((f) => ({ key: f.key, label: f.label, type: f.type })),
  ];

  const modelBaseTarget = filePath.replace(/\.(js|mjs)$/, "");

  const buildModelImport = (fromFile) => {
    const spec = resolveImportSpecifier(fromFile, modelBaseTarget, aliasRoot);
    return exportName === "default"
      ? `import Model from ${JSON.stringify(spec)};`
      : `import { ${exportName} as Model } from ${JSON.stringify(spec)};`;
  };

  const actionsPath = path.join(crudDir, "actions.js");
  const formPath = path.join(crudDir, "form.jsx");
  const tablePath = path.join(crudDir, "table.jsx");
  const listPagePath = path.join(crudDir, "page.jsx");
  const newPagePath = path.join(crudDir, "new", "page.jsx");
  const editPagePath = path.join(crudDir, "[id]", "edit", "page.jsx");

  const copied = [];
  const skipped = [];
  const backedUp = [];

  writeIfChangedOrAllowed(
    actionsPath,
    buildActionsFile({
      modelImportStmt: buildModelImport(actionsPath),
      primaryKey,
      isIntPk,
      fields,
      routePath,
      needsAuth,
    }),
    force,
    cwd,
    copied,
    skipped,
    backedUp
  );

  writeIfChangedOrAllowed(
    formPath,
    buildFormFile({
      uiImport: resolveImportSpecifier(formPath, uiDir, aliasRoot),
      primaryKey,
      fields,
      label,
      routePath,
    }),
    force,
    cwd,
    copied,
    skipped,
    backedUp
  );

  writeIfChangedOrAllowed(
    tablePath,
    buildTableFile({
      uiImport: resolveImportSpecifier(tablePath, uiDir, aliasRoot),
      primaryKey,
      columns: tableColumns,
      routePath,
    }),
    force,
    cwd,
    copied,
    skipped,
    backedUp
  );

  writeIfChangedOrAllowed(
    listPagePath,
    buildListPageFile({
      modelImportStmt: buildModelImport(listPagePath),
      uiImport: resolveImportSpecifier(listPagePath, uiDir, aliasRoot),
      label,
      routePath,
      primaryKey,
      needsAuth,
    }),
    force,
    cwd,
    copied,
    skipped,
    backedUp
  );

  writeIfChangedOrAllowed(
    newPagePath,
    buildNewPageFile({ uiImport: resolveImportSpecifier(newPagePath, uiDir, aliasRoot), needsAuth }),
    force,
    cwd,
    copied,
    skipped,
    backedUp
  );

  if (needsAuth) {
    writeIfChangedOrAllowed(
      path.join(crudDir, "require-session.js"),
      buildSessionFile({ routePath }),
      force,
      cwd,
      copied,
      skipped,
      backedUp
    );
  }

  writeIfChangedOrAllowed(
    editPagePath,
    buildEditPageFile({
      modelImportStmt: buildModelImport(editPagePath),
      uiImport: resolveImportSpecifier(editPagePath, uiDir, aliasRoot),
      primaryKey,
      isIntPk,
      needsAuth,
    }),
    force,
    cwd,
    copied,
    skipped,
    backedUp
  );

  const ui = makeUi(
    ["datatable", "card", "badge", "button", "input", "select", "checkbox", "alert", "skeleton"],
    { cwd, dir: uiDir, silent: true }
  );

  // Ensure the table exists through a migration file (so `deploy` can create it on the VPS too).
  let migration = null;
  try {
    const dbInstance = ModelClass.getDatabase();
    await dbInstance.init();
    migration = await ensureModelMigration(dbInstance, ModelClass, { cwd });
  } catch {
    // Skip silently if DB is offline during codegen
  }

  log(colors.bold.green(`\n[OK] CRUD generado para ${label} (${routePath})`));
  if (copied.length > 0) log(colors.gray(`  Copiados (${copied.length}): ${copied.join(", ")}`));
  if (skipped.length > 0) log(colors.yellow(`  Ya existían (sin cambios, usa --force): ${skipped.length} archivos`));
  if (backedUp.length > 0) log(colors.gray(`  Respaldos (.bak): ${backedUp.join(", ")}`));
  if (ui.copied.length > 0) log(colors.gray(`  Componentes UI copiados: ${ui.copied.join(", ")}`));
  if (ui.globalCssStatus === "reset") log(colors.gray(`  ${ui.globalCss}: CSS de ejemplo de create-next-app reemplazado por Tailwind v4 (@seip/nextjs UI, respaldo .bak)`));
  if (migration?.created) log(colors.gray(`  Migración creada: ${migration.file}`));
  if (needsAuth) log(colors.gray("  --auth: cada página exige sesión (require-session.js) y las Server Actions usan auth: true"));
  log("");

  return {
    routePath,
    crudDir,
    copied,
    skipped,
    backedUp,
    uiCopied: ui.copied,
  };
}

export default makeCrud;
