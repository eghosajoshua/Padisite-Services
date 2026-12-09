/**
 * SQLite connection (node:sqlite) with WAL + foreign keys, and transaction helpers (`tx` takes the
 * write lock up front).
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { databasePath } from "../config/env.js";

if (databasePath !== ":memory:")
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });

export const db = new DatabaseSync(databasePath);
db.exec(
  "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
);

function runTransaction(fn, mode, args) {
  // Nested calls join the surrounding transaction; an error rolls back the outermost one.
  if (db.isTransaction) return fn(...args);
  db.exec(`BEGIN ${mode}`);
  try {
    const result = fn(...args);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

db.transaction = (fn) => {
  const run = (...args) => runTransaction(fn, "DEFERRED", args);
  run.immediate = (...args) => runTransaction(fn, "IMMEDIATE", args);
  return run;
};

/** Run fn inside an IMMEDIATE transaction (takes the write lock up front). */
export function tx(fn) {
  return db.transaction(fn).immediate();
}
