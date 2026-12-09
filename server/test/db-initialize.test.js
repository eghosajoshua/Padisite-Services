/**
 * Stage B1 – database bootstrap: initialisation, version guard, connection pragmas, transaction helpers.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-db-initialize-test-"));
process.env.SESSION_SECRET = "db-initialize-test-session-secret-123456";
process.env.SETTINGS_ENCRYPTION_KEY = "db-initialize-test-encryption-key-123456";
process.env.PADISITE_DATABASE_PATH = path.join(testDir, "test.sqlite");

const [{ db, tx }, { initializeSchema, SCHEMA_VERSION }] = await Promise.all([
  import("../src/db/connection.js"),
  import("../src/db/initialize.js"),
]);

after(() => {
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

const countCoupons = () => db.prepare("SELECT COUNT(*) AS n FROM coupons").get().n;
const addCoupon = (code) =>
  db.prepare("INSERT INTO coupons (code, type, value) VALUES (?, 'percent', 10)").run(code);

test("connection enables foreign keys, WAL and a busy timeout", () => {
  assert.equal(db.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
  assert.equal(db.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  assert.equal(db.prepare("PRAGMA busy_timeout").get().timeout, 5000);
});

test("initializeSchema builds an empty database once and stamps the version", () => {
  assert.equal(initializeSchema(), true, "first call creates the schema");
  assert.equal(db.prepare("PRAGMA user_version").get().user_version, SCHEMA_VERSION);
  assert.equal(initializeSchema(), false, "second call is a no-op");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("initializeSchema refuses a database from another schema version and says how to recover", () => {
  db.exec("PRAGMA user_version = 1");
  try {
    assert.throws(
      () => initializeSchema(),
      (error) =>
        /version 1/.test(error.message) &&
        /db:rebuild/.test(error.message) &&
        /NOT/.test(error.message),
    );
  } finally {
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }
});

test("a transaction that throws rolls everything back", () => {
  const before = countCoupons();
  assert.throws(
    () =>
      db.transaction(() => {
        addCoupon("ROLLBACK-A");
        addCoupon("ROLLBACK-B");
        throw new Error("boom");
      })(),
    /boom/,
  );
  assert.equal(countCoupons(), before);
  assert.equal(db.isTransaction, false, "no transaction left open");
});

test("a failing SQL statement rolls back the earlier writes in the same transaction", () => {
  const before = countCoupons();
  assert.throws(() =>
    tx(() => {
      addCoupon("DUP");
      addCoupon("DUP"); // UNIQUE violation
    }),
  );
  assert.equal(countCoupons(), before);
});

test("nested transactions join the outer one, so an inner failure undoes the outer writes", () => {
  const before = countCoupons();
  assert.throws(() =>
    tx(() => {
      addCoupon("OUTER");
      tx(() => {
        addCoupon("INNER");
        throw new Error("inner failed");
      });
    }),
  /inner failed/);
  assert.equal(countCoupons(), before);
});

test("a successful transaction commits and returns its result", () => {
  const before = countCoupons();
  const result = tx(() => {
    addCoupon("COMMITTED");
    return "done";
  });
  assert.equal(result, "done");
  assert.equal(countCoupons(), before + 1);
  assert.equal(db.isTransaction, false);
});

test("tx takes the write lock up front, before any statement runs", () => {
  const other = new DatabaseSync(process.env.PADISITE_DATABASE_PATH);
  other.exec("PRAGMA busy_timeout = 0");
  try {
    tx(() => {
      // No write has happened yet, but a second writer must already be locked out.
      assert.throws(() => other.exec("BEGIN IMMEDIATE"), /locked|busy/i);
    });
    other.exec("BEGIN IMMEDIATE"); // lock released after commit
    other.exec("ROLLBACK");
  } finally {
    other.close();
  }
});
