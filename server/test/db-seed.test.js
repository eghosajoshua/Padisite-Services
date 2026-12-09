/**
 * Stage B2 – seeding: idempotency, never overwriting edited data, admin creation rules, atomicity, CLI.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-db-seed-test-"));
const baseEnv = {
  NODE_ENV: "test",
  SESSION_SECRET: "db-seed-test-session-secret-1234567890",
  SETTINGS_ENCRYPTION_KEY: "db-seed-test-encryption-key-1234567890",
  BCRYPT_COST: "4",
};
Object.assign(process.env, baseEnv, {
  PADISITE_DATABASE_PATH: path.join(testDir, "test.sqlite"),
});

const [{ db }, { seedDatabase, DEFAULT_SETTINGS, DEFAULT_PAGES }, { default: bcrypt }] =
  await Promise.all([
    import("../src/db/connection.js"),
    import("../src/db/seed.js"),
    import("bcryptjs"),
  ]);

after(() => {
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

const dump = () => ({
  settings: db.prepare("SELECT * FROM settings ORDER BY key").all(),
  pages: db.prepare("SELECT * FROM pages ORDER BY slug").all(),
  users: db.prepare("SELECT * FROM users ORDER BY id").all(),
});
const setting = (key) => db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
const ADMIN = { email: "  Owner@Example.COM ", password: "first-password-123", name: "Owner" };

test("first run on an empty database creates the schema, every default and the three policy pages", () => {
  const report = seedDatabase();
  assert.equal(report.createdSchema, true);
  assert.deepEqual(report.settingsAdded.sort(), Object.keys(DEFAULT_SETTINGS).sort());
  assert.deepEqual(report.pagesAdded.sort(), ["privacy", "refund-policy", "terms"]);
  assert.equal(report.admin, "skipped", "no admin without SEED_ADMIN_EMAIL/PASSWORD");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users").get().n, 0);

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    const row = db.prepare("SELECT value, is_secret FROM settings WHERE key = ?").get(key);
    assert.deepEqual({ ...row }, { value, is_secret: 0 }, key);
  }
  for (const [slug, title] of DEFAULT_PAGES) {
    const page = db.prepare("SELECT title, length(body) AS len FROM pages WHERE slug = ?").get(slug);
    assert.equal(page.title, title);
    assert.ok(page.len > 1000, `${slug} has its full policy text`);
  }
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("running the seed again changes nothing at all (row-for-row, timestamps included)", () => {
  const before = dump();
  const report = seedDatabase();
  assert.equal(report.createdSchema, false);
  assert.deepEqual(report.settingsAdded, []);
  assert.deepEqual(report.pagesAdded, []);
  assert.deepEqual(dump(), before);
});

test("edited, emptied and NULL values are never overwritten; only missing rows are re-added", () => {
  db.prepare("UPDATE settings SET value = '50' WHERE key = 'deposit_percent'").run();
  db.prepare("UPDATE settings SET value = '' WHERE key = 'site_name'").run();
  db.prepare("UPDATE settings SET value = NULL WHERE key = 'smtp_port'").run();
  db.prepare("UPDATE pages SET body = 'Edited by the admin' WHERE slug = 'terms'").run();
  db.prepare("DELETE FROM pages WHERE slug = 'privacy'").run();
  db.prepare("DELETE FROM settings WHERE key = 'crypto_enabled'").run();

  const report = seedDatabase();
  assert.deepEqual(report.settingsAdded, ["crypto_enabled"]);
  assert.deepEqual(report.pagesAdded, ["privacy"]);
  assert.equal(setting("deposit_percent").value, "50");
  assert.equal(setting("site_name").value, "");
  assert.equal(setting("smtp_port").value, null);
  assert.equal(
    db.prepare("SELECT body FROM pages WHERE slug = 'terms'").get().body,
    "Edited by the admin",
  );
});

test("secret settings are never touched (and never decrypted) by the seed", () => {
  db.prepare(
    "INSERT INTO settings (key, value, is_secret) VALUES ('smtp_pass', 'ciphertext-from-another-key', 1)",
  ).run();
  db.prepare("DELETE FROM settings WHERE key = 'email_from'").run();
  assert.deepEqual(seedDatabase().settingsAdded, ["email_from"]);
  assert.equal(setting("smtp_pass").value, "ciphertext-from-another-key");
});

test("the admin is created once: lower-cased email, verified, role admin, password that verifies", () => {
  const first = seedDatabase({ admin: ADMIN });
  assert.equal(first.admin, "created");
  assert.equal(first.adminEmail, "owner@example.com");
  const user = db.prepare("SELECT * FROM users WHERE email = 'owner@example.com'").get();
  assert.equal(user.role, "admin");
  assert.equal(user.status, "active");
  assert.equal(user.name, "Owner");
  assert.ok(user.email_verified_at);
  assert.ok(bcrypt.compareSync(ADMIN.password, user.password_hash));

  // A later run with a DIFFERENT password must not reset the existing admin's password.
  const second = seedDatabase({ admin: { ...ADMIN, email: "OWNER@example.com", password: "other-pass-999" } });
  assert.equal(second.admin, "exists");
  const again = db.prepare("SELECT * FROM users WHERE email = 'owner@example.com'").get();
  assert.deepEqual(again, user);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users").get().n, 1);
});

test("an email that belongs to a customer is reported as a conflict and never promoted", () => {
  db.prepare("INSERT INTO users (email, role) VALUES ('shopper@example.com', 'customer')").run();
  const report = seedDatabase({ admin: { email: "shopper@example.com", password: "whatever-123" } });
  assert.equal(report.admin, "conflict");
  const row = db.prepare("SELECT role, password_hash FROM users WHERE email = 'shopper@example.com'").get();
  assert.deepEqual({ ...row }, { role: "customer", password_hash: null });
});

test("an admin email without a password (or vice versa) is skipped, not half-created", () => {
  assert.equal(seedDatabase({ admin: { email: "nopass@example.com" } }).admin, "skipped");
  assert.equal(seedDatabase({ admin: { password: "only-a-password" } }).admin, "skipped");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'nopass@example.com'").get().n, 0);
});

test("the seed is atomic: if creating the admin fails, no setting or page is added either", () => {
  db.prepare("DELETE FROM settings WHERE key = 'base_currency'").run();
  db.prepare("DELETE FROM pages WHERE slug = 'refund-policy'").run();
  db.exec(
    "CREATE TEMP TRIGGER fail_user_insert BEFORE INSERT ON users BEGIN SELECT RAISE(ABORT, 'simulated failure'); END",
  );
  try {
    assert.throws(
      () => seedDatabase({ admin: { email: "new-admin@example.com", password: "new-admin-123" } }),
      /simulated failure/,
    );
    assert.equal(setting("base_currency"), undefined, "setting insert rolled back");
    assert.equal(db.prepare("SELECT 1 FROM pages WHERE slug = 'refund-policy'").get(), undefined);
    assert.equal(db.isTransaction, false);
  } finally {
    db.exec("DROP TRIGGER temp.fail_user_insert");
  }
  assert.deepEqual(seedDatabase().settingsAdded, ["base_currency"]);
});

test("`npm run seed` CLI: creates the admin on the first run, changes nothing on the second", () => {
  const cliDb = path.join(testDir, "cli.sqlite");
  const script = fileURLToPath(new URL("../src/db/seed.js", import.meta.url));
  const run = () =>
    execFileSync(process.execPath, ["--no-warnings", script], {
      env: {
        PATH: process.env.PATH,
        ...baseEnv,
        PADISITE_DATABASE_PATH: cliDb,
        SEED_ADMIN_EMAIL: "cli@example.com",
        SEED_ADMIN_PASSWORD: "cli-password-123",
      },
      encoding: "utf8",
    });
  const first = run();
  assert.match(first, /Created a new database/);
  assert.match(first, /Admin: created cli@example\.com/);
  const snapshot = () => {
    const conn = new DatabaseSync(cliDb, { readOnly: true });
    try {
      return {
        settings: conn.prepare("SELECT * FROM settings ORDER BY key").all(),
        pages: conn.prepare("SELECT * FROM pages ORDER BY slug").all(),
        users: conn.prepare("SELECT * FROM users ORDER BY id").all(),
      };
    } finally {
      conn.close();
    }
  };
  const before = snapshot();
  assert.equal(before.users.length, 1);
  const second = run();
  assert.match(second, /Settings added: none/);
  assert.match(second, /Pages added: none/);
  assert.match(second, /already exists; left unchanged/);
  assert.deepEqual(snapshot(), before);
});
