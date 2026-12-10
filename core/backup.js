import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import Config from "./config.js";
import { database } from "./database.js";

const execFileAsync = promisify(execFile);
const gzipAsync = promisify(zlib.gzip);
const gunzipAsync = promisify(zlib.gunzip);

const SQLITE_HEADER = Buffer.from("SQLite format 3\0", "utf8");

function formatStamp() {
  return new Date()
    .toISOString()
    .replace("T", "_")
    .replace(/[:.]/g, "-")
    .replace(/Z$/, "");
}

function isBackupFilename(name) {
  return /\.(sqlite|db|sql)(\.gz)?$/i.test(name);
}

function buildPgEnvAndArgs(db) {
  const env = { ...process.env };
  const cfg = db.config || {};
  const connUrl = cfg.connectionString || process.env.DATABASE_URL;
  if (connUrl && (connUrl.startsWith("postgres://") || connUrl.startsWith("postgresql://"))) {
    return { env, args: [connUrl] };
  }
  const args = [];
  if (cfg.host) args.push("-h", String(cfg.host));
  if (cfg.port) args.push("-p", String(cfg.port));
  if (cfg.user) args.push("-U", String(cfg.user));
  if (cfg.database) args.push("-d", String(cfg.database));
  if (cfg.password) env.PGPASSWORD = String(cfg.password);
  return { env, args };
}

function buildMysqlEnvAndArgs(db) {
  const env = { ...process.env };
  const cfg = db.config || {};
  const args = [];
  if (cfg.host) args.push("-h", String(cfg.host));
  if (cfg.port) args.push("-P", String(cfg.port));
  if (cfg.user) args.push("-u", String(cfg.user));
  if (cfg.password) env.MYSQL_PWD = String(cfg.password);
  if (cfg.database) args.push(String(cfg.database));
  return { env, args };
}

function resolveSqlitePath(db) {
  const rawFile = db?.sqliteConfig?.filename;
  if (!rawFile || rawFile === ":memory:") return rawFile || null;
  const baseDir = Config.isDesktop() ? Config.userDataDir() : process.cwd();
  return path.isAbsolute(rawFile) ? rawFile : path.resolve(baseDir, rawFile);
}

export class Backup {
  static getBackupDir(dir = null) {
    if (dir && String(dir).trim()) return path.resolve(String(dir).trim());
    if (process.env.SEIP_BACKUP_DIR && process.env.SEIP_BACKUP_DIR.trim()) {
      return path.resolve(process.env.SEIP_BACKUP_DIR.trim());
    }
    const base = Config.isDesktop() ? Config.userDataDir() : process.cwd();
    return path.join(base, "database", "backups");
  }

  static async list(options = {}) {
    const dir = this.getBackupDir(options.dir);
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return [];
    }

    const items = [];
    for (const entry of entries) {
      if (!entry.isFile() || !isBackupFilename(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      try {
        const stat = await fsp.stat(fullPath);
        items.push({
          filename: entry.name,
          path: fullPath,
          size: stat.size,
          gzip: entry.name.endsWith(".gz"),
          type: entry.name.includes(".sql.") || entry.name.endsWith(".sql") ? "sql" : "sqlite",
          createdAt: stat.mtime.toISOString(),
          mtimeMs: stat.mtimeMs,
        });
      } catch {
        // ignore stat errors
      }
    }

    items.sort((a, b) => b.mtimeMs - a.mtimeMs || b.filename.localeCompare(a.filename));
    return items.map(({ mtimeMs, ...rest }) => rest);
  }

  static async create(options = {}) {
    const {
      dir = null,
      db = database,
      gzip = true,
      keep = 10,
      prefix = "backup",
    } = options;

    const backupDir = this.getBackupDir(dir);
    await fsp.mkdir(backupDir, { recursive: true });
    await db.init();

    const dbType = db.type || "sqlite";
    const stamp = formatStamp();
    const safePrefix = String(prefix || "backup").replace(/[^a-zA-Z0-9._-]/g, "-");

    let targetFilename;
    let targetPath;

    if (dbType === "sqlite") {
      const sourceFile = resolveSqlitePath(db);
      if (!sourceFile || sourceFile === ":memory:") {
        throw new Error("[BACKUP ERROR] Cannot backup in-memory SQLite database.");
      }

      const ext = gzip ? ".sqlite.gz" : ".sqlite";
      targetFilename = `${safePrefix}-${stamp}${ext}`;
      targetPath = path.join(backupDir, targetFilename);

      const tmpSnapshot = path.join(
        os.tmpdir(),
        `seip-vacuum-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`
      );
      let rawBytes;
      try {
        const escaped = tmpSnapshot.replace(/'/g, "''");
        await db.query(`VACUUM INTO '${escaped}'`);
        rawBytes = await fsp.readFile(tmpSnapshot);
      } catch {
        // Fallback when VACUUM INTO is unavailable
        await db.close();
        try {
          rawBytes = await fsp.readFile(sourceFile);
        } finally {
          await db.init();
        }
      } finally {
        await fsp.unlink(tmpSnapshot).catch(() => {});
      }

      if (gzip) {
        const gz = await gzipAsync(rawBytes);
        await fsp.writeFile(targetPath, gz);
      } else {
        await fsp.writeFile(targetPath, rawBytes);
      }
    } else if (dbType === "postgres") {
      const ext = gzip ? ".sql.gz" : ".sql";
      targetFilename = `${safePrefix}-${stamp}${ext}`;
      targetPath = path.join(backupDir, targetFilename);
      const { env, args } = buildPgEnvAndArgs(db);
      const { stdout } = await execFileAsync("pg_dump", args, {
        env,
        maxBuffer: 256 * 1024 * 1024,
      });
      const buf = Buffer.from(stdout, "utf8");
      await fsp.writeFile(targetPath, gzip ? await gzipAsync(buf) : buf);
    } else if (dbType === "mysql") {
      const ext = gzip ? ".sql.gz" : ".sql";
      targetFilename = `${safePrefix}-${stamp}${ext}`;
      targetPath = path.join(backupDir, targetFilename);
      const { env, args } = buildMysqlEnvAndArgs(db);
      const { stdout } = await execFileAsync("mysqldump", args, {
        env,
        maxBuffer: 256 * 1024 * 1024,
      });
      const buf = Buffer.from(stdout, "utf8");
      await fsp.writeFile(targetPath, gzip ? await gzipAsync(buf) : buf);
    } else {
      throw new Error(`[BACKUP ERROR] Unsupported database type '${dbType}'.`);
    }

    const stat = await fsp.stat(targetPath);

    const pruned = [];
    if (keep && Number(keep) > 0) {
      const all = await this.list({ dir: backupDir });
      const excess = all.slice(Number(keep));
      for (const old of excess) {
        try {
          await fsp.unlink(old.path);
          pruned.push(old.filename);
        } catch {
          // ignore
        }
      }
    }

    return {
      path: targetPath,
      filename: targetFilename,
      dir: backupDir,
      type: dbType,
      gzip: Boolean(gzip),
      size: stat.size,
      pruned,
    };
  }

  static async restore(backupFile, options = {}) {
    if (!backupFile || !String(backupFile).trim()) {
      throw new Error("[BACKUP ERROR] Backup file path is required.");
    }
    const { db = database, dir = null } = options;

    let resolved = path.resolve(String(backupFile).trim());
    if (!fs.existsSync(resolved)) {
      const inDir = path.join(this.getBackupDir(dir), String(backupFile).trim());
      if (fs.existsSync(inDir)) {
        resolved = inDir;
      } else {
        throw new Error(`[BACKUP ERROR] Backup file not found: ${backupFile}`);
      }
    }

    const rawFile = await fsp.readFile(resolved);
    if (rawFile.length === 0) {
      throw new Error(`[BACKUP ERROR] Backup file is empty: ${resolved}`);
    }

    const isGzip = resolved.endsWith(".gz") || (rawFile[0] === 0x1f && rawFile[1] === 0x8b);
    const data = isGzip ? await gunzipAsync(rawFile) : rawFile;
    const dbType = db.type || "sqlite";

    if (dbType === "sqlite") {
      const targetFile = resolveSqlitePath(db);
      if (!targetFile || targetFile === ":memory:") {
        throw new Error("[BACKUP ERROR] Cannot restore into in-memory SQLite database.");
      }
      if (data.length < SQLITE_HEADER.length || !data.subarray(0, SQLITE_HEADER.length).equals(SQLITE_HEADER)) {
        throw new Error("[BACKUP ERROR] Invalid SQLite backup file header.");
      }

      await fsp.mkdir(path.dirname(targetFile), { recursive: true });
      const tmpRestore = `${targetFile}.restore-${process.pid}-${Date.now()}`;
      await fsp.writeFile(tmpRestore, data);

      await db.close();
      try {
        if (fs.existsSync(targetFile)) {
          await fsp.copyFile(targetFile, `${targetFile}.pre-restore`).catch(() => {});
        }
        await fsp.unlink(`${targetFile}-wal`).catch(() => {});
        await fsp.unlink(`${targetFile}-shm`).catch(() => {});
        await fsp.rename(tmpRestore, targetFile);
      } finally {
        await fsp.unlink(tmpRestore).catch(() => {});
        await db.init();
      }

      return {
        restoredFrom: resolved,
        target: targetFile,
        type: "sqlite",
        bytes: data.length,
      };
    }

    if (dbType === "postgres") {
      const { env, args } = buildPgEnvAndArgs(db);
      const tmpSql = path.join(os.tmpdir(), `seip-restore-${process.pid}-${Date.now()}.sql`);
      await fsp.writeFile(tmpSql, data);
      try {
        await execFileAsync("psql", [...args, "-f", tmpSql], { env, maxBuffer: 64 * 1024 * 1024 });
      } finally {
        await fsp.unlink(tmpSql).catch(() => {});
      }
      return { restoredFrom: resolved, type: "postgres", bytes: data.length };
    }

    if (dbType === "mysql") {
      const { env, args } = buildMysqlEnvAndArgs(db);
      const tmpSql = path.join(os.tmpdir(), `seip-restore-${process.pid}-${Date.now()}.sql`);
      await fsp.writeFile(tmpSql, data);
      try {
        await execFileAsync("sh", ["-c", `mysql "$@" < "${tmpSql.replace(/"/g, '\\"')}"`, "--", ...args], {
          env,
          maxBuffer: 64 * 1024 * 1024,
        });
      } finally {
        await fsp.unlink(tmpSql).catch(() => {});
      }
      return { restoredFrom: resolved, type: "mysql", bytes: data.length };
    }

    throw new Error(`[BACKUP ERROR] Unsupported database type '${dbType}'.`);
  }
}

export default Backup;
