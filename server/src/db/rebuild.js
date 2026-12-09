/**
 * Rebuilds the database from scratch (`npm run db:rebuild -- --confirm`).
 *
 * 1. Backs the current database up to data/backups/.
 * 2. Creates a brand-new database from schema.sql.
 * 3. Copies across ONLY long-lived configuration: staff/admin accounts, settings, the catalogue
 *    (categories, templates, images, services), hosting/domain plans, coupons (usage reset), FAQs,
 *    testimonials and pages.
 *
 * Customers, requests, invoices, payments, sessions and logs are intentionally left behind.
 * Uploaded files in storage/ are untouched, so image paths keep working.
 *
 * STOP THE SERVER FIRST: the swap replaces the database file (and its -wal/-shm files), which a running
 * process would still hold open.
 *
 * `rebuildDatabase(databasePath)` takes the path explicitly (and does not load the app config) so it can
 * be exercised against copies in tests; the CLI resolves the configured path.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_VERSION, schemaPath } from "./schema.js";

/** Copy order matters: parents before children. `where`/`set` tweak what is carried over. */
const CARRIED_TABLES = [
  { table: "users", where: "role IN ('admin','staff')" },
  {
    table: "settings",
    // Drop runtime bookkeeping and settings of the removed NOWPayments integration.
    where: "key NOT LIKE 'daily_db_backup%' AND key NOT LIKE 'nowpayments_%'",
  },
  { table: "categories" },
  { table: "hosting_plans" },
  { table: "domain_plans" },
  { table: "templates" },
  { table: "template_images" },
  { table: "services" },
  { table: "coupons", set: { used_count: "0" } },
  { table: "faqs" },
  { table: "testimonials" },
  { table: "pages" },
];

const columnsOf = (conn, schema, table) =>
  conn
    .prepare(`PRAGMA ${schema}.table_info("${table}")`)
    .all()
    .map((column) => column.name);

export function rebuildDatabase(databasePath) {
  if (!databasePath) throw new Error("rebuildDatabase needs a database path.");
  if (databasePath === ":memory:")
    throw new Error("Cannot rebuild an in-memory database.");
  if (!fs.existsSync(databasePath))
    throw new Error(`No database found at ${databasePath}.`);

  const backupDir = path.join(path.dirname(databasePath), "backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = path.join(backupDir, `pre-rebuild-${stamp}.db`);
  const freshPath = `${databasePath}.new`;
  fs.rmSync(freshPath, { force: true });

  // VACUUM INTO writes a consistent snapshot (including WAL contents).
  const old = new DatabaseSync(databasePath);
  old.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`);
  old.close();

  const fresh = new DatabaseSync(freshPath);
  const report = {};
  try {
    fresh.exec("PRAGMA foreign_keys = OFF");
    fresh.exec(fs.readFileSync(schemaPath, "utf8"));
    fresh.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    fresh.exec(`ATTACH DATABASE '${backupPath.replace(/'/g, "''")}' AS old`);

    fresh.exec("BEGIN");
    for (const { table, where, set = {} } of CARRIED_TABLES) {
      const hasTable = fresh
        .prepare(
          "SELECT 1 FROM old.sqlite_master WHERE type='table' AND name=?",
        )
        .get(table);
      if (!hasTable) continue;
      // Only columns present in both schemas are copied; new columns keep their defaults.
      const oldColumns = new Set(columnsOf(fresh, "old", table));
      const columns = columnsOf(fresh, "main", table).filter((column) =>
        oldColumns.has(column),
      );
      const select = columns.map((c) => set[c] ?? `"${c}"`).join(", ");
      const target = columns.map((c) => `"${c}"`).join(", ");
      report[table] = fresh
        .prepare(
          `INSERT INTO main."${table}" (${target}) SELECT ${select} FROM old."${table}"${where ? ` WHERE ${where}` : ""}`,
        )
        .run().changes;
    }
    fresh.exec("COMMIT");

    const broken = fresh.prepare("PRAGMA foreign_key_check").all();
    if (broken.length)
      throw new Error(`Foreign key check failed: ${JSON.stringify(broken[0])}`);
    const { integrity_check: integrity } = fresh
      .prepare("PRAGMA integrity_check")
      .get();
    if (integrity !== "ok")
      throw new Error(`Integrity check failed: ${integrity}`);
    fresh.exec("DETACH DATABASE old");
    fresh.close();
  } catch (error) {
    fresh.close();
    fs.rmSync(freshPath, { force: true });
    throw error;
  }

  // Swap the new file into place (WAL side files belong to the old database).
  for (const suffix of ["", "-wal", "-shm"])
    fs.rmSync(`${databasePath}${suffix}`, { force: true });
  fs.renameSync(freshPath, databasePath);
  return { backupPath, carried: report };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // if (!process.argv.includes("--confirm")) {
  //   console.error(
  //     "This replaces the database with a fresh one (a backup is taken first). Stop the server before running it.\n" +
  //       "Customers, orders, invoices and payments are NOT carried over.\nRe-run with --confirm to proceed.",
  //   );
  //   process.exit(1);
  // }
  const { databasePath } = await import("../config/env.js");
  const { backupPath, carried } = rebuildDatabase(databasePath);
  console.log(`Backup written to ${backupPath}`);
  console.table(carried);
  console.log(
    "Fresh database ready. Run `npm run seed` to add the admin if needed.",
  );
}
