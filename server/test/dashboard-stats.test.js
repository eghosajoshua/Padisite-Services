import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-dashboard-stats-"));
process.env.SESSION_SECRET = "dashboard-stats-test-session-secret-123456";
process.env.SETTINGS_ENCRYPTION_KEY =
  "dashboard-stats-test-encryption-key-123456";
process.env.PADISITE_DATABASE_PATH = path.join(testDir, "test.sqlite");

const [{ db }, { initializeSchema }, { ops }] = await Promise.all([
  import("../src/db/connection.js"),
  import("../src/db/initialize.js"),
  import("../src/controllers/adminOps.controller.js"),
]);

initializeSchema();
after(() => {
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

test("dashboard separates request payments, invoice payments, and reviews", () => {
  const insertRequest = db.prepare(`
    INSERT INTO development_requests
      (reference, source, name, email, project_name, currency, subtotal, total,
       status, payment_confirmation_required)
    VALUES (?, ?, ?, ?, ?, 'USD', 100, 100, ?, ?)
  `);
  insertRequest.run(
    "DASHBOARD-REVIEW",
    "website",
    "Customer A",
    "a@example.com",
    "Site A",
    "in_progress",
    1,
  ).lastInsertRowid;
  const flaggedPayment = insertRequest.run(
    "DASHBOARD-FLAGGED",
    "custom",
    "Customer B",
    "b@example.com",
    "Site B",
    "in_progress",
    0,
  ).lastInsertRowid;
  db.prepare(
    `
    INSERT INTO payments
      (request_id, provider, tx_ref, status, amount_expected, currency, flag)
    VALUES (?, 'flutterwave', 'DASHBOARD-FLAGGED-PAYMENT', 'pending', 100, 'USD', 'manual_review')
  `,
  ).run(flaggedPayment);
  insertRequest.run(
    "DASHBOARD-PENDING",
    "website",
    "Customer C",
    "c@example.com",
    "Site C",
    "awaiting_payment",
    0,
  );

  let result;
  ops.stats(
    { query: { days: 30 } },
    {
      json(payload) {
        result = payload;
      },
    },
  );

  assert.equal(result.totals.requests, 3);
  assert.equal(result.totals.needsReview, 1);
  assert.equal(result.totals.pendingPayments, 1);
  assert.equal(result.totals.pendingInvoicePayments, 0);

  db.prepare(
    `
    INSERT INTO invoices (reference, name, email, amount, currency, status)
    VALUES ('DASHBOARD-INVOICE', 'Customer C', 'c@example.com', 100, 'USD', 'awaiting_payment')
  `,
  ).run();
  db.prepare(
    `
    INSERT INTO domain_subscriptions (email, tld_snapshot, status)
    VALUES ('c@example.com', '.com', 'active')
  `,
  ).run();

  ops.stats(
    { query: { days: 30 } },
    {
      json(payload) {
        result = payload;
      },
    },
  );

  assert.equal(result.totals.pendingInvoicePayments, 1);
  assert.equal(result.totals.activeDomains, 1);
});
