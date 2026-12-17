import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { spawnSync } from "node:child_process";
import { database } from "../core/database.js";
import { Model } from "../core/model.js";
import { makeCrud } from "../core/cli/crud.js";
import { makeDesktop, syncDesktopRoutes } from "../core/cli/desktop.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

test("ui: Input has passwordToggle=true with inline SVG icons; DataTable uses flat-primary; seip-host syncs .dark/.light", () => {
  const inputSrc = read("ui/input.jsx");
  assert.match(inputSrc, /passwordToggle = true/);
  assert.match(inputSrc, /Mostrar contraseña/);

  const tableSrc = read("ui/datatable.jsx");
  assert.match(tableSrc, /a\.danger \? "danger-ghost" : "flat-primary"/);

  const hostSrc = read("templates/desktop/main/seip-host.js");
  assert.match(hostSrc, /classList\.remove\("dark","light"\)/);
  assert.match(hostSrc, /seip-theme-change/);
  assert.doesNotMatch(hostSrc, /data-bs-theme/);
});

test("crud: no nested <Button> in <Link>, confirm dialog on delete, and LocalDate helper", async () => {
  const tmp = makeTmpDir("seip-ui-crud-");
  const prevDb = Model._dbInstance;
  try {
    writeFile(path.join(tmp, "package.json"), JSON.stringify({ name: "conta", type: "module" }));
    writeFile(path.join(tmp, "jsconfig.json"), JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }));
    fs.mkdirSync(path.join(tmp, "src", "app"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "node_modules", "@seip"), { recursive: true });
    fs.symlinkSync(REPO_ROOT, path.join(tmp, "node_modules", "@seip", "nextjs"), process.platform === "win32" ? "junction" : "dir");
    writeFile(
      path.join(tmp, "src", "models", "invoice.js"),
      `import { Model } from "@seip/nextjs/model";
export default class Invoice extends Model {
  static table = "invoices";
  static schema = { id: { type: "int", primary: true, auto: true }, number: { type: "string", required: true } };
}
`
    );
    await makeCrud("Invoice", { cwd: tmp, auth: true, silent: true });
    const listPage = fs.readFileSync(path.join(tmp, "src", "app", "invoices", "page.jsx"), "utf8");
    const formPage = fs.readFileSync(path.join(tmp, "src", "app", "invoices", "form.jsx"), "utf8");
    const tablePage = fs.readFileSync(path.join(tmp, "src", "app", "invoices", "table.jsx"), "utf8");

    assert.doesNotMatch(listPage, /<Link[^>]*>(?:(?!<\/Link>)[\s\S])*?<Button/);
    assert.doesNotMatch(formPage, /<Link[^>]*>(?:(?!<\/Link>)[\s\S])*?<Button/);
    assert.match(listPage, /Volver al panel/);
    assert.match(tablePage, /confirm:\s*\{/);
    assert.match(tablePage, /function LocalDate/);
  } finally {
    Model._dbInstance = prevDb;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("desktop: makeDesktop updates seip-host.js without touching hooks.js or seip.desktop.json", () => {
  const tmp = makeTmpDir("seip-desktop-hooks-");
  try {
    writeFile(path.join(tmp, "package.json"), JSON.stringify({ name: "contabilidad", version: "1.0.0" }));
    writeFile(path.join(tmp, "src", "app", "layout.jsx"), "export default function L({children}){return children}\n");
    writeFile(path.join(tmp, "src", "app", "dashboard", "page.jsx"), "export default function D(){return null}\n");

    makeDesktop({ cwd: tmp, silent: true });
    const hostPath = path.join(tmp, "desktop", "main", "seip-host.js");
    const hooksPath = path.join(tmp, "desktop", "main", "hooks.js");
    const cfgPath = path.join(tmp, "desktop", "seip.desktop.json");
    assert.ok(fs.existsSync(hostPath));
    assert.ok(fs.existsSync(hooksPath));

    const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    assert.equal(cfg.userDataName, "contabilidad");
    assert.equal(cfg.updater.enabled, false);

    // Simulate custom hooks + outdated seip-host.js
    fs.writeFileSync(hooksPath, "export function extendMenu(t){ return [...t, { label: 'Contabilidad' }]; }\n");
    fs.writeFileSync(hostPath, "// old host version\n");

    makeDesktop({ cwd: tmp, silent: true });
    assert.match(fs.readFileSync(hooksPath, "utf8"), /Contabilidad/);
    assert.match(fs.readFileSync(hostPath, "utf8"), /startSeipDesktop/);

    syncDesktopRoutes({ cwd: tmp, silent: true });
    const runtime = JSON.parse(fs.readFileSync(path.join(tmp, "desktop", "main", "runtime.json"), "utf8"));
    assert.equal(runtime.userDataName, "contabilidad");
    assert.equal(runtime.updater.enabled, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("desktop-runtime: automatic pre-update backup, rollback on broken migration, and downgrade guard", () => {
  const tmp = makeTmpDir("seip-desktop-db-up-");
  const userData = path.join(tmp, "userData");
  const migV1 = path.join(tmp, "mig-v1");
  const migV2 = path.join(tmp, "mig-v2");
  const migV3 = path.join(tmp, "mig-v3");

  const runRuntime = (migrationsDir, appVersion, extraCode = "") => {
    const script = `
import { prepareDesktopDatabase } from ${JSON.stringify(new URL("../core/desktop-runtime.js", import.meta.url).href)};
import { database } from ${JSON.stringify(new URL("../core/database.js", import.meta.url).href)};
try {
  const res = await prepareDesktopDatabase({ migrationsDir: ${JSON.stringify(migrationsDir)}, appVersion: ${JSON.stringify(appVersion)} });
  ${extraCode}
  process.stdout.write("\\n__RESULT__:" + JSON.stringify({ ok: true, res }));
} catch (err) {
  process.stdout.write("\\n__RESULT__:" + JSON.stringify({ ok: false, message: err.message, backupRestored: err.backupRestored || null }));
  process.exitCode = 1;
} finally {
  await database.close();
}
`;
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: tmp,
      env: {
        ...process.env,
        DESKTOP_MODE: "true",
        USER_DATA_PATH: userData,
        DB_TYPE: "sqlite",
        DB_FILE: "database/app.db",
        SEIP_APP_VERSION: appVersion,
      },
      encoding: "utf8",
    });
    const marker = "__RESULT__:";
    const idx = r.stdout.lastIndexOf(marker);
    return { ...r, parsed: idx >= 0 ? JSON.parse(r.stdout.slice(idx + marker.length).trim()) : null };
  };

  try {
    // v1.0.0: initial schema + data
    writeFile(
      path.join(migV1, "20260101_000000_create_invoices.sql"),
      "-- Up\nCREATE TABLE IF NOT EXISTS invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT NOT NULL, total REAL NOT NULL);\n"
    );
    const out1 = runRuntime(
      migV1,
      "1.0.0",
      'await database.query("INSERT INTO invoices (number, total) VALUES (?, ?)", ["F-001", 1500]);'
    );
    assert.equal(out1.status, 0, out1.stderr || out1.stdout);
    const p1 = out1.parsed;
    assert.equal(p1.res.migrated, true);
    assert.equal(p1.res.backupPath, null, "fresh install has no pre-existing DB to backup");

    // v1.1.0: add column safely -> creates pre-update-v1.1.0 backup
    fs.cpSync(migV1, migV2, { recursive: true });
    writeFile(path.join(migV2, "20260102_000000_add_tax.sql"), "-- Up\nALTER TABLE invoices ADD COLUMN tax REAL DEFAULT 0;\n");
    const out2 = runRuntime(
      migV2,
      "1.1.0",
      'res.rows = await database.query("SELECT number, total, tax FROM invoices");'
    );
    assert.equal(out2.status, 0, out2.stderr || out2.stdout);
    const p2 = out2.parsed;
    assert.equal(p2.res.pendingCount, 1);
    assert.ok(p2.res.backupPath && fs.existsSync(p2.res.backupPath));
    assert.match(path.basename(p2.res.backupPath), /^pre-update-v1\.1\.0-/);
    assert.equal(p2.res.rows.length, 1);
    assert.equal(p2.res.rows[0].number, "F-001");
    assert.equal(p2.res.rows[0].tax, 0);

    // Downgrade guard: opening v1.1.0 DB with v1.0.0 migrations must fail cleanly
    const outDown = runRuntime(migV1, "1.0.0");
    assert.notEqual(outDown.status, 0);
    assert.match(outDown.parsed.message, /versión más nueva/);

    // v1.2.0 broken: migration 3 creates a temp table, migration 4 fails -> auto-rollback restores v1.1.0 backup
    fs.cpSync(migV2, migV3, { recursive: true });
    writeFile(path.join(migV3, "20260103_000000_temp_table.sql"), "-- Up\nCREATE TABLE temp_v120 (id INTEGER PRIMARY KEY);\n");
    writeFile(path.join(migV3, "20260104_000000_broken.sql"), "-- Up\nTHIS IS INVALID SQL;\n");
    const out3 = runRuntime(migV3, "1.2.0");
    assert.notEqual(out3.status, 0);
    const p3 = out3.parsed;
    assert.ok(p3.backupRestored, "broken migration must auto-restore backup");

    // Verify DB state after auto-rollback
    const outVerify = runRuntime(
      migV2,
      "1.1.0",
      'res.temp = await database.query("SELECT name FROM sqlite_master WHERE type=\'table\' AND name=\'temp_v120\'"); res.rows = await database.query("SELECT number, total FROM invoices");'
    );
    assert.equal(outVerify.status, 0, outVerify.stderr || outVerify.stdout);
    const pVerify = outVerify.parsed;
    assert.equal(pVerify.res.temp.length, 0, "auto-rollback must undo partial batch tables");
    assert.equal(pVerify.res.rows.length, 1);
    assert.equal(pVerify.res.rows[0].number, "F-001");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
