/**
 * Stage B2 – backup and restore: verified backups, pruning, and a restore that refuses bad input and never
 * damages the live database.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const testDir = fs.mkdtempSync(path.join(tmpdir(), "padisite-db-backup-test-"));
process.env.NODE_ENV = "test";
process.env.SESSION_SECRET = "db-backup-test-session-secret-1234567890";
process.env.SETTINGS_ENCRYPTION_KEY = "db-backup-test-encryption-key-1234567890";
process.env.PADISITE_DATABASE_PATH = path.join(testDir, "live.sqlite");

const [{ db }, { initializeSchema, SCHEMA_VERSION }, { backup }, { restoreDatabase }, { inspectDatabaseFile }] =
  await Promise.all([
    import("../src/db/connection.js"),
    import("../src/db/initialize.js"),
    import("../src/db/backup.js"),
    import("../src/db/restore.js"),
    import("../src/db/inspect.js"),
  ]);
initializeSchema();

after(() => {
  db.close();
  fs.rmSync(testDir, { recursive: true, force: true });
});

let n = 0;
const fresh = (name) => path.join(testDir, `${name}-${++n}`);
const addCoupon = (code) =>
  db.prepare("INSERT INTO coupons (code, type, value) VALUES (?, 'percent', 10)").run(code);
const couponsIn = (file) => {
  const conn = new DatabaseSync(file, { readOnly: true });
  try {
    return conn.prepare("SELECT code FROM coupons ORDER BY code").all().map((r) => r.code);
  } finally {
    conn.close();
  }
};
const sha = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const leftovers = (file) =>
  ["-wal", "-shm", "-journal"].map((s) => `${file}.restore${s}`).concat(`${file}.restore`).filter(fs.existsSync);

test("backup writes a verified copy that includes data still sitting in the WAL", async () => {
  addCoupon("IN-WAL");
  const dir = fresh("backups");
  const file = await backup(dir);
  assert.equal(path.dirname(file), dir);
  assert.match(path.basename(file), /^padisite-.*\.db$/);
  const report = inspectDatabaseFile(file);
  assert.equal(report.ok, true, report.problems.join("; "));
  assert.equal(report.userVersion, SCHEMA_VERSION);
  assert.ok(report.tables.includes("development_requests"));
  assert.deepEqual(couponsIn(file), ["IN-WAL"]);
  assert.deepEqual(fs.readdirSync(dir), [path.basename(file)], "one self-contained file, no -wal/-shm");
});

test("backup keeps the newest N copies, removes the pruned copies' .gz files and nothing else", async () => {
  const dir = fresh("rotation");
  fs.mkdirSync(dir);
  for (let day = 1; day <= 5; day++) {
    const name = `padisite-2000-01-0${day}T00-00-00-000Z.db`;
    fs.writeFileSync(path.join(dir, name), "old");
    fs.writeFileSync(path.join(dir, `${name}.gz`), "old");
  }
  for (const other of ["pre-rebuild-2000-01-01.db", "pre-restore-2000-01-01.db", "notes.txt"])
    fs.writeFileSync(path.join(dir, other), "keep");

  const newest = await backup(dir, { keep: 3 });
  assert.deepEqual(fs.readdirSync(dir).sort(), [
    "notes.txt",
    "padisite-2000-01-04T00-00-00-000Z.db",
    "padisite-2000-01-04T00-00-00-000Z.db.gz",
    "padisite-2000-01-05T00-00-00-000Z.db",
    "padisite-2000-01-05T00-00-00-000Z.db.gz",
    path.basename(newest),
    "pre-rebuild-2000-01-01.db",
    "pre-restore-2000-01-01.db",
  ].sort());
});

test("a backup that fails verification is discarded and does not prune older copies", async () => {
  const dir = fresh("bad-backup");
  fs.mkdirSync(dir);
  const old = path.join(dir, "padisite-2000-01-01T00-00-00-000Z.db");
  fs.writeFileSync(old, "old");
  // Plant a foreign-key violation in the live database (only possible with enforcement switched off).
  db.exec("PRAGMA foreign_keys = OFF");
  db.prepare("INSERT INTO template_images (template_id, path) VALUES (999999, '/x.png')").run();
  db.exec("PRAGMA foreign_keys = ON");
  try {
    await assert.rejects(backup(dir, { keep: 0 }), /failed verification.*foreign key/);
    assert.deepEqual(fs.readdirSync(dir), [path.basename(old)]);
  } finally {
    db.prepare("DELETE FROM template_images WHERE template_id = 999999").run();
  }
});

test("restore replaces a database with the backup and keeps a safety copy of what it replaced", async () => {
  const snapshot = await backup(fresh("restore-src"));
  const target = fresh("target.sqlite");
  fs.copyFileSync(snapshot, target);
  const conn = new DatabaseSync(target);
  conn.prepare("INSERT INTO coupons (code, type, value) VALUES ('AFTER-BACKUP', 'percent', 5)").run();
  conn.close();

  const { safetyBackupPath, schemaVersion } = await restoreDatabase(target, snapshot);
  assert.equal(schemaVersion, SCHEMA_VERSION);
  assert.deepEqual(couponsIn(target), ["IN-WAL"], "change made after the backup is gone");
  assert.deepEqual(couponsIn(safetyBackupPath), ["AFTER-BACKUP", "IN-WAL"], "but kept in the safety copy");
  assert.match(path.basename(safetyBackupPath), /^pre-restore-/);
  assert.equal(inspectDatabaseFile(target).ok, true);
  assert.deepEqual(leftovers(target), []);
  assert.ok(fs.existsSync(snapshot), "the source backup is never consumed");
});

test("restore accepts the gzipped copy from the daily backup email and a target that does not exist yet", async () => {
  const snapshot = await backup(fresh("gz-src"));
  const gz = `${snapshot}.gz`;
  fs.writeFileSync(gz, zlib.gzipSync(fs.readFileSync(snapshot)));
  const target = fresh("new-target.sqlite");
  const { safetyBackupPath } = await restoreDatabase(target, gz);
  assert.equal(safetyBackupPath, null, "nothing to save when there was no database");
  assert.deepEqual(leftovers(target), []);
  assert.deepEqual(couponsIn(target), ["IN-WAL"]);
});

test("restore folds in a -wal file that sits next to the source", async () => {
  const source = fresh("wal-source.sqlite");
  fs.copyFileSync(await backup(fresh("wal-src")), source);
  const writer = new DatabaseSync(source);
  writer.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0");
  writer.prepare("INSERT INTO coupons (code, type, value) VALUES ('ONLY-IN-WAL', 'percent', 5)").run();
  try {
    assert.ok(fs.statSync(`${source}-wal`).size > 0, "row is still in the -wal file");
    const target = fresh("wal-target.sqlite");
    await restoreDatabase(target, source);
    assert.deepEqual(couponsIn(target), ["IN-WAL", "ONLY-IN-WAL"]);
  } finally {
    writer.close();
  }
});

test("restore refuses bad input and leaves the live database byte-for-byte untouched", async () => {
  const good = await backup(fresh("refuse-src"));
  const target = fresh("guarded.sqlite");
  fs.copyFileSync(good, target);
  const before = sha(target);

  const otherVersion = fresh("v2.sqlite");
  fs.copyFileSync(good, otherVersion);
  const v2 = new DatabaseSync(otherVersion);
  v2.exec("PRAGMA user_version = 2");
  v2.close();

  const notOurs = fresh("foreign.sqlite");
  const foreign = new DatabaseSync(notOurs);
  foreign.exec(`CREATE TABLE t (x); PRAGMA user_version = ${SCHEMA_VERSION}`);
  foreign.close();

  const truncated = fresh("truncated.sqlite");
  fs.writeFileSync(truncated, fs.readFileSync(good).subarray(0, 8192));

  const junk = fresh("junk.db");
  fs.writeFileSync(junk, "this is not a database at all ".repeat(200));

  const badGz = fresh("broken.db.gz");
  fs.writeFileSync(badGz, "not gzip");

  const cases = [
    [otherVersion, /schema version 2, this build needs/],
    [notOurs, /not a Padisite database/],
    [truncated, /./],
    [junk, /./],
    [badGz, /./],
    [fresh("missing.db"), /No backup file/],
    [target, /live database itself/],
  ];
  for (const [source, error] of cases) {
    await assert.rejects(restoreDatabase(target, source), error, source);
    assert.equal(sha(target), before, `target unchanged after ${path.basename(source)}`);
    assert.deepEqual(leftovers(target), [], `no candidate left after ${path.basename(source)}`);
  }
  assert.equal(
    fs.readdirSync(path.join(path.dirname(target), "backups")).filter((f) => f.startsWith("pre-restore-")).length,
    1,
    "only the successful restore earlier wrote a safety copy",
  );
});

test("`npm run db:restore` refuses to run without --confirm", () => {
  const script = fileURLToPath(new URL("../src/db/restore.js", import.meta.url));
  assert.throws(
    () =>
      execFileSync(process.execPath, ["--no-warnings", script, "some-backup.db"], {
        env: { ...process.env },
        stdio: "pipe",
      }),
    (error) => error.status === 1 && /--confirm/.test(String(error.stderr)),
  );
});
