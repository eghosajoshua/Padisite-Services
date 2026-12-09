/**
 * Consistent online backup of the SQLite database (`npm run backup [-- /dir]`, and the daily job).
 *
 * Uses SQLite's backup API, so it is safe while the server is running. Every copy is opened and checked
 * (integrity, foreign keys, schema version) before older copies are pruned; a copy that fails the check is
 * deleted and the call throws, so a bad backup never replaces a good one. Keeps the 14 newest
 * `padisite-*.db` files (and their `.gz` siblings made by the daily email job).
 *
 * Website images live in storage/public and are NOT inside the database: back that folder up as well.
 * To restore, see `restore.js` / `npm run db:restore`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { backup as sqliteBackup } from "node:sqlite";
import { db } from "./connection.js";
import { databasePath, storageDir } from "../config/env.js";
import { inspectDatabaseFile, makeStandalone } from "./inspect.js";

export const BACKUP_KEEP = 14;
const BACKUP_FILE = /^padisite-.*\.db$/;

export async function backup(
  dir = path.resolve(path.dirname(databasePath), "backups"),
  { keep = BACKUP_KEEP } = {},
) {
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const target = path.join(dir, `padisite-${stamp}.db`);
  await sqliteBackup(db, target);
  makeStandalone(target);

  const { user_version: liveVersion } = db.prepare("PRAGMA user_version").get();
  const report = inspectDatabaseFile(target);
  if (report.userVersion !== liveVersion)
    report.problems.push(
      `schema version ${report.userVersion}, expected ${liveVersion}`,
    );
  if (report.problems.length) {
    fs.rmSync(target, { force: true });
    throw new Error(
      `Backup failed verification and was discarded: ${report.problems.join("; ")}`,
    );
  }

  // Prune only after the new copy is known to be good. ISO stamps sort chronologically.
  fs.readdirSync(dir)
    .filter((f) => BACKUP_FILE.test(f))
    .sort()
    .reverse()
    .slice(keep)
    .forEach((f) => {
      fs.rmSync(path.join(dir, f), { force: true });
      fs.rmSync(path.join(dir, `${f}.gz`), { force: true });
    });
  return target;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  backup(process.argv[2])
    .then((t) =>
      console.log(
        `Database backed up and verified: ${t}\nAlso copy: ${path.join(storageDir, "public")} (website images)`,
      ),
    )
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
