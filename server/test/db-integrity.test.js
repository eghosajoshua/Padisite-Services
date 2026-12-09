/**
 * Stage B1 – database integrity.
 *
 * Deliberately depends only on node:sqlite + schema.sql + rebuild.js (no app config), so it checks the
 * schema itself: structure, constraints, triggers, cascade rules, and the rebuild/restore path.
 */
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_VERSION, schemaPath } from "../src/db/schema.js";
import { rebuildDatabase } from "../src/db/rebuild.js";

const schemaSql = fs.readFileSync(schemaPath, "utf8");
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "padisite-db-integrity-"));
after(() => fs.rmSync(workDir, { recursive: true, force: true }));

function freshDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(schemaSql);
  return db;
}
const one = (db, sql, ...args) => db.prepare(sql).get(...args);
const all = (db, sql, ...args) => db.prepare(sql).all(...args);
const run = (db, sql, ...args) => db.prepare(sql).run(...args);
const count = (db, table) => one(db, `SELECT COUNT(*) AS n FROM ${table}`).n;

let seq = 0;
const insertRequest = (db, extra = {}) =>
  Number(
    run(
      db,
      `INSERT INTO development_requests
         (reference, source, name, email, project_name, currency, subtotal, total, user_id)
       VALUES (?, 'website', 'Customer', 'customer@example.com', 'Site', 'USD', 1000, 1000, ?)`,
      `DR-${++seq}`,
      extra.userId ?? null,
    ).lastInsertRowid,
  );
const insertPayment = (db, requestId, stage, status) =>
  Number(
    run(
      db,
      `INSERT INTO payments (request_id, payment_stage, provider, tx_ref, status, amount_expected, currency)
       VALUES (?, ?, 'flutterwave', ?, ?, 500, 'USD')`,
      requestId,
      stage,
      `tx-${++seq}`,
      status,
    ).lastInsertRowid,
  );
const insertUser = (db, email, role = "customer") =>
  Number(
    run(db, "INSERT INTO users (email, role) VALUES (?, ?)", email, role)
      .lastInsertRowid,
  );

const EXPECTED_TABLES = [
  "audit_logs", "auth_tokens", "categories", "checkout_items", "checkout_payments",
  "checkout_tokens", "checkouts", "coupon_redemptions", "coupons",
  "development_request_tokens", "development_requests", "domain_plans",
  "domain_subscriptions", "email_changes", "email_logs", "faqs", "hosting_plans",
  "hosting_subscriptions", "invoice_payments", "invoice_refunds", "invoice_tokens", "invoices", "pages",
  "payments", "request_refunds", "request_updates", "reviews", "services", "sessions",
  "settings", "template_images", "templates", "testimonials", "users", "visitor_alerts",
  "webhook_events",
];

/**
 * Foreign-key columns that are intentionally NOT indexed. All are `ON DELETE SET NULL` links that are
 * only scanned when the parent (a staff user, plan, coupon, template or token payment) is deleted – rare
 * admin actions on small tables – and none is used to filter or join in the application.
 * Adding a new FK column without an index fails the test below until it is indexed or listed here.
 */
const UNINDEXED_FK_ALLOWLIST = {
  "checkouts.coupon_id": "coupon deletes are rare; table is small",
  "checkouts.user_id": "not queried by user",
  "development_request_tokens.payment_id": "only SET NULL on payment delete",
  "development_requests.assigned_to": "only SET NULL on staff delete",
  "domain_subscriptions.domain_plan_id": "plan deletes are rare",
  "email_logs.resend_of": "self link, only SET NULL",
  "hosting_subscriptions.hosting_plan_id": "plan deletes are rare",
  "invoice_tokens.payment_id": "only SET NULL on payment delete",
  "invoices.created_by": "only SET NULL on staff delete",
  "invoices.domain_plan_id": "plan deletes are rare",
  "invoices.hosting_plan_id": "plan deletes are rare",
  "invoices.template_id": "template deletes are rare",
  "invoice_refunds.actor_id": "only SET NULL on staff delete",
  "invoice_refunds.reversed_by": "only SET NULL on staff delete",
  "request_refunds.actor_id": "only SET NULL on staff delete",
  "request_refunds.reversed_by": "only SET NULL on staff delete",
  "request_updates.author_id": "only SET NULL on staff delete",
  "templates.default_hosting_plan_id": "plan deletes are rare",
};

function unindexedForeignKeys(db) {
  const found = [];
  for (const { name } of all(
    db,
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  )) {
    const indexes = all(db, `PRAGMA index_list("${name}")`).map(
      (index) => all(db, `PRAGMA index_info("${index.name}")`)[0]?.name,
    );
    const pk = all(db, `PRAGMA table_info("${name}")`).find((c) => c.pk === 1)?.name;
    for (const fk of all(db, `PRAGMA foreign_key_list("${name}")`))
      if (!indexes.includes(fk.from) && pk !== fk.from)
        found.push(`${name}.${fk.from}`);
  }
  return found.sort();
}

describe("schema structure", () => {
  test("creates exactly the expected tables", () => {
    const db = freshDb();
    const tables = all(
      db,
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    ).map((r) => r.name);
    assert.deepEqual(tables, EXPECTED_TABLES);
  });

  test("a fresh database passes integrity and foreign-key checks", () => {
    const db = freshDb();
    assert.equal(one(db, "PRAGMA integrity_check").integrity_check, "ok");
    assert.deepEqual(all(db, "PRAGMA foreign_key_check"), []);
  });

  test("every foreign-key column is indexed or deliberately allow-listed", () => {
    const db = freshDb();
    const unindexed = unindexedForeignKeys(db);
    const unexplained = unindexed.filter((c) => !(c in UNINDEXED_FK_ALLOWLIST));
    assert.deepEqual(unexplained, [], "index these FK columns or justify them in the allow-list");
    const stale = Object.keys(UNINDEXED_FK_ALLOWLIST).filter((c) => !unindexed.includes(c));
    assert.deepEqual(stale, [], "allow-list entries that are now indexed or no longer exist");
  });

  test("hot lookups use their indexes", () => {
    const db = freshDb();
    const plan = (sql) =>
      all(db, `EXPLAIN QUERY PLAN ${sql}`).map((r) => r.detail).join(" | ");
    const cases = [
      ["SELECT * FROM payments WHERE checkout_payment_id = 1", "idx_payments_checkout_payment"],
      ["SELECT * FROM invoice_payments WHERE checkout_payment_id = 1", "idx_invoice_payments_checkout_payment"],
      ["SELECT * FROM hosting_subscriptions WHERE user_id = 1 OR email = 'a@b.c'", "idx_hosting_user"],
      ["SELECT * FROM domain_subscriptions WHERE development_request_id = 1", "idx_domains_request"],
      ["SELECT * FROM request_updates WHERE development_request_id = 1 ORDER BY created_at", "idx_request_updates_request"],
      ["SELECT COUNT(*) FROM templates WHERE category_id = 1", "idx_templates_category"],
    ];
    for (const [sql, index] of cases)
      assert.match(plan(sql), new RegExp(index), `${sql} should use ${index}`);
  });
});

describe("constraints", () => {
  test("foreign keys are enforced", () => {
    const db = freshDb();
    assert.throws(() => insertPayment(db, 9999, "initial", "pending"), /FOREIGN KEY/);
  });

  test("CHECK constraints reject invalid values", () => {
    const db = freshDb();
    const bad = [
      ["unknown user role", () => run(db, "INSERT INTO users (email, role) VALUES ('x@example.com','root')")],
      ["negative hosting price", () => run(db, "INSERT INTO hosting_plans (name, price, period_days) VALUES ('p', -1, 30)")],
      ["zero-day hosting period", () => run(db, "INSERT INTO hosting_plans (name, price, period_days) VALUES ('p', 1, 0)")],
      ["zero-value coupon", () => run(db, "INSERT INTO coupons (code, type, value) VALUES ('C','percent',0)")],
      ["unknown coupon type", () => run(db, "INSERT INTO coupons (code, type, value) VALUES ('C','bogus',5)")],
      ["unknown payment provider", () => run(db, "INSERT INTO checkout_payments (checkout_id, provider, tx_ref, amount_expected, currency) VALUES (1,'paypal','t',1,'USD')")],
      ["invalid payment plan", () => run(db, `INSERT INTO development_requests (reference, source, name, email, project_name, currency, subtotal, total, payment_plan) VALUES ('R','website','n','e@x.co','p','USD',1,1,'weekly')`)],
      ["invalid request status", () => run(db, `INSERT INTO development_requests (reference, source, name, email, project_name, currency, subtotal, total, status) VALUES ('R2','website','n','e@x.co','p','USD',1,1,'bogus')`)],
      ["zero-amount invoice", () => run(db, `INSERT INTO invoices (reference, name, email, amount, currency) VALUES ('I','n','e@x.co',0,'USD')`)],
    ];
    for (const [label, fn] of bad) assert.throws(fn, /constraint/i, label);
  });

  test("review ratings are limited to 1–5 and one review per user per template", () => {
    const db = freshDb();
    const user = insertUser(db, "r@example.com");
    const tpl = Number(run(db, "INSERT INTO templates (name, slug) VALUES ('T','t')").lastInsertRowid);
    assert.throws(() => run(db, "INSERT INTO reviews (template_id, user_id, rating) VALUES (?,?,6)", tpl, user), /constraint/i);
    run(db, "INSERT INTO reviews (template_id, user_id, rating) VALUES (?,?,5)", tpl, user);
    assert.throws(() => run(db, "INSERT INTO reviews (template_id, user_id, rating) VALUES (?,?,4)", tpl, user), /UNIQUE/i);
  });

  test("emails are unique case-insensitively", () => {
    const db = freshDb();
    insertUser(db, "Person@Example.com");
    assert.throws(() => insertUser(db, "person@example.com"), /UNIQUE/i);
  });

  test("a cart item belongs to exactly one of request or invoice, and to only one cart", () => {
    const db = freshDb();
    const mkCheckout = (ref) =>
      Number(run(db, `INSERT INTO checkouts (reference, email, currency, subtotal, total, payment_amount) VALUES (?, 'c@example.com','USD',100,100,100)`, ref).lastInsertRowid);
    const c1 = mkCheckout("CK-1");
    const c2 = mkCheckout("CK-2");
    const req = insertRequest(db);
    const addItem = (checkoutId, requestId, invoiceId) =>
      run(db, `INSERT INTO checkout_items (checkout_id, request_id, invoice_id, amount, payment_stage, payment_amount) VALUES (?,?,?,100,'full',100)`, checkoutId, requestId, invoiceId);
    assert.throws(() => addItem(c1, null, null), /constraint/i, "neither request nor invoice");
    run(db, `INSERT INTO invoices (reference, name, email, amount, currency) VALUES ('INV-1','n','e@x.co',100,'USD')`);
    assert.throws(() => addItem(c1, req, 1), /constraint/i, "both request and invoice");
    addItem(c1, req, null);
    assert.throws(() => addItem(c2, req, null), /UNIQUE/i, "same request in a second cart");
  });

  test("webhook events and payment references are idempotency keys", () => {
    const db = freshDb();
    const ins = "INSERT OR IGNORE INTO webhook_events (provider, event_key) VALUES (?, ?)";
    assert.equal(run(db, ins, "flutterwave", "evt-1").changes, 1);
    assert.equal(run(db, ins, "flutterwave", "evt-1").changes, 0, "duplicate delivery is ignored");
    assert.equal(run(db, ins, "other", "evt-1").changes, 1, "same key, different provider");

    const req = insertRequest(db);
    const pay = (tx, ref, provider = "flutterwave") =>
      run(db, `INSERT INTO payments (request_id, provider, tx_ref, provider_reference, amount_expected, currency) VALUES (?,?,?,?,1,'USD')`, req, provider, tx, ref);
    pay("a", null);
    pay("b", null); // many payments may lack a provider reference
    pay("c", "FLW-1");
    assert.throws(() => pay("d", "FLW-1"), /UNIQUE/i, "provider reference reused");
    assert.throws(() => pay("c", "FLW-2"), /UNIQUE/i, "tx_ref reused");
    pay("e", "FLW-1", "manual_crypto"); // different provider may reuse the reference text
  });
});

describe("payment triggers keep each request's payment flags in sync", () => {
  const flags = (db, id) =>
    one(db, `SELECT initial_payment_confirmed AS ic, final_payment_confirmed AS fc, full_payment_confirmed AS pc,
                    initial_payment_status AS istat, final_payment_status AS fstat FROM development_requests WHERE id = ?`, id);

  test("deposit then balance", () => {
    const db = freshDb();
    const id = insertRequest(db);
    insertPayment(db, id, "initial", "pending");
    assert.deepEqual({ ...flags(db, id) }, { ic: 0, fc: 0, pc: 0, istat: "not_paid", fstat: "not_paid" });

    const deposit = insertPayment(db, id, "initial", "confirmed");
    assert.equal(one(db, "SELECT is_confirmed FROM payments WHERE id = ?", deposit).is_confirmed, 1);
    assert.deepEqual({ ...flags(db, id) }, { ic: 1, fc: 0, pc: 0, istat: "paid", fstat: "not_paid" });

    const balance = insertPayment(db, id, "final", "pending");
    assert.equal(flags(db, id).fc, 0, "a pending balance is not confirmed");
    run(db, "UPDATE payments SET status = 'confirmed' WHERE id = ?", balance);
    assert.deepEqual({ ...flags(db, id) }, { ic: 1, fc: 1, pc: 0, istat: "paid", fstat: "paid" });
  });

  test("full payment settles both stages", () => {
    const db = freshDb();
    const id = insertRequest(db);
    insertPayment(db, id, "full", "confirmed");
    assert.deepEqual({ ...flags(db, id) }, { ic: 0, fc: 0, pc: 1, istat: "paid", fstat: "paid" });
  });

  test("refunds and deletions are reflected", () => {
    const db = freshDb();
    const id = insertRequest(db);
    const full = insertPayment(db, id, "full", "confirmed");

    run(db, "UPDATE payments SET status = 'partially_refunded' WHERE id = ?", full);
    assert.equal(flags(db, id).pc, 1, "a partial refund keeps the payment confirmed");

    run(db, "UPDATE payments SET status = 'refunded' WHERE id = ?", full);
    assert.deepEqual({ ...flags(db, id) }, { ic: 0, fc: 0, pc: 0, istat: "not_paid", fstat: "not_paid" });

    run(db, "UPDATE payments SET status = 'confirmed' WHERE id = ?", full);
    assert.equal(flags(db, id).pc, 1);
    run(db, "DELETE FROM payments WHERE id = ?", full);
    assert.equal(flags(db, id).pc, 0, "deleting the payment clears the flag");
  });

  test("deleting one payment recalculates from the remaining ones", () => {
    const db = freshDb();
    const id = insertRequest(db);
    insertPayment(db, id, "initial", "confirmed");
    const balance = insertPayment(db, id, "final", "confirmed");
    assert.deepEqual({ ...flags(db, id) }, { ic: 1, fc: 1, pc: 0, istat: "paid", fstat: "paid" });

    run(db, "DELETE FROM payments WHERE id = ?", balance);
    assert.deepEqual({ ...flags(db, id) }, { ic: 1, fc: 0, pc: 0, istat: "paid", fstat: "not_paid" });

    const full = insertPayment(db, id, "full", "confirmed");
    assert.equal(flags(db, id).pc, 1);
    run(db, "DELETE FROM payments WHERE id = ?", full);
    assert.deepEqual({ ...flags(db, id) }, { ic: 1, fc: 0, pc: 0, istat: "paid", fstat: "not_paid" }, "the deposit still counts");
  });

  test("a payment only affects its own request", () => {
    const db = freshDb();
    const a = insertRequest(db);
    const b = insertRequest(db);
    insertPayment(db, a, "full", "confirmed");
    assert.equal(flags(db, a).pc, 1);
    assert.equal(flags(db, b).pc, 0);
    assert.equal(flags(db, b).istat, "pending", "an untouched request keeps its default status");
  });
});

describe("delete rules", () => {
  test("deleting a request removes its own records but keeps subscriptions and logs", () => {
    const db = freshDb();
    const user = insertUser(db, "owner@example.com");
    const id = insertRequest(db, { userId: user });
    const paymentId = insertPayment(db, id, "full", "confirmed");
    run(db, "INSERT INTO request_updates (development_request_id, message) VALUES (?, 'hello')", id);
    run(db, "INSERT INTO request_refunds (request_id, amount, currency, keep_access) VALUES (?,10,'USD',1)", id);
    run(db, "INSERT INTO development_request_tokens (request_id, payment_id, token_hash) VALUES (?,?,'h1')", id, paymentId);
    run(db, "INSERT INTO hosting_subscriptions (development_request_id, email, plan_name_snapshot) VALUES (?, 'owner@example.com','Basic')", id);
    run(db, "INSERT INTO email_logs (to_email, template, status, development_request_id) VALUES ('owner@example.com','paid','sent',?)", id);

    run(db, "DELETE FROM development_requests WHERE id = ?", id);

    for (const table of ["payments", "request_updates", "request_refunds", "development_request_tokens"])
      assert.equal(count(db, table), 0, `${table} should cascade`);
    assert.equal(one(db, "SELECT development_request_id AS r FROM hosting_subscriptions").r, null);
    assert.equal(one(db, "SELECT development_request_id AS r FROM email_logs").r, null);
    assert.deepEqual(all(db, "PRAGMA foreign_key_check"), []);
  });

  test("deleting a checkout leaves the requests and their payment shares in place", () => {
    const db = freshDb();
    const checkout = Number(run(db, `INSERT INTO checkouts (reference, email, currency, subtotal, total, payment_amount) VALUES ('CK','c@example.com','USD',100,100,100)`).lastInsertRowid);
    const cp = Number(run(db, `INSERT INTO checkout_payments (checkout_id, provider, tx_ref, amount_expected, currency) VALUES (?, 'flutterwave','cp-1',100,'USD')`, checkout).lastInsertRowid);
    const req = insertRequest(db);
    run(db, `INSERT INTO checkout_items (checkout_id, request_id, amount, payment_stage, payment_amount) VALUES (?,?,100,'full',100)`, checkout, req);
    run(db, `INSERT INTO checkout_tokens (checkout_id, token_hash) VALUES (?, 'ck-h')`, checkout);
    const share = insertPayment(db, req, "full", "confirmed");
    run(db, "UPDATE payments SET checkout_payment_id = ? WHERE id = ?", cp, share);

    run(db, "DELETE FROM checkouts WHERE id = ?", checkout);

    for (const table of ["checkout_items", "checkout_payments", "checkout_tokens"])
      assert.equal(count(db, table), 0, `${table} should cascade`);
    assert.equal(count(db, "development_requests"), 1, "the request survives");
    assert.equal(one(db, "SELECT checkout_payment_id AS c FROM payments WHERE id = ?", share).c, null);
  });

  test("deleting a user keeps their business records and removes their sessions", () => {
    const db = freshDb();
    const user = insertUser(db, "gone@example.com");
    const id = insertRequest(db, { userId: user });
    run(db, "INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES ('s','" + user + "','c','2999-01-01')");
    run(db, "INSERT INTO audit_logs (actor_id, action) VALUES (?, 'x')", user);

    run(db, "DELETE FROM users WHERE id = ?", user);

    assert.equal(count(db, "sessions"), 0);
    assert.equal(one(db, "SELECT user_id AS u FROM development_requests WHERE id = ?", id).u, null);
    assert.equal(one(db, "SELECT actor_id AS a FROM audit_logs").a, null);
  });
});

describe("rebuild", () => {
  /** Builds a database shaped like an older installation, with live customer data and legacy leftovers. */
  function makeLegacyDatabase(name, { orphanTemplate = false } = {}) {
    const file = path.join(workDir, name);
    const db = new DatabaseSync(file);
    db.exec("PRAGMA journal_mode = WAL");
    db.exec(schemaSql);
    db.exec("PRAGMA user_version = 2");
    // Legacy leftovers the new schema does not know about.
    db.exec("ALTER TABLE templates ADD COLUMN legacy_flag TEXT");
    db.exec("CREATE TABLE invoice_archive (id INTEGER PRIMARY KEY, blob TEXT)");
    db.exec("INSERT INTO invoice_archive (blob) VALUES ('old')");
    // Configuration that must survive.
    insertUser(db, "admin@example.com", "admin");
    insertUser(db, "staff@example.com", "staff");
    const customer = insertUser(db, "customer@example.com");
    for (const [k, v, s] of [
      ["site_name", "Padisite", 0],
      ["deposit_percent", "30", 0],
      ["flutterwave_secret", "enc:abc", 1],
      ["nowpayments_api_key", "dead", 1],
      ["nowpayments_enabled", "0", 0],
      ["daily_db_backup_last", "2026-01-01", 0],
    ]) run(db, "INSERT INTO settings (key, value, is_secret) VALUES (?,?,?)", k, v, s);
    const cat = Number(run(db, "INSERT INTO categories (name, slug, image_path) VALUES ('Shops','shops','/uploads/images/cat.webp')").lastInsertRowid);
    const hp = Number(run(db, "INSERT INTO hosting_plans (name, price, period_days) VALUES ('Basic', 500, 30)").lastInsertRowid);
    run(db, "INSERT INTO domain_plans (tld, price) VALUES ('.com', 1200)");
    const tpl = Number(run(db, "INSERT INTO templates (id, category_id, name, slug, default_hosting_plan_id, legacy_flag) VALUES (77, ?, 'Shop One','shop-one', ?, 'x')", cat, hp).lastInsertRowid);
    run(db, "INSERT INTO template_images (template_id, path, kind) VALUES (?, '/uploads/images/a.webp','thumbnail')", tpl);
    run(db, "INSERT INTO services (template_id, name, price) VALUES (?, 'Setup', 100)", tpl);
    run(db, "INSERT INTO coupons (code, type, value, used_count) VALUES ('JUL','percent',10,5)");
    run(db, "INSERT INTO faqs (question, answer) VALUES ('Q','A')");
    run(db, "INSERT INTO testimonials (author_name, body) VALUES ('Ann','Great')");
    run(db, "INSERT INTO pages (slug, title, body) VALUES ('terms','Terms','Body')");
    // Transactional data that is intentionally not carried.
    const req = insertRequest(db, { userId: customer });
    insertPayment(db, req, "full", "confirmed");
    run(db, "INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES ('t', ?, 'c','2999-01-01')", customer);
    run(db, "INSERT INTO audit_logs (action) VALUES ('x')");
    if (orphanTemplate) {
      db.exec("PRAGMA foreign_keys = OFF");
      run(db, "INSERT INTO templates (name, slug, category_id) VALUES ('Broken','broken', 4242)");
    }
    db.close();
    return file;
  }

  test("carries configuration and catalogue, drops customers and transactions, and backs up first", () => {
    const file = makeLegacyDatabase("legacy-ok.db");
    const { backupPath, carried } = rebuildDatabase(file);

    const db = new DatabaseSync(file);
    try {
      assert.equal(one(db, "PRAGMA user_version").user_version, SCHEMA_VERSION);
      assert.deepEqual(
        all(db, "SELECT email, role FROM users ORDER BY email").map((r) => ({ ...r })),
        [{ email: "admin@example.com", role: "admin" }, { email: "staff@example.com", role: "staff" }],
      );
      assert.deepEqual(
        all(db, "SELECT key FROM settings ORDER BY key").map((r) => r.key),
        ["deposit_percent", "flutterwave_secret", "site_name"],
        "NOWPayments and backup-bookkeeping keys are dropped",
      );
      assert.equal(one(db, "SELECT is_secret AS s FROM settings WHERE key='flutterwave_secret'").s, 1);
      assert.equal(one(db, "SELECT used_count AS n FROM coupons").n, 0, "coupon usage resets");
      for (const [table, n] of [["categories", 1], ["hosting_plans", 1], ["domain_plans", 1], ["templates", 1], ["template_images", 1], ["services", 1], ["coupons", 1], ["faqs", 1], ["testimonials", 1], ["pages", 1]])
        assert.equal(count(db, table), n, table);
      for (const table of ["development_requests", "payments", "sessions", "audit_logs"])
        assert.equal(count(db, table), 0, `${table} is not carried`);
      assert.equal(one(db, "SELECT 1 FROM sqlite_master WHERE name = 'invoice_archive'"), undefined, "legacy tables are gone");
      assert.equal(one(db, "SELECT COUNT(*) n FROM pragma_table_info('templates') WHERE name = 'legacy_flag'").n, 0);
      assert.deepEqual(all(db, "PRAGMA foreign_key_check"), []);
      assert.equal(one(db, "PRAGMA integrity_check").integrity_check, "ok");
    } finally {
      db.close();
    }

    assert.equal(carried.users, 2);
    assert.equal(carried.settings, 3);
    assert.equal(fs.existsSync(`${file}.new`), false, "no temporary file left behind");

    const backup = new DatabaseSync(backupPath, { readOnly: true });
    try {
      assert.equal(count(backup, "users"), 3, "the backup still has the customer");
      assert.equal(count(backup, "development_requests"), 1);
      assert.equal(count(backup, "settings"), 6);
    } finally {
      backup.close();
    }
  });

  test("keeps ids so image paths and relations stay valid", () => {
    const file = makeLegacyDatabase("legacy-ids.db");
    rebuildDatabase(file);
    const db = new DatabaseSync(file);
    try {
      const tpl = one(db, "SELECT id, category_id, default_hosting_plan_id FROM templates");
      assert.equal(tpl.id, 77);
      assert.equal(tpl.category_id, one(db, "SELECT id FROM categories").id);
      assert.equal(tpl.default_hosting_plan_id, one(db, "SELECT id FROM hosting_plans").id);
      assert.equal(one(db, "SELECT template_id AS t, path FROM template_images").t, 77);
      assert.equal(one(db, "SELECT image_path AS p FROM categories").p, "/uploads/images/cat.webp");
    } finally {
      db.close();
    }
  });

  test("the rebuilt database is structurally identical to a freshly initialised one", () => {
    const file = makeLegacyDatabase("legacy-shape.db");
    rebuildDatabase(file);
    const shape = (db) =>
      all(db, "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
        .map((r) => `${r.type}:${r.name}:${String(r.sql).replace(/\s+/g, " ")}`);
    const rebuilt = new DatabaseSync(file, { readOnly: true });
    try {
      assert.deepEqual(shape(rebuilt), shape(freshDb()));
    } finally {
      rebuilt.close();
    }
  });

  test("a rebuild that fails leaves the live database untouched", () => {
    const file = makeLegacyDatabase("legacy-broken.db", { orphanTemplate: true });
    assert.throws(() => rebuildDatabase(file), /Foreign key check failed/);

    assert.equal(fs.existsSync(`${file}.new`), false, "temporary file cleaned up");
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      assert.equal(one(db, "PRAGMA user_version").user_version, 2, "still the old database");
      assert.equal(count(db, "development_requests"), 1, "customer data is still there");
      assert.equal(count(db, "users"), 3);
    } finally {
      db.close();
    }
  });

  test("refuses unusable targets", () => {
    assert.throws(() => rebuildDatabase(), /needs a database path/);
    assert.throws(() => rebuildDatabase(":memory:"), /in-memory/);
    assert.throws(() => rebuildDatabase(path.join(workDir, "missing.db")), /No database found/);
  });
});
