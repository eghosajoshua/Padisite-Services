/**
 * Stage E3b – Flutterwave webhook on the SINGLE-request and SINGLE-invoice paths (brief section 10).
 * The cart path is covered in business-rules.test.js; the same controller also routes to `reconcile` and
 * `reconcileInvoicePayment`, which had no tests. Provider API is mocked; everything else is real.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-webhook-single-test-"));
process.env.SESSION_SECRET = "webhook-single-test-session-secret-123456";
process.env.SETTINGS_ENCRYPTION_KEY = "webhook-single-test-encryption-key-123456";
process.env.PADISITE_DATABASE_PATH = path.join(testDir, "test.sqlite");

const [{ db }, { initializeSchema }, { webhooksController }, { settingsRepo }, { getDevelopmentRequestDetail }] = await Promise.all([
  import("../src/db/connection.js"),
  import("../src/db/initialize.js"),
  import("../src/controllers/webhooks.controller.js"),
  import("../src/repositories/settings.repo.js"),
  import("../src/services/order.service.js"),
]);
initializeSchema();

const HASH = "single-webhook-hash";
let providerSays = { status: "pending" };
let verifyCalls = 0;
const realFetch = globalThis.fetch;
before(() => {
  globalThis.fetch = async (url) => {
    if (String(url).includes("verify_by_reference")) {
      verifyCalls += 1;
      if (providerSays === "down") throw new Error("network down");
      return { ok: true, json: async () => providerSays };
    }
    throw new Error(`unexpected network call in test: ${url}`);
  };
  settingsRepo.set("flutterwave_live_secret_key", "test-secret", { secret: true });
  settingsRepo.set("flutterwave_live_webhook_hash", HASH, { secret: true });
  settingsRepo.set("flutterwave_enabled", "1");
});
after(() => {
  globalThis.fetch = realFetch;
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

const insert = (sql, ...v) => Number(db.prepare(sql).run(...v).lastInsertRowid);
const one = (sql, ...v) => db.prepare(sql).get(...v);
const all = (sql, ...v) => db.prepare(sql).all(...v);
const emails = (template) => one("SELECT COUNT(*) AS n FROM email_logs WHERE template = ?", template).n;

async function call(req) {
  let body;
  let status = 200;
  const res = { status(c) { status = c; return this; }, set() {}, json(v) { body = v; } };
  await webhooksController.flutterwave({ get: () => undefined, ...req }, res);
  return { status, body };
}
let eventSeq = 70000;
const fresh = () => (eventSeq += 1);
const hook = (txRef, { hash = HASH, id = fresh(), status = "successful", event = "charge.completed" } = {}) =>
  call({ body: { event, data: { id, status, tx_ref: txRef } }, get: (n) => (n.toLowerCase() === "verif-hash" ? (hash ?? undefined) : undefined) });
const remembered = (id) => all("SELECT event_key FROM webhook_events WHERE event_key LIKE ?", `${id}:%`).length;

// The provider's answer for a payment, charged in USD so amounts are plain cents.
const says = (txRef, id, over = {}) => ({
  status: "success",
  data: { id, status: "successful", tx_ref: txRef, currency: "USD", amount: 0, ...over },
});

let seq = 0;
/** A website request awaiting payment with one pending card payment of `amount` (cents). */
function seedRequest({ total = 20000, amount = total, stage = "full", plan = "full", email = "single-req@example.com" } = {}) {
  seq += 1;
  const id = insert(
    `INSERT INTO development_requests (reference, source, name, email, project_name, currency, subtotal, total, status, payment_plan, deposit_amount)
     VALUES (?, 'website', 'Buyer', ?, 'Site', 'USD', ?, ?, 'awaiting_payment', ?, ?)`,
    `WS-R-${seq}`, email, total, total, plan, plan === "split" ? amount : null,
  );
  const txRef = `ws-req-tx-${seq}`;
  const pay = insert(
    `INSERT INTO payments (request_id, payment_stage, provider, tx_ref, status, amount_expected, currency, charged_amount, charged_currency)
     VALUES (?, ?, 'flutterwave', ?, 'pending', ?, 'USD', ?, 'USD')`,
    id, stage, txRef, amount, amount,
  );
  return { id, pay, txRef, amount };
}
function seedInvoice({ amount = 3000, email = "single-inv@example.com" } = {}) {
  seq += 1;
  const id = insert(
    "INSERT INTO invoices (reference, name, email, amount, currency, status) VALUES (?, 'Buyer', ?, ?, 'USD', 'awaiting_payment')",
    `WS-I-${seq}`, email, amount,
  );
  const txRef = `ws-inv-tx-${seq}`;
  const pay = insert(
    `INSERT INTO invoice_payments (invoice_id, provider, tx_ref, status, amount_expected, currency, charged_amount, charged_currency)
     VALUES (?, 'flutterwave', ?, 'pending', ?, 'USD', ?, 'USD')`,
    id, txRef, amount, amount,
  );
  return { id, pay, txRef, amount };
}
const reqState = (s) => ({
  payment: one("SELECT status, flag FROM payments WHERE id = ?", s.pay),
  request: one("SELECT status FROM development_requests WHERE id = ?", s.id).status,
});
const invState = (s) => ({
  payment: one("SELECT status, flag FROM invoice_payments WHERE id = ?", s.pay),
  invoice: one("SELECT status FROM invoices WHERE id = ?", s.id).status,
});

const KINDS = [
  ["single request", seedRequest, reqState, "payments", (s) => s.request, "awaiting_payment"],
  ["single invoice", seedInvoice, invState, "invoice_payments", (s) => s.invoice, "awaiting_payment"],
];

for (const [kind, seed, state, , top] of KINDS) {
  test(`${kind}: a wrong or missing signature is refused, never reaches the provider, changes nothing`, async () => {
    const s = seed();
    verifyCalls = 0;
    const before = state(s);
    for (const hash of ["forged", null, ""]) {
      await assert.rejects(hook(s.txRef, { hash }), (e) => e.status === 401 && e.code === "BAD_SIGNATURE");
    }
    assert.equal(verifyCalls, 0);
    assert.deepEqual(state(s), before);
  });

  test(`${kind}: a signed webhook claiming success is not trusted when the provider says the payment failed`, async () => {
    const s = seed();
    const id = fresh();
    providerSays = says(s.txRef, id, { status: "failed", amount: s.amount / 100 });
    verifyCalls = 0;
    const res = await hook(s.txRef, { id, status: "successful" }); // the BODY lies
    assert.equal(verifyCalls, 1, "the provider API was consulted");
    assert.deepEqual(res.body, { ok: true });
    const st = state(s);
    assert.equal(st.payment.status, "failed");
    assert.notEqual(top(st), "paid");
    assert.equal(remembered(id), 1, "a conclusive result is remembered");
  });

  test(`${kind}: a verified payment is fulfilled once; duplicates and replays under a new event key do nothing more`, async () => {
    const s = seed();
    const id = fresh();
    providerSays = says(s.txRef, id, { amount: s.amount / 100 });
    const first = await hook(s.txRef, { id });
    assert.deepEqual(first.body, { ok: true });
    const done = state(s);
    assert.equal(done.payment.status, "confirmed");
    const snapshot = JSON.stringify({ done, rows: one("SELECT COUNT(*) AS n FROM email_logs").n });

    verifyCalls = 0;
    assert.equal((await hook(s.txRef, { id })).body.duplicate, true, "same event");
    assert.equal(verifyCalls, 0, "a duplicate does no provider work");
    await hook(s.txRef, { event: "charge.completed.retry" }); // new key, same transaction
    assert.equal(
      JSON.stringify({ done: state(s), rows: one("SELECT COUNT(*) AS n FROM email_logs").n }),
      snapshot,
      "nothing changed, no extra email",
    );
    assert.equal(
      one(`SELECT COUNT(*) AS n FROM ${kind === "single request" ? "payments" : "invoice_payments"} WHERE tx_ref = ? AND status = 'confirmed'`, s.txRef).n,
      1,
    );
  });

  test(`${kind}: an underpayment is held for review (202, flagged, not fulfilled, not remembered) and a correct redelivery then succeeds`, async () => {
    const s = seed();
    const id = fresh();
    providerSays = says(s.txRef, id, { amount: s.amount / 100 - 1 });
    const first = await hook(s.txRef, { id });
    assert.equal(first.status, 202);
    const held = state(s);
    assert.equal(held.payment.flag, "amount_mismatch");
    assert.notEqual(held.payment.status, "confirmed");
    assert.equal(top(held), "awaiting_payment");
    assert.equal(remembered(id), 0, "inconclusive: not remembered");

    providerSays = says(s.txRef, id, { amount: s.amount / 100 }); // the customer topped up / provider corrected
    assert.deepEqual((await hook(s.txRef, { id })).body, { ok: true });
    assert.equal(state(s).payment.status, "confirmed");
    assert.equal(remembered(id), 1);
  });

  test(`${kind}: a wrong currency is treated as a mismatch, not as payment`, async () => {
    const s = seed();
    providerSays = says(s.txRef, fresh(), { currency: "NGN", amount: s.amount / 100 + 1_000_000 });
    const res = await hook(s.txRef);
    assert.equal(res.status, 202);
    assert.notEqual(state(s).payment.status, "confirmed");
    assert.equal(state(s).payment.flag, "amount_mismatch");
  });

  test(`${kind}: an unreachable provider gives a 5xx so Flutterwave retries, and nothing is remembered or changed`, async () => {
    const s = seed();
    const id = fresh();
    providerSays = "down";
    await assert.rejects(hook(s.txRef, { id }));
    assert.equal(remembered(id), 0);
    assert.notEqual(state(s).payment.status, "confirmed");
    providerSays = says(s.txRef, id, { amount: s.amount / 100 });
    await hook(s.txRef, { id });
    assert.equal(state(s).payment.status, "confirmed", "the retry is processed");
  });
}

test("an unknown tx_ref, or a body without one, is acknowledged and ignored with no provider call", async () => {
  verifyCalls = 0;
  assert.deepEqual((await hook("no-such-ref")).body, { ok: true, ignored: true });
  assert.deepEqual((await call({ body: { data: {} }, get: () => HASH })).body, { ok: true, ignored: true });
  assert.equal(verifyCalls, 0);
});

test("single request: a deposit pays only the deposit; the balance stays outstanding on that request", async () => {
  const s = seedRequest({ total: 20000, amount: 6000, stage: "initial", plan: "split" });
  providerSays = says(s.txRef, fresh(), { amount: 60 });
  await hook(s.txRef);
  assert.equal(one("SELECT COALESCE(SUM(amount_expected),0) AS n FROM payments WHERE request_id = ? AND status = 'confirmed'", s.id).n, 6000);
  const order = getDevelopmentRequestDetail(s.id);
  assert.equal(order.paid_amount, 6000);
  assert.equal(order.balance_due, 14000);
  assert.equal(one("SELECT customer_access FROM development_requests WHERE id = ?", s.id).customer_access, 1, "work can start after the deposit");
});

test("single request: money arriving for a request cancelled meanwhile is recorded and flagged, the request is not revived", async () => {
  const s = seedRequest();
  db.prepare("UPDATE development_requests SET status = 'cancelled' WHERE id = ?").run(s.id);
  providerSays = says(s.txRef, fresh(), { amount: s.amount / 100 });
  await hook(s.txRef);
  assert.equal(one("SELECT status FROM development_requests WHERE id = ?", s.id).status, "cancelled");
  const p = one("SELECT status, flag FROM payments WHERE id = ?", s.pay);
  assert.equal(p.status, "confirmed");
  assert.equal(p.flag, "paid_after_cancelled");
});

test("single invoice: a late 'failed' webhook cannot undo an invoice that is already paid", async () => {
  const s = seedInvoice();
  providerSays = says(s.txRef, fresh(), { amount: s.amount / 100 });
  await hook(s.txRef);
  assert.equal(invState(s).invoice, "paid");
  providerSays = says(s.txRef, fresh(), { status: "failed", amount: s.amount / 100 });
  await hook(s.txRef);
  const st = invState(s);
  assert.equal(st.invoice, "paid");
  assert.equal(st.payment.status, "confirmed");
});

test("single invoice: the paid-invoice email is sent exactly once across duplicate and replayed webhooks", async () => {
  const s = seedInvoice({ email: "one-invoice-mail@example.com" });
  const id = fresh();
  providerSays = says(s.txRef, id, { amount: s.amount / 100 });
  await hook(s.txRef, { id });
  await hook(s.txRef, { id });
  await hook(s.txRef, { event: "replay" });
  assert.equal(one("SELECT COUNT(*) AS n FROM email_logs WHERE to_email = 'one-invoice-mail@example.com' AND template = 'invoicePaid'").n, 1);
});
