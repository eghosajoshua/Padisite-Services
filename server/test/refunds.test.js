/**
 * Stage E4a – refunds as bookkeeping (owner decision Q4) – brief §9.8.
 * A real cart (two websites + standalone hosting) is paid once through the manual-crypto flow, then refunds
 * are recorded per item. Checks: independence from other items and from the cart payment, caps, deposits,
 * status/access handling, LIFO reversal, validation, audit log, optional customer email, invoice refunds.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-refunds-test-"));
process.env.SESSION_SECRET = "refunds-test-session-secret-0123456789abc";
process.env.SETTINGS_ENCRYPTION_KEY = "refunds-test-encryption-key-0123456789abc";
process.env.PADISITE_DATABASE_PATH = path.join(testDir, "test.sqlite");

const [
  { db },
  { initializeSchema },
  { checkoutController },
  { settingsRepo },
  { decideCheckoutPayment },
  { getDevelopmentRequestDetail },
  { checkoutFromToken },
  refunds,
] = await Promise.all([
  import("../src/db/connection.js"),
  import("../src/db/initialize.js"),
  import("../src/controllers/checkout.controller.js"),
  import("../src/repositories/settings.repo.js"),
  import("../src/services/checkout.service.js"),
  import("../src/services/order.service.js"),
  import("../src/services/accessToken.service.js"),
  import("../src/services/refund.service.js"),
]);
initializeSchema();

const insert = (sql, ...values) => Number(db.prepare(sql).run(...values).lastInsertRowid);
// Plain objects (node:sqlite rows have a null prototype, which deepStrictEqual distinguishes).
const one = (sql, ...values) => { const row = db.prepare(sql).get(...values); return row && { ...row }; };
const all = (sql, ...values) => db.prepare(sql).all(...values).map((row) => ({ ...row }));
const count = (table) => one(`SELECT COUNT(*) AS n FROM ${table}`).n;

async function call(controller, method, req) {
  let body;
  const res = { status() { return this; }, set() {}, json(value) { body = value; } };
  await controller[method]({ user: null, query: {}, get: () => undefined, ...req }, res);
  return { body };
}

const realFetch = globalThis.fetch;
before(() => {
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.includes("fawazahmed0") || target.includes("currency-api"))
      return { ok: true, json: async () => ({ date: "2026-01-01", usd: { usdt: 1 } }) };
    throw new Error(`unexpected network call in test: ${target}`);
  };
  settingsRepo.set("crypto_enabled", "1");
  settingsRepo.set("crypto_wallets", JSON.stringify([{ currency: "USDT", network: "TRC20", address: "TRefundWallet" }]));
});
after(() => {
  globalThis.fetch = realFetch;
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

const admin = insert("INSERT INTO users (email, role, name) VALUES ('refund-admin@example.com', 'admin', 'Admin')");
const site = (name, price) =>
  insert(
    "INSERT INTO templates (name, slug, status, hosted_setup_price) VALUES (?, ?, 'published', ?)",
    name, name.toLowerCase().replace(/\s+/g, "-"), price,
  );
const siteA = site("Refund Site A", 20000);
const siteB = site("Refund Site B", 10000);
const hostingPlan = insert("INSERT INTO hosting_plans (name, price, period_days) VALUES ('Refund hosting', 3000, 30)");
const website = (templateId) => ({ templateId, hostingPlanId: null, domainPlanId: null, ownDomain: true, instructions: null });

/** Pays a cart in one manual-crypto payment; returns its checkout, requests (A, B) and hosting invoice. */
async function paidCart(email, { paymentType = "full", confirm = true } = {}) {
  const { body } = await call(checkoutController, "pay", {
    body: { items: [website(siteA), website(siteB), { hostingPlanId: hostingPlan }], email, phone: null, provider: "manual_crypto", paymentType },
  });
  await call(checkoutController, "cryptoStart", { body: { token: body.accessToken, payCurrency: "usdt", payNetwork: "TRC20" } });
  const checkout = checkoutFromToken(body.accessToken);
  const group = one("SELECT * FROM checkout_payments WHERE checkout_id = ?", checkout.id);
  await call(checkoutController, "cryptoSubmitted", { body: { token: body.accessToken } });
  if (confirm) await decideCheckoutPayment(group.id, { status: "confirmed", reviewerId: admin, reason: "received" });
  const items = all("SELECT * FROM checkout_items WHERE checkout_id = ? ORDER BY id", checkout.id);
  return {
    checkout,
    group,
    requestA: items[0].request_id,
    requestB: items[1].request_id,
    invoice: items[2].invoice_id,
  };
}

/** Everything a refund on one item must NOT change. */
const snapshot = (cart, { except } = {}) => ({
  checkout: one("SELECT status, payment_amount FROM checkouts WHERE id = ?", cart.checkout.id),
  group: one("SELECT status, amount_expected, amount_received FROM checkout_payments WHERE id = ?", cart.group.id),
  payments: all("SELECT id, status, amount_expected, amount_received FROM payments WHERE checkout_payment_id = ? ORDER BY id", cart.group.id),
  invoicePayments: all("SELECT id, status, amount_expected FROM invoice_payments WHERE checkout_payment_id = ? ORDER BY id", cart.group.id),
  requests: all("SELECT id, status, customer_access FROM development_requests WHERE id IN (?, ?) AND id <> ?", cart.requestA, cart.requestB, except ?? -1),
  invoice: one("SELECT status, amount FROM invoices WHERE id = ?", cart.invoice),
});

const rejectsWith = (fn, code) => assert.throws(fn, (e) => e.code === code, `expected ${code}`);

test("a partial refund on one website changes only that website's records", async () => {
  const cart = await paidCart("partial@example.com");
  const before = snapshot(cart, { except: cart.requestA });
  const requestBefore = one("SELECT status, customer_access FROM development_requests WHERE id = ?", cart.requestA);
  assert.equal(refunds.requestRefundSummary(cart.requestA).paid, 20000);

  const { refund, request, totals } = refunds.recordRequestRefund({ requestId: cart.requestA, amount: 5000, reason: "  scope reduced  ", actorId: admin });
  assert.equal(refund.amount, 5000);
  assert.equal(refund.currency, request.currency);
  assert.equal(refund.reason, "scope reduced", "reason is trimmed");
  assert.equal(refund.keep_access, 1, "access kept by default");
  assert.equal(refund.status_before, null, "partial refund does not change status");
  assert.deepEqual(totals, { paid: 20000, refunded: 5000, refundable: 15000 });
  assert.deepEqual({ status: request.status, customer_access: request.customer_access }, requestBefore);

  // Independence: the other website, the hosting invoice, the cart and every payment row are untouched.
  assert.deepEqual(snapshot(cart, { except: cart.requestA }), before);

  const log = one("SELECT * FROM audit_logs WHERE action = 'request.refund.record' AND entity_id = ? ORDER BY id DESC", String(cart.requestA));
  assert.equal(log.actor_id, admin);
  assert.equal(JSON.parse(log.after_json).amount, 5000);

  // The existing order view (customer + admin) reads the new record.
  const detail = getDevelopmentRequestDetail(cart.requestA);
  assert.equal(detail.refunded_total, 5000);
  assert.equal(detail.refunds.length, 1);
});

test("refunding the rest marks the website refunded; access follows the admin's choice; LIFO reversal restores it", async () => {
  const cart = await paidCart("full@example.com");
  const original = one("SELECT status, customer_access FROM development_requests WHERE id = ?", cart.requestA);
  const first = refunds.recordRequestRefund({ requestId: cart.requestA, amount: 8000, reason: "part one", actorId: admin });
  const second = refunds.recordRequestRefund({ requestId: cart.requestA, amount: 12000, reason: "rest", keepAccess: false, actorId: admin });
  assert.equal(second.request.status, "refunded");
  assert.equal(second.request.customer_access, 0);
  assert.equal(second.refund.status_before, original.status);
  assert.equal(second.refund.access_before, original.customer_access === 0 ? null : original.customer_access);
  assert.deepEqual(second.totals, { paid: 20000, refunded: 20000, refundable: 0 });
  rejectsWith(() => refunds.recordRequestRefund({ requestId: cart.requestA, amount: 1, reason: "more" }), "NOTHING_TO_REFUND");
  assert.equal(one("SELECT status FROM development_requests WHERE id = ?", cart.requestB).status, original.status, "website B is not refunded");

  rejectsWith(() => refunds.reverseRequestRefund({ refundId: first.refund.id, actorId: admin }), "NOT_LATEST_REFUND");
  const undone = refunds.reverseRequestRefund({ refundId: second.refund.id, actorId: admin });
  assert.deepEqual({ status: undone.request.status, customer_access: undone.request.customer_access }, original);
  assert.equal(undone.refund.reversed_by, admin);
  assert.ok(undone.refund.reversed_at);
  assert.deepEqual(undone.totals, { paid: 20000, refunded: 8000, refundable: 12000 }, "a reversed refund no longer counts");
  rejectsWith(() => refunds.reverseRequestRefund({ refundId: second.refund.id }), "ALREADY_REVERSED");
  refunds.reverseRequestRefund({ refundId: first.refund.id, actorId: admin });
  assert.equal(refunds.requestRefundSummary(cart.requestA).refundable, 20000);
  assert.equal(count("audit_logs WHERE action = 'request.refund.reverse'") >= 2, true);
});

test("reversal does not overwrite a status that staff changed after the refund", async () => {
  const cart = await paidCart("changed@example.com");
  const full = refunds.recordRequestRefund({ requestId: cart.requestB, amount: 10000, reason: "all", actorId: admin });
  assert.equal(full.request.status, "refunded");
  db.prepare("UPDATE development_requests SET status = 'cancelled' WHERE id = ?").run(cart.requestB);
  const undone = refunds.reverseRequestRefund({ refundId: full.refund.id, actorId: admin });
  assert.equal(undone.request.status, "cancelled");
});

test("a refund larger than what is still refundable is refused and writes nothing", async () => {
  const cart = await paidCart("over@example.com");
  const rows = count("request_refunds");
  assert.throws(
    () => refunds.recordRequestRefund({ requestId: cart.requestB, amount: 10001, reason: "too much" }),
    (e) => e.code === "REFUND_EXCEEDS_PAID" && e.status === 422 && e.details.refundable === 10000,
  );
  refunds.recordRequestRefund({ requestId: cart.requestB, amount: 4000, reason: "some" });
  rejectsWith(() => refunds.recordRequestRefund({ requestId: cart.requestB, amount: 6001, reason: "rest+1" }), "REFUND_EXCEEDS_PAID");
  assert.equal(count("request_refunds"), rows + 1);
});

test("a website paid by deposit can be refunded at most the deposit actually paid", async () => {
  const cart = await paidCart("deposit@example.com", { paymentType: "deposit" });
  const request = one("SELECT total, deposit_amount FROM development_requests WHERE id = ?", cart.requestA);
  const summary = refunds.requestRefundSummary(cart.requestA);
  assert.ok(request.deposit_amount > 0 && request.deposit_amount < request.total);
  assert.equal(summary.paid, request.deposit_amount);
  rejectsWith(() => refunds.recordRequestRefund({ requestId: cart.requestA, amount: summary.paid + 1, reason: "x" }), "REFUND_EXCEEDS_PAID");
  const { request: after } = refunds.recordRequestRefund({ requestId: cart.requestA, amount: summary.paid, reason: "deposit back" });
  assert.equal(after.status, "refunded", "everything paid so far was refunded");
});

test("an unpaid item has nothing to refund", async () => {
  const cart = await paidCart("unpaid@example.com", { confirm: false });
  rejectsWith(() => refunds.recordRequestRefund({ requestId: cart.requestA, amount: 100, reason: "x" }), "NOTHING_TO_REFUND");
  rejectsWith(() => refunds.recordInvoiceRefund({ invoiceId: cart.invoice, amount: 100, reason: "x" }), "NOTHING_TO_REFUND");
});

test("invalid amounts, missing reasons and unknown records are refused", async () => {
  const cart = await paidCart("invalid@example.com");
  for (const amount of [0, -1, 1.5, "100", null, Number.MAX_SAFE_INTEGER + 1])
    rejectsWith(() => refunds.recordRequestRefund({ requestId: cart.requestA, amount, reason: "x" }), "INVALID_AMOUNT");
  for (const reason of [undefined, "", "   ", 42, "x".repeat(501)])
    rejectsWith(() => refunds.recordRequestRefund({ requestId: cart.requestA, amount: 100, reason }), "INVALID_REASON");
  rejectsWith(() => refunds.recordRequestRefund({ requestId: 999999, amount: 100, reason: "x" }), "NOT_FOUND");
  rejectsWith(() => refunds.recordInvoiceRefund({ invoiceId: 999999, amount: 100, reason: "x" }), "NOT_FOUND");
  rejectsWith(() => refunds.reverseRequestRefund({ refundId: 999999 }), "NOT_FOUND");
  rejectsWith(() => refunds.reverseInvoiceRefund({ refundId: 999999 }), "NOT_FOUND");
  assert.equal(refunds.requestRefundSummary(cart.requestA).refunded, 0);
});

test("standalone hosting invoice refunds are independent and leave the invoice and cart untouched", async () => {
  const cart = await paidCart("invoice@example.com");
  const before = snapshot(cart);
  assert.equal(refunds.invoiceRefundSummary(cart.invoice).paid, 3000);
  const a = refunds.recordInvoiceRefund({ invoiceId: cart.invoice, amount: 1000, reason: "partial", actorId: admin });
  const b = refunds.recordInvoiceRefund({ invoiceId: cart.invoice, amount: 2000, reason: "rest", actorId: admin });
  assert.deepEqual(b.totals, { paid: 3000, refunded: 3000, refundable: 0 });
  rejectsWith(() => refunds.recordInvoiceRefund({ invoiceId: cart.invoice, amount: 1, reason: "x" }), "NOTHING_TO_REFUND");
  assert.deepEqual(snapshot(cart), before, "invoice status, both websites, cart and payments unchanged");
  assert.equal(refunds.listInvoiceRefunds(cart.invoice).length, 2);

  rejectsWith(() => refunds.reverseInvoiceRefund({ refundId: a.refund.id }), "NOT_LATEST_REFUND");
  assert.equal(refunds.reverseInvoiceRefund({ refundId: b.refund.id, actorId: admin }).totals.refundable, 2000);
  rejectsWith(() => refunds.reverseInvoiceRefund({ refundId: b.refund.id }), "ALREADY_REVERSED");
  assert.ok(one("SELECT 1 FROM audit_logs WHERE action = 'invoice.refund.reverse' AND entity_id = ?", String(cart.invoice)));
});

test("the customer is emailed only when staff ask for it", async () => {
  const cart = await paidCart("notify@example.com");
  const refundMails = () => count("email_logs WHERE template = 'orderRefund' AND to_email = 'notify@example.com'");
  refunds.recordRequestRefund({ requestId: cart.requestA, amount: 1000, reason: "quiet" });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(refundMails(), 0);
  refunds.recordRequestRefund({ requestId: cart.requestA, amount: 1000, reason: "tell them", notifyCustomer: true });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(refundMails(), 1);
  const mail = one("SELECT * FROM email_logs WHERE template = 'orderRefund' AND to_email = 'notify@example.com'");
  assert.match(mail.text_body, /Partial refund processed|partial refund/i);
  assert.match(mail.text_body, /tell them/);
});
