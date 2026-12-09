import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(
  path.join(tmpdir(), "padisite-payment-status-test-"),
);
process.env.SESSION_SECRET = "payment-status-test-session-secret-123456";
process.env.SETTINGS_ENCRYPTION_KEY =
  "payment-status-test-encryption-key-123456";
process.env.PADISITE_DATABASE_PATH = path.join(testDir, "test.sqlite");

const [{ db }, { initializeSchema }, { applyPaymentUpdate }] =
  await Promise.all([
    import("../src/db/connection.js"),
    import("../src/db/initialize.js"),
    import("../src/services/payment/index.js"),
  ]);

initializeSchema();
after(() => {
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

test("provider underpayments remain pending, not partially paid", async () => {
  const requestId = db
    .prepare(
      `INSERT INTO development_requests
        (reference, source, name, email, project_name, currency, subtotal, total)
       VALUES (?, 'website', 'Customer', 'customer@example.com', 'Site', 'USD', 100, 100)`,
    )
    .run("DR-PAYMENT-STATUS-TEST").lastInsertRowid;
  const paymentId = db
    .prepare(
      `INSERT INTO payments
        (request_id, provider, tx_ref, status, amount_expected, currency)
       VALUES (?, 'flutterwave', 'payment-status-test', 'pending', 100, 'USD')`,
    )
    .run(requestId).lastInsertRowid;

  const result = await applyPaymentUpdate(paymentId, {
    status: "partially_paid",
    amountReceived: 40,
    flag: "partially_paid",
    raw: { status: "partially_paid" },
  });
  const payment = db
    .prepare("SELECT status, amount_received, flag FROM payments WHERE id = ?")
    .get(paymentId);

  assert.equal(result.changed, true);
  assert.equal("partiallyPaid" in result, false);
  assert.equal(payment.status, "pending");
  assert.equal(payment.amount_received, 40);
  assert.equal(payment.flag, null);
  assert.throws(
    () =>
      db
        .prepare("UPDATE payments SET status = 'partially_paid' WHERE id = ?")
        .run(paymentId),
    /CHECK constraint failed/,
  );
});
