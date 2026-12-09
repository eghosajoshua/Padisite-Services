import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-invoice-lifecycle-"));
process.env.SESSION_SECRET = "invoice-lifecycle-test-session-secret-123456";
process.env.SETTINGS_ENCRYPTION_KEY =
  "invoice-lifecycle-test-encryption-key-123456";
process.env.PADISITE_DATABASE_PATH = path.join(testDir, "test.sqlite");

const [
  { db },
  { initializeSchema },
  { invoiceController },
  { requestPaymentController },
  { bindInvoiceTokenToPayment },
  { createDevelopmentRequestToken },
  { customerController },
  { ops },
] = await Promise.all([
  import("../src/db/connection.js"),
  import("../src/db/initialize.js"),
  import("../src/controllers/invoice.controller.js"),
  import("../src/controllers/requestPayment.controller.js"),
  import("../src/services/invoiceToken.service.js"),
  import("../src/services/accessToken.service.js"),
  import("../src/controllers/customer.controller.js"),
  import("../src/controllers/adminOps.controller.js"),
]);

initializeSchema();
after(() => {
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

test("new invoice payment lifecycle is independent from development requests", async () => {
  const hostingPlanId = Number(
    db
      .prepare(
        "INSERT INTO hosting_plans (name, price, period_days) VALUES ('Invoice hosting', 1000, 365)",
      )
      .run().lastInsertRowid,
  );
  const domainPlanId = Number(
    db
      .prepare("INSERT INTO domain_plans (tld, price) VALUES ('.test', 1000)")
      .run().lastInsertRowid,
  );
  const requestsBefore = db
    .prepare("SELECT COUNT(*) AS count FROM development_requests")
    .get().count;
  let created;
  await invoiceController.create(
    {
      body: {
        email: "invoice-customer@example.com",
        name: "Invoice Customer",
        amount: 12500,
        description: "Standalone invoice",
        hostingPlanId,
        domainPlanId,
        domainName: "invoice-customer.test",
        sendQuoteEmail: false,
      },
    },
    {
      status() {
        return this;
      },
      json(value) {
        created = value;
      },
    },
  );

  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM development_requests").get()
      .count,
    requestsBefore,
  );
  const invoice = db
    .prepare("SELECT * FROM invoices WHERE id = ?")
    .get(created.id);
  assert.ok(!("development_request_id" in invoice));
  assert.equal(invoice.reference, created.reference);
  assert.equal(invoice.email, "invoice-customer@example.com");
  assert.equal(invoice.amount, 12500);
  let invoiceList;
  invoiceController.list(
    {},
    {
      json(value) {
        invoiceList = value.invoices;
      },
    },
  );
  const invoiceRow = invoiceList.find((item) => item.id === created.id);
  assert.ok(!("request_id" in invoiceRow));
  assert.equal(invoiceRow.order_status, "awaiting_payment");
  let accountInvoices;
  invoiceController.accountList(
    { user: { id: invoice.user_id, email: invoice.email } },
    {
      json(value) {
        accountInvoices = value.invoices;
      },
    },
  );
  assert.equal(
    accountInvoices.some((item) => item.id === created.id),
    true,
  );
  let accountDetail;
  invoiceController.accountDetail(
    {
      params: { id: String(created.id) },
      user: { id: invoice.user_id, email: invoice.email },
    },
    {
      json(value) {
        accountDetail = value.invoice;
      },
    },
  );
  assert.equal(accountDetail.lines.length > 0, true);

  const token = new URL(created.invoiceUrl).searchParams.get("token");
  let access;
  await invoiceController.access(
    { query: { token } },
    {
      json(value) {
        access = value;
      },
    },
  );
  assert.equal(access.kind, "invoice");
  assert.equal(access.invoiceNumber, created.reference);
  assert.equal(access.amount, 12500);

  const requestId = Number(
    db
      .prepare(
        `INSERT INTO development_requests
        (reference, source, name, email, project_name, currency, subtotal, total, status)
        VALUES ('DR-SEPARATE-PAYMENT-TEST', 'website', 'Customer', 'invoice-customer@example.com',
          'Website request', 'USD', 12500, 12500, 'awaiting_payment')`,
      )
      .run().lastInsertRowid,
  );
  const requestToken = createDevelopmentRequestToken(requestId);
  let requestAccess;
  requestPaymentController.access(
    { query: { token: requestToken } },
    {
      json(value) {
        requestAccess = value;
      },
    },
  );
  assert.equal(requestAccess.kind, "request");
  await assert.rejects(
    invoiceController.access({ query: { token: requestToken } }, { json() {} }),
  );

  const paymentId = Number(
    db
      .prepare(
        `INSERT INTO invoice_payments
        (invoice_id, provider, tx_ref, status, amount_expected, currency,
         pay_address, pay_amount, pay_currency, raw_response)
        VALUES (?, 'manual_crypto', 'standalone-invoice-payment', 'pending', 12500, 'USD',
         'wallet-address', '0.00125', 'BTC', '{"network":"testnet"}')`,
      )
      .run(created.id).lastInsertRowid,
  );
  bindInvoiceTokenToPayment(token, paymentId);
  const adminId = Number(
    db
      .prepare("INSERT INTO users (email, name, role) VALUES (?, ?, 'admin')")
      .run("invoice-review-admin@example.com", "Invoice Admin").lastInsertRowid,
  );
  await invoiceController.cryptoSubmitted(
    { body: { token, paymentId } },
    { json() {} },
  );
  assert.equal(
    db.prepare("SELECT status FROM invoices WHERE id = ?").get(created.id)
      .status,
    "confirm_payment",
  );
  let submittedAccess;
  await invoiceController.access(
    { query: { token } },
    {
      json(value) {
        submittedAccess = value;
      },
    },
  );
  assert.equal(submittedAccess.payment.payAddress, "wallet-address");
  assert.equal(submittedAccess.payment.payAmount, "0.00125");
  assert.equal(submittedAccess.payment.payCurrency, "BTC");
  assert.equal(submittedAccess.payment.network, "testnet");

  await invoiceController.cryptoRetry(
    { body: { token, paymentId } },
    { json() {} },
  );
  assert.equal(
    db
      .prepare("SELECT status FROM invoice_payments WHERE id = ?")
      .get(paymentId).status,
    "pending",
  );
  const retryRaw = JSON.parse(
    db
      .prepare("SELECT raw_response FROM invoice_payments WHERE id = ?")
      .get(paymentId).raw_response,
  );
  assert.ok(retryRaw.submittedAt);
  assert.ok(retryRaw.retryRequestedAt);
  assert.equal(
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM invoice_payments WHERE invoice_id = ?",
      )
      .get(created.id).count,
    1,
  );
  invoiceController.list(
    {},
    {
      json(value) {
        invoiceList = value.invoices;
      },
    },
  );
  assert.ok(
    invoiceList.find((item) => item.id === created.id).payment_submitted_at,
  );
  let decision;
  await invoiceController.paymentDecision(
    {
      params: { id: created.id, paymentId },
      body: { status: "confirmed", reason: "Payment received" },
      user: { id: adminId },
      ip: "127.0.0.1",
    },
    {
      json(value) {
        decision = value;
      },
    },
  );
  assert.equal(decision.ok, true);

  let reversed;
  await invoiceController.paymentDecision(
    {
      params: { id: created.id, paymentId },
      body: { status: "failed", reason: "Approval reversed" },
      user: { id: adminId },
      ip: "127.0.0.1",
    },
    {
      json(value) {
        reversed = value;
      },
    },
  );
  assert.equal(reversed.reversed, true);
  assert.equal(
    db.prepare("SELECT status FROM invoices WHERE id = ?").get(created.id)
      .status,
    "awaiting_payment",
  );

  db.prepare(
    `UPDATE invoice_payments SET status = 'failed', is_confirmed = 0,
     flag = 'manual_rejected', verified_at = NULL,
     raw_response = '{"submittedAt":"2026-12-06T00:00:00.000Z"}' WHERE id = ?`,
  ).run(paymentId);
  db.prepare("UPDATE invoices SET status = 'confirm_payment' WHERE id = ?").run(
    created.id,
  );

  let restored;
  await invoiceController.paymentDecision(
    {
      params: { id: created.id, paymentId },
      body: { status: "confirmed", reason: "Rejection restored" },
      user: { id: adminId },
      ip: "127.0.0.1",
    },
    {
      json(value) {
        restored = value;
      },
    },
  );
  assert.equal(restored.reversed, true);
  assert.equal(
    db.prepare("SELECT status FROM invoices WHERE id = ?").get(created.id)
      .status,
    "paid",
  );
  const paidInvoice = db
    .prepare("SELECT user_id FROM invoices WHERE id = ?")
    .get(created.id);
  let customerServices;
  customerController.services(
    {
      user: { id: paidInvoice.user_id, email: "invoice-customer@example.com" },
    },
    {
      json(value) {
        customerServices = value;
      },
    },
  );
  assert.equal(
    customerServices.hosting[0].request_reference,
    created.reference,
  );
  assert.equal(
    customerServices.domains[0].request_reference,
    created.reference,
  );
  let adminHosting;
  ops.listHosting(
    { query: {} },
    {
      json(value) {
        adminHosting = value.subscriptions;
      },
    },
  );
  assert.equal(
    adminHosting.find((item) => item.invoice_id === created.id).request_id,
    null,
  );
  assert.equal(
    db
      .prepare("SELECT status FROM invoice_payments WHERE id = ?")
      .get(paymentId).status,
    "confirmed",
  );

  assert.throws(() =>
    invoiceController.deleteOwn(
      {
        params: { id: created.id },
        user: {
          id: paidInvoice.user_id,
          email: "invoice-customer@example.com",
        },
      },
      { json() {} },
    ),
  );

  const hosting = db
    .prepare(
      "SELECT development_request_id, invoice_id FROM hosting_subscriptions WHERE invoice_id = ?",
    )
    .get(created.id);
  assert.equal(hosting.development_request_id, null);
  assert.equal(hosting.invoice_id, created.id);
  const domain = db
    .prepare(
      "SELECT development_request_id, invoice_id FROM domain_subscriptions WHERE invoice_id = ?",
    )
    .get(created.id);
  assert.equal(domain.development_request_id, null);
  assert.equal(domain.invoice_id, created.id);

  const unpaidInvoiceId = Number(
    db
      .prepare(
        `INSERT INTO invoices
        (reference, user_id, name, email, amount, currency, status, description, lines_json)
        VALUES ('INV-UNPAID-DELETE', ?, 'Delete Customer', 'delete@example.com',
          5000, 'USD', 'awaiting_payment', 'Delete me', '[{"description":"Delete me","amount":5000}]')`,
      )
      .run(paidInvoice.user_id).lastInsertRowid,
  );
  invoiceController.deleteOwn(
    {
      params: { id: unpaidInvoiceId },
      user: { id: paidInvoice.user_id, email: "delete@example.com" },
    },
    { json() {} },
  );
  assert.equal(
    db.prepare("SELECT 1 FROM invoices WHERE id = ?").get(unpaidInvoiceId),
    undefined,
  );
});
