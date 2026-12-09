/**
 * Restores the database from a backup (`npm run db:restore -- <backup-file> --confirm`).
 *
 * Accepts a `.db` file (from `npm run backup`, the daily job, `db:rebuild`'s pre-rebuild copy, or the
 * `padisite.db` inside the admin "Download backup" zip — unzip it first) or a `.db.gz` from the daily
 * backup email.
 *
 * 1. Builds a candidate copy beside the live database (gunzip, or VACUUM INTO, which also folds in any
 *    -wal file next to the source). The source file itself is never modified.
 * 2. Refuses the candidate unless integrity_check is ok, there are no foreign key violations and its
 *    schema version equals this build's SCHEMA_VERSION.
 * 3. Takes a safety copy of the current database to data/backups/pre-restore-*.db.
 * 4. Swaps the candidate in (removing the old -wal/-shm files).
 * A failure before step 4 deletes the candidate and leaves the live database untouched.
 *
 * STOP THE SERVER FIRST: it holds the database file open. Uploaded images (storage/public) are separate
 * files and are not restored by this script.
 *
 * `restoreDatabase(databasePath, source)` takes the target path explicitly (no app config) so it can be
 * tested against copies; the CLI resolves the configured path.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_VERSION } from "./schema.js";
import { inspectDatabaseFile, makeStandalone } from "./inspect.js";

const REQUIRED_TABLES = ["users", "settings", "development_requests", "invoices"];
const sqlString = (value) => `'${value.replace(/'/g, "''")}'`;

export async function restoreDatabase(databasePath, source) {
  if (!databasePath || databasePath === ":memory:")
    throw new Error("restoreDatabase needs a database file path.");
  if (!source || !fs.existsSync(source))
    throw new Error(`No backup file found at ${source}.`);
  if (path.resolve(source) === path.resolve(databasePath))
    throw new Error("The backup file is the live database itself.");

  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const candidate = `${databasePath}.restore`;
  const discard = () => {
    for (const suffix of ["", "-wal", "-shm", "-journal"])
      fs.rmSync(`${candidate}${suffix}`, { force: true });
  };
  discard();

  try {
    if (source.endsWith(".gz")) {
      await pipeline(
        fs.createReadStream(source),
        zlib.createGunzip(),
        fs.createWriteStream(candidate),
      );
    } else {
      const src = new DatabaseSync(source, { readOnly: true });
      try {
        src.exec(`VACUUM INTO ${sqlString(candidate)}`);
      } finally {
        src.close();
      }
    }

    makeStandalone(candidate);
    const report = inspectDatabaseFile(candidate);
    const missing = REQUIRED_TABLES.filter((t) => !report.tables.includes(t));
    if (missing.length)
      report.problems.push(`not a Padisite database (missing ${missing.join(", ")})`);
    if (report.userVersion !== SCHEMA_VERSION)
      report.problems.push(
        `schema version ${report.userVersion}, this build needs ${SCHEMA_VERSION}. Restore it with the ` +
          "build that made it, or copy it into place (server stopped) and run `npm run db:rebuild -- --confirm` " +
          "to carry its catalogue and settings into this version",
      );
    if (report.problems.length)
      throw new Error(`Backup refused: ${report.problems.join("; ")}`);
  } catch (error) {
    discard();
    throw error;
  }

  let safetyBackupPath = null;
  if (fs.existsSync(databasePath)) {
    const backupDir = path.join(path.dirname(databasePath), "backups");
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    safetyBackupPath = path.join(backupDir, `pre-restore-${stamp}.db`);
    const live = new DatabaseSync(databasePath);
    try {
      live.exec(`VACUUM INTO ${sqlString(safetyBackupPath)}`);
    } catch (error) {
      discard();
      throw new Error(`Could not back up the current database, nothing changed: ${error.message}`);
    } finally {
      live.close();
    }
  }

  for (const suffix of ["", "-wal", "-shm"])
    fs.rmSync(`${databasePath}${suffix}`, { force: true });
  fs.renameSync(candidate, databasePath);
  return { safetyBackupPath, schemaVersion: SCHEMA_VERSION };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const source = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
  if (!source || !process.argv.includes("--confirm")) {
    console.error(
      "Usage: npm run db:restore -- <backup.db | backup.db.gz> --confirm\n" +
        "Replaces the live database with the backup (the current one is saved to data/backups first).\n" +
        "Stop the server before running it.",
    );
    process.exit(1);
  }
  const { databasePath } = await import("../config/env.js");
  try {
    const { safetyBackupPath } = await restoreDatabase(databasePath, path.resolve(source));
    if (safetyBackupPath) console.log(`Previous database saved to ${safetyBackupPath}`);
    console.log(`Restored ${source} -> ${databasePath}. Start the server again.`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
