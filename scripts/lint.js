import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { UI_COMPONENTS } from "../core/cli/ui.js";
import { ADMIN_TEMPLATE_FILES } from "../core/cli/admin.js";
import { GO_TEMPLATE_FILES } from "../core/cli/go.js";
import { AUTH_TEMPLATE_FILES } from "../core/cli/auth.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];

function collectJsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectJsFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      out.push(full);
    }
  }
  return out;
}

// 1. Syntax check every .js file via `node --check`
const filesToCheck = [
  path.join(ROOT, "index.js"),
  ...collectJsFiles(path.join(ROOT, "bin")),
  ...collectJsFiles(path.join(ROOT, "core")),
  ...collectJsFiles(path.join(ROOT, "scripts")),
  ...collectJsFiles(path.join(ROOT, "test")),
].filter((f) => fs.existsSync(f));

for (const file of filesToCheck) {
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
  } catch (err) {
    const rel = path.relative(ROOT, file);
    const stderr = err.stderr?.toString("utf8").trim() || err.message;
    errors.push(`Syntax error in ${rel}:\n${stderr}`);
  }
}

// 2. Verify package.json exports and zero mandatory dependencies
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
if (Object.keys(pkg.dependencies || {}).length > 0) {
  errors.push(`package.json must keep zero mandatory dependencies (found: ${Object.keys(pkg.dependencies).join(", ")})`);
}

for (const [subpath, target] of Object.entries(pkg.exports || {})) {
  if (subpath.includes("*")) continue;
  const candidates = typeof target === "string" ? [target] : Object.values(target || {});
  for (const rel of candidates) {
    if (typeof rel !== "string" || rel.includes("*")) continue;
    const abs = path.resolve(ROOT, rel);
    if (!fs.existsSync(abs)) {
      errors.push(`package.json export "${subpath}" references missing file: ${rel}`);
    }
  }
}

// 3. Verify UI_COMPONENTS registry files exist
const uiDir = path.join(ROOT, "ui");
if (!fs.existsSync(path.join(uiDir, "theme.css"))) {
  errors.push("Missing ui/theme.css");
}
for (const [key, entry] of Object.entries(UI_COMPONENTS)) {
  const abs = path.join(uiDir, entry.file);
  if (!fs.existsSync(abs)) {
    errors.push(`UI component "${key}" references missing file: ui/${entry.file}`);
  }
}

// 3b. Verify Admin & Go template files exist
const adminTplDir = path.join(ROOT, "templates", "admin");
for (const file of ADMIN_TEMPLATE_FILES) {
  if (!fs.existsSync(path.join(adminTplDir, file))) {
    errors.push(`Missing admin template file: templates/admin/${file}`);
  }
}
const goTplDir = path.join(ROOT, "templates", "go");
for (const file of GO_TEMPLATE_FILES) {
  if (!fs.existsSync(path.join(goTplDir, file))) {
    errors.push(`Missing Go template file: templates/go/${file}`);
  }
}
const authTplDir = path.join(ROOT, "templates", "auth");
for (const file of AUTH_TEMPLATE_FILES) {
  if (!fs.existsSync(path.join(authTplDir, file))) {
    errors.push(`Missing Auth template file: templates/auth/${file}`);
  }
}

// 4. Verify Turbopack bundler invariant (no static literal optional imports in core/**/*.js)
const STATIC_OPTIONAL_IMPORT_RE = /import\s*\(\s*["'](?:bcrypt|pg|mysql2(?:\/promise)?|better-sqlite3|multer|ws)["']\s*\)/;
for (const file of collectJsFiles(path.join(ROOT, "core"))) {
  const rawSrc = fs.readFileSync(file, "utf8");
  const codeOnly = rawSrc.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  if (STATIC_OPTIONAL_IMPORT_RE.test(codeOnly)) {
    errors.push(`Bundler hazard: static literal optional import found in ${path.relative(ROOT, file)}`);
  }
}

// 5. Verify top-level index.js imports cleanly at runtime
try {
  await import("../index.js");
} catch (err) {
  errors.push(`Failed to import index.js: ${err.message}`);
}

if (errors.length > 0) {
  console.error(`\n[LINT FAILED] ${errors.length} issue(s) found:\n`);
  for (const msg of errors) {
    console.error(` - ${msg}`);
  }
  process.exit(1);
}

console.log(`[LINT OK] Checked ${filesToCheck.length} JS files, package exports, UI catalog, and bundler invariants.`);
