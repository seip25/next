import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { Database } from "../core/database.js";
import { Model } from "../core/model.js";
import {
  packDeployRelease,
  buildRemoteDeployScript,
  prepareNativeModulesForLinux,
  findForeignGoBinaries,
} from "../core/cli/deploy.js";
import { ensureModelMigration } from "../core/cli/migrate.js";
import { ensureGoRoutesConfig } from "../core/cli/go.js";
import { runInit } from "../core/cli/init.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function makeStandaloneProject(tmp) {
  writeFile(path.join(tmp, "package.json"), JSON.stringify({ name: "shop", version: "1.0.0" }));
  writeFile(path.join(tmp, ".env"), "APP_NAME=shop\nJWT_SECRET=local-dev-secret-local-dev-secret-0000\n");
  const sa = path.join(tmp, ".next", "standalone");
  writeFile(path.join(sa, "server.js"), "console.log('ok');\n");
  // Next.js copies .env files into the standalone output
  writeFile(path.join(sa, ".env"), "JWT_SECRET=local-dev-secret-local-dev-secret-0000\n");
  writeFile(path.join(sa, ".env.production"), "SECRET=1\n");
  // Windows-only native addon (sharp) + generic native addon (better-sqlite3)
  writeFile(path.join(sa, "node_modules", "sharp", "package.json"), JSON.stringify({ name: "sharp", version: "0.34.5", optionalDependencies: { "@img/sharp-win32-x64": "0.34.5" } }));
  writeFile(path.join(sa, "node_modules", "@img", "sharp-win32-x64", "package.json"), JSON.stringify({ name: "@img/sharp-win32-x64", version: "0.34.5" }));
  writeFile(path.join(sa, "node_modules", "@img", "sharp-win32-x64", "lib", "sharp.node"), "MZ");
  writeFile(path.join(sa, "node_modules", "better-sqlite3", "package.json"), JSON.stringify({ name: "better-sqlite3", version: "11.8.1" }));
  writeFile(path.join(sa, "node_modules", "better-sqlite3", "build", "Release", "better_sqlite3.node"), "MZ");
  writeFile(path.join(sa, "node_modules", "react", "package.json"), JSON.stringify({ name: "react", version: "19.0.0" }));
  // Traced (partial) copy of @seip/nextjs: no bin/
  writeFile(path.join(sa, "node_modules", "@seip", "nextjs", "core", "auth.js"), "export {};\n");
  writeFile(path.join(tmp, "database", "migrations", "20260101_000000_create_users.sql"), "-- Up\nCREATE TABLE IF NOT EXISTS users (id INTEGER);\n");
  writeFile(path.join(tmp, "database", "app.db"), "local-db");
}

test("deploy: standalone .env is never shipped without --include-env, but is with it", () => {
  const tmp = makeTmpDir("seip-v008-env-");
  try {
    makeStandaloneProject(tmp);
    packDeployRelease({ cwd: tmp, skipBuild: true, silent: true, archive: false, platform: "linux" });
    const dir = path.join(tmp, "deploy", "1.0.0");
    assert.equal(fs.existsSync(path.join(dir, ".env")), false);
    assert.equal(fs.existsSync(path.join(dir, ".env.production")), false);

    packDeployRelease({ cwd: tmp, skipBuild: true, silent: true, archive: false, includeEnv: true, platform: "linux" });
    assert.match(fs.readFileSync(path.join(dir, ".env"), "utf8"), /APP_NAME=shop/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("deploy: Windows-built native addons are removed and listed for Linux reinstall; full CLI + migrations shipped", () => {
  const tmp = makeTmpDir("seip-v008-native-");
  try {
    makeStandaloneProject(tmp);
    const res = packDeployRelease({ cwd: tmp, skipBuild: true, silent: true, platform: "win32" });
    const dir = res.versionDir;
    assert.equal(fs.existsSync(path.join(dir, "node_modules", "@img", "sharp-win32-x64")), false);
    assert.equal(fs.existsSync(path.join(dir, "node_modules", "better-sqlite3")), false);
    assert.deepEqual(res.nativeReinstall, ["better-sqlite3@11.8.1", "sharp@0.34.5"]);
    assert.deepEqual(res.manifest.nativeReinstall, res.nativeReinstall);

    // Full zero-dependency CLI to run `migrate` / `admin` on the VPS
    assert.ok(fs.existsSync(path.join(dir, "node_modules", "@seip", "nextjs", "bin", "cli.js")));
    assert.ok(fs.existsSync(path.join(dir, "node_modules", "@seip", "nextjs", "core", "cli", "migrate.js")));
    // Migrations travel outside database/ (preserved on the VPS); the local DB never does
    assert.ok(fs.existsSync(path.join(dir, ".seip-release", "migrations", "20260101_000000_create_users.sql")));
    assert.equal(fs.existsSync(path.join(dir, "database")), false);

    // Archive is created with relative paths (works with GNU tar from Git Bash and Windows bsdtar)
    assert.ok(res.archivePath && fs.existsSync(res.archivePath));

    const linux = prepareNativeModulesForLinux(dir, { platform: "linux" });
    assert.deepEqual(linux, { removed: [], reinstall: [] });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("deploy: tar archive works when GNU tar is first in PATH (Git Bash)", { skip: process.platform !== "win32" || !fs.existsSync("C:/Program Files/Git/usr/bin/tar.exe") }, () => {
  const tmp = makeTmpDir("seip-v008-tar-");
  try {
    makeStandaloneProject(tmp);
    const script = `import { packDeployRelease } from ${JSON.stringify(new URL("../core/cli/deploy.js", import.meta.url).href)};
const r = packDeployRelease({ cwd: ${JSON.stringify(tmp)}, skipBuild: true, silent: true, platform: "linux" });
process.stdout.write(String(Boolean(r.archivePath)));`;
    const env = { ...process.env, PATH: `C:\\Program Files\\Git\\usr\\bin;${process.env.PATH}` };
    const out = spawnSync(process.execPath, ["--input-type=module", "-e", script], { env, encoding: "utf8" });
    assert.equal(out.stdout.trim(), "true", out.stderr);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("deploy: foreign Go Route Handler binaries abort the package unless allowed", () => {
  const tmp = makeTmpDir("seip-v008-go-");
  try {
    makeStandaloneProject(tmp);
    writeFile(path.join(tmp, ".next", "server", "go-routes-abc.exe"), "MZ\x90\x00windows");
    writeFile(path.join(tmp, ".next", "server", "go-routes-def"), "\x7fELF linux");
    assert.deepEqual(findForeignGoBinaries(path.join(tmp, ".next")), ["go-routes-abc.exe"]);
    assert.throws(() => packDeployRelease({ cwd: tmp, skipBuild: true, silent: true, archive: false }), /Go Route Handlers/);
    assert.doesNotThrow(() =>
      packDeployRelease({ cwd: tmp, skipBuild: true, silent: true, archive: false, allowForeignBinaries: true, platform: "linux" })
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("deploy: --ssl ships an HTTP-only nginx config for the first deploy", () => {
  const tmp = makeTmpDir("seip-v008-ssl-");
  try {
    makeStandaloneProject(tmp);
    const res = packDeployRelease({ cwd: tmp, skipBuild: true, silent: true, archive: false, ssl: true, domain: "shop.com", platform: "linux" });
    const httpConf = fs.readFileSync(path.join(res.versionDir, "nginx.http.conf"), "utf8");
    assert.doesNotMatch(httpConf, /letsencrypt/);
    assert.match(fs.readFileSync(path.join(res.versionDir, "nginx.conf"), "utf8"), /letsencrypt/);
    assert.equal(res.sslCertPath, "/etc/letsencrypt/live/shop.com/fullchain.pem");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("deploy: remote script avoids needless sudo, world-writable files and stale releases", () => {
  const script = buildRemoteDeployScript({
    appName: "shop",
    version: "1.0.0",
    remoteDir: "/var/www/shop",
    archiveName: "shop-1.0.0.tar.gz",
    mode: "standalone",
    domain: "shop.com",
    useNginx: true,
    useCertbot: true,
    nativeReinstall: ["sharp@0.34.5", "bad; rm -rf /"],
    sslCertPath: "/etc/letsencrypt/live/shop.com/fullchain.pem",
  });
  assert.equal(script.includes("\r"), false);
  assert.match(script, /umask 022/);
  assert.match(script, /--no-same-permissions/);
  assert.match(script, /--no-same-owner/);
  // chown only after mkdir needed sudo, or when the directory is not writable
  assert.match(script, /if ! mkdir -p "\$REMOTE_DIR" 2>\/dev\/null; then\n\s+\$SUDO mkdir -p/);
  assert.match(script, /if \[ ! -w "\$REMOTE_DIR" \]/);
  assert.match(script, /\.seip-release-files/);
  assert.match(script, /NATIVE_PKGS='sharp@0\.34\.5'/);
  assert.match(script, /cleanup\(\) \{ rm -rf "\$PRESERVE_DIR" "\$ARCHIVE_PATH" \$\{NATIVE_TMP:\+"\$NATIVE_TMP"\}; \}/);
  assert.match(script, /if \[ "\$RUN_NPM_INSTALL" = "1" \]; then\n\s+echo "  Reinstalando módulos nativos/);
  assert.match(script, /node "\$SEIP_CLI" migrate/);
  assert.match(script, /nginx\.http\.conf/);
  assert.match(script, /chmod 755/);
});

test("migrations: ensureModelMigration writes one tracked migration per built-in table (idempotent)", async () => {
  const tmp = makeTmpDir("seip-v008-mig-");
  const db = new Database(1, 0, { DB_TYPE: "sqlite", DB_FILE: path.join(tmp, "app.db") });
  try {
    await db.init();
    class Admin extends Model {
      static table = "admins";
      static schema = { id: { type: "int", primary: true, autoIncrement: true }, email: { type: "string", required: true } };
    }
    const first = await ensureModelMigration(db, Admin, { cwd: tmp });
    assert.equal(first.created, true);
    assert.match(first.file, /_create_admins\.sql$/);
    const second = await ensureModelMigration(db, Admin, { cwd: tmp });
    assert.equal(second.created, false);
    assert.equal(second.file, first.file);

    const files = fs.readdirSync(path.join(tmp, "database", "migrations"));
    assert.equal(files.length, 1);
    const applied = await db.query("SELECT name FROM _seip_migrations");
    assert.deepEqual(applied.map((r) => r.name), [first.file]);
    const tables = await db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='admins'");
    assert.equal(tables.length, 1);
  } finally {
    await db.close?.();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("make:go enables experimental.goRoutes in next.config", () => {
  const tmp = makeTmpDir("seip-v008-goroutes-");
  try {
    const cfg = path.join(tmp, "next.config.mjs");
    fs.writeFileSync(cfg, 'const nextConfig = {\n  output: "standalone",\n};\n\nexport default nextConfig;\n');
    assert.equal(ensureGoRoutesConfig(tmp).status, "patched");
    assert.match(fs.readFileSync(cfg, "utf8"), /experimental: \{ goRoutes: true \}/);
    assert.equal(ensureGoRoutesConfig(tmp).status, "already");

    fs.writeFileSync(cfg, "const nextConfig = {\n  experimental: { foo: 1 },\n};\nexport default nextConfig;\n");
    ensureGoRoutesConfig(tmp);
    assert.match(fs.readFileSync(cfg, "utf8"), /experimental: \{ goRoutes: true, foo: 1 \}/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("init: ignores database/backups/ and wires UIProvider into a create-next-app layout", async () => {
  const tmp = makeTmpDir("seip-v008-init-");
  try {
    writeFile(path.join(tmp, "package.json"), JSON.stringify({ name: "demo", dependencies: { next: "16.5.0" } }));
    writeFile(
      path.join(tmp, "src", "app", "layout.js"),
      'import "./globals.css";\nimport {\n  Geist,\n  Geist_Mono,\n} from "next/font/google";\n\nexport default function RootLayout({ children }) {\n  return (\n    <html lang="en">\n      <body>{children}</body>\n    </html>\n  );\n}\n'
    );
    const res = await runInit({ cwd: tmp, silent: true });
    assert.match(fs.readFileSync(path.join(tmp, ".gitignore"), "utf8"), /^database\/backups\/$/m);
    assert.equal(res.layout.status, "patched");
    const layout = fs.readFileSync(path.join(tmp, "src", "app", "layout.js"), "utf8");
    assert.match(layout, /import \{\n  Geist,\n  Geist_Mono,\n\} from "next\/font\/google";\nimport \{ UIProvider \} from "\.\.\/ui\/provider";/);
    assert.match(layout, /THEME_INIT_SCRIPT \}\} \/>/);
    assert.match(layout, /<UIProvider>\{children\}<\/UIProvider>/);
    assert.match(layout, /<html suppressHydrationWarning lang="en">/);
    assert.deepEqual(res.missingPackages, ["tailwindcss", "@tailwindcss/postcss"]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("init: zero missing packages when create-next-app already provides tailwindcss and @tailwindcss/postcss", async () => {
  const tmp = makeTmpDir("seip-v008-cna-");
  try {
    writeFile(
      path.join(tmp, "package.json"),
      JSON.stringify({ name: "cna", dependencies: { next: "16.5.0" }, devDependencies: { tailwindcss: "^4.1.0", "@tailwindcss/postcss": "^4.1.0" } })
    );
    const res = await runInit({ cwd: tmp, silent: true });
    assert.deepEqual(res.missingPackages, []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("templates: no `export const dynamic` (incompatible with cacheComponents) and request data inside <Suspense>", () => {
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(jsx?|tsx?)$/.test(e.name)) files.push(full);
    }
  };
  walk(path.join(REPO_ROOT, "templates"));
  files.push(path.join(REPO_ROOT, "core", "cli", "crud.js"));
  for (const file of files) {
    const src = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(src, /export const dynamic\s*=/, path.relative(REPO_ROOT, file));
    if (/await cookies\(\)/.test(src) && /export default (async )?function \w+(Page|Layout)/.test(src)) {
      assert.match(src, /<Suspense/, `${path.relative(REPO_ROOT, file)} must read cookies inside <Suspense>`);
    }
  }
});
