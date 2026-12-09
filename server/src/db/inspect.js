/**
 * Read-only health check of a SQLite database FILE (backups, restore candidates). Free of config and
 * connection imports so it can run against any file without loading the application environment.
 */
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

/**
 * Switches a database file to rollback-journal mode so it is one self-contained file. Backups taken from a
 * WAL database inherit WAL mode; opening such a copy (even read-only) would leave -wal/-shm files next to
 * it. The live connection switches back to WAL when it opens the file (connection.js).
 */
export function makeStandalone(file) {
  const conn = new DatabaseSync(file);
  try {
    conn.exec("PRAGMA journal_mode = DELETE");
  } finally {
    conn.close();
  }
}

/**
 * @param {string} file
 * @returns {{ ok: boolean, integrity: string, foreignKeyViolations: number, userVersion: number,
 *   tables: string[], problems: string[] }}
 */
export function inspectDatabaseFile(file) {
  if (!fs.existsSync(file)) throw new Error(`No database file at ${file}.`);
  const conn = new DatabaseSync(file, { readOnly: true });
  try {
    const integrity = conn
      .prepare("PRAGMA integrity_check")
      .all()
      .map((row) => row.integrity_check)
      .join("; ");
    const foreignKeyViolations = conn.prepare("PRAGMA foreign_key_check").all().length;
    const { user_version: userVersion } = conn.prepare("PRAGMA user_version").get();
    const tables = conn
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all()
      .map((row) => row.name);
    const problems = [];
    if (integrity !== "ok") problems.push(`integrity_check: ${integrity}`);
    if (foreignKeyViolations)
      problems.push(`${foreignKeyViolations} foreign key violation(s)`);
    return { ok: problems.length === 0, integrity, foreignKeyViolations, userVersion, tables, problems };
  } finally {
    conn.close();
  }
}
