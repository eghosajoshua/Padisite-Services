/**
 * Database bootstrap.
 *
 * `schema.sql` is the single source of truth. A brand-new database is created from it and stamped with
 * `SCHEMA_VERSION` (SQLite `user_version`). There are deliberately no in-place migrations: when the
 * schema changes, bump the version and run `npm run db:rebuild`, which builds a fresh database and
 * carries the catalogue, settings and staff accounts across.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { db } from "./connection.js";
import { SCHEMA_VERSION, schemaPath } from "./schema.js";

export { SCHEMA_VERSION, schemaPath };

const hasTables = () =>
  Boolean(
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' LIMIT 1",
      )
      .get(),
  );

/**
 * Creates the schema on an empty database.
 * @returns {boolean} true when the database was created, false when it was already up to date.
 * @throws when the database exists but was built from a different schema version.
 */
export function initializeSchema() {
  if (!hasTables()) {
    db.transaction(() => {
      db.exec(fs.readFileSync(schemaPath, "utf8"));
      db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    })();
    return true;
  }

  const { user_version: version } = db.prepare("PRAGMA user_version").get();
  if (version !== SCHEMA_VERSION)
    throw new Error(
      `Database schema is version ${version}, but this build needs version ${SCHEMA_VERSION}. ` +
        "Run `npm run db:rebuild -- --confirm` to create a fresh database. A backup is taken first; the catalogue, " +
        "settings and staff accounts are carried over, but customers, orders, invoices and payments are NOT.",
    );
  return false;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(
    initializeSchema()
      ? "Database created from schema.sql."
      : "Database already up to date.",
  );
}
