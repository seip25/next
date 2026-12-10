import path from "node:path";
import colors from "../util/colors.js";
import Backup from "../backup.js";

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export async function runDbBackup(options = {}) {
  const log = options.silent ? () => {} : console.log;

  if (options.list) {
    const items = await Backup.list({ dir: options.dir || null });
    if (items.length === 0) {
      log(colors.yellow("\n[BACKUP] No hay respaldos registrados todavía."));
      return { items };
    }
    log(colors.bold.cyan(`\n[BACKUP] Respaldos disponibles (${items.length}):`));
    for (const item of items) {
      log(colors.gray(`  - ${item.filename} (${formatBytes(item.size)}) · ${item.createdAt}`));
    }
    log("");
    return { items };
  }

  const res = await Backup.create({
    dir: options.dir || null,
    gzip: options.gzip !== false,
    keep: options.keep !== undefined ? Number(options.keep) : 10,
    prefix: options.prefix || "backup",
    db: options.db,
  });

  log(colors.bold.green(`\n[OK] Backup creado: ${res.filename}`));
  log(colors.gray(`  Ruta:   ${res.path}`));
  log(colors.gray(`  Motor:  ${res.type}`));
  log(colors.gray(`  Tamaño: ${formatBytes(res.size)}`));
  if (res.pruned.length > 0) {
    log(colors.yellow(`  Rotación: ${res.pruned.length} respaldo(s) antiguo(s) eliminados.`));
  }
  log("");

  return res;
}

export async function runDbRestore(backupFile, options = {}) {
  const log = options.silent ? () => {} : console.log;
  if (!backupFile) {
    throw new Error("[BACKUP ERROR] Debes indicar la ruta o nombre del archivo a restaurar.");
  }

  const res = await Backup.restore(backupFile, {
    dir: options.dir || null,
    db: options.db,
  });

  log(colors.bold.green("\n[OK] Base de datos restaurada correctamente"));
  log(colors.gray(`  Origen: ${path.basename(res.restoredFrom)} (${formatBytes(res.bytes)})`));
  if (res.target) log(colors.gray(`  Destino: ${res.target}`));
  log("");

  return res;
}

export default { runDbBackup, runDbRestore };
