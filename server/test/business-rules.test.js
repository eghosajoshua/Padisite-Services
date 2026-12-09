/**
 * Business rules from the rewrite brief that had no direct test (stage A3):
 *   9.2  three websites in one cart -> one payment, three independent requests and balances
 *   9.7  coupon distribution is proportional and always adds up exactly
 *   10   Flutterwave webhooks: signature, server-side re-verification, amount check, idempotency
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-rules-test-"));
process.env.SESSION_SECRET = "rules-test-session-secret-0123456789abcdef";
process.env.SETTINGS_ENCRYPTION_KEY = "rules-test-encryption-key-0123456789abcdef";
process.env.PADISITE_DATABASE_PATH = path.join(testDir, "test.sqlite");

const [
  { db },
  { initializeSchema },
  { checkoutController },
  { webhooksController },
  { settingsRepo },
  { splitDiscount, decideCheckoutPayment },
  { getDevelopmentRequestDetail },
  { checkoutFromToken },
] = await Promise.all([
  import("../src/db/connection.js"),
  import("../src/db/initialize.js"),
  import("../src/controllers/checkout.controller.js"),
  import("../src/controllers/webhooks.controller.js"),
  import("../src/repositories/settings.repo.js"),
  import("../src/services/checkout.service.js"),
  import("../src/services/order.service.js"),
  import("../src/services/accessToken.service.js"),
]);
initializeSchema();

const insert = (sql, ...values) => Number(db.prepare(sql).run(...values).lastInsertRowid);
const one = (sql, ...values) => db.prepare(sql).get(...values);
const all = (sql, ...values) => db.prepare(sql).all(...values);
const count = (table) => one(`SELECT COUNT(*) AS n FROM ${table}`).n;

/** Calls a controller method with a minimal req/res pair. Errors thrown by the controller propagate. */
async function call(controller, method, req) {
  let body;
  let status = 200;
  const res = {
    status(code) { status = code; return this; },
    set() {},
    json(value) { body = value; },
  };
  await controller[method]({ user: null, query: {}, get: () => undefined, ...req }, res);
  return { status, body };
}

// Provider mocks ---------------------------------------------------------------------------------
const WEBHOOK_HASH = "rules-test-webhook-hash";
/** What the fake Flutterwave "verify" endpoint answers; tests change it per scenario. */
let flutterwaveSays = { status: "pending" };
let verifyCalls = 0;
const realFetch = globalThis.fetch;

before(() => {
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.includes("api.flutterwave.com/v3/payments"))
      return { ok: true, json: async () => ({ status: "success", data: { link: "https://pay.example/checkout" } }) };
    if (target.includes("verify_by_reference")) {
      verifyCalls += 1;
      return { ok: true, json: async () => flutterwaveSays };
    }
    if (target.includes("fawazahmed0") || target.includes("currency-api"))
      return { ok: true, json: async () => ({ date: "2026-01-01", usd: { usdt: 1 } }) };
    throw new Error(`unexpected network call in test: ${target}`);
  };
  settingsRepo.set("flutterwave_live_secret_key", "test-secret", { secret: true });
  settingsRepo.set("flutterwave_live_webhook_hash", WEBHOOK_HASH, { secret: true });
  settingsRepo.set("flutterwave_enabled", "1");
  settingsRepo.set("crypto_enabled", "1");
  settingsRepo.set("crypto_wallets", JSON.stringify([{ currency: "USDT", network: "TRC20", address: "TRulesWallet" }]));
});
after(() => {
  globalThis.fetch = realFetch;
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

// Catalogue --------------------------------------------------------------------------------------
const site = (name, price) =>
  insert(
    "INSERT INTO templates (name, slug, status, hosted_setup_price) VALUES (?, ?, 'published', ?)",
    name,
    name.toLowerCase().replace(/\s+/g, "-"),
    price,
  );
const siteA = site("Rule Site A", 20000);
const siteB = site("Rule Site B", 10000);
const hostingPlan = insert("INSERT INTO hosting_plans (name, price, period_days) VALUES ('Rule hosting', 3000, 30)");
const domainPlan = insert("INSERT INTO domain_plans (tld, price) VALUES ('.rule', 2000)");
const website = (templateId) => ({ templateId, hostingPlanId: null, domainPlanId: null, ownDomain: true, instructions: null });

// 9.7 Discount distribution ------------------------------------------------------------------------
const line = (lineTotal) => ({ lineTotal });
const quoteOf = (totals, discountTotal) => ({
  lines: totals.map(line),
  subtotal: totals.reduce((a, b) => a + b, 0),
  discountTotal,
});

test("9.7 an uneven discount is split proportionally and adds up exactly", () => {
  // 10,000 / 3 does not divide: three equal lines must still total exactly 10,000, earliest lines first.
  const equal = splitDiscount(quoteOf([30000, 30000, 30000], 10000));
  assert.deepEqual(equal.map((l) => l.discountTotal), [3334, 3333, 3333]);

  // Proportional: a line twice as expensive gets twice the discount.
  const prop = splitDiscount(quoteOf([20000, 10000], 3000));
  assert.deepEqual(prop.map((l) => l.discountTotal), [2000, 1000]);
  assert.deepEqual(prop.map((l) => l.total), [18000, 9000]);
});

test("9.7 discounts always sum to the original amount and never make an item free or negative", () => {
  // Deterministic pseudo-random cases (no flaky randomness in CI).
  let seed = 12345;
  const rand = (max) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return 1 + (seed % max);
  };
  for (let run = 0; run < 500; run += 1) {
    const totals = Array.from({ length: rand(6) }, () => rand(500000));
    const subtotal = totals.reduce((a, b) => a + b, 0);
    const discount = Math.min(rand(subtotal), subtotal - totals.length); // leave >= 1 unit per line
    if (discount < 0) continue;
    const parts = splitDiscount(quoteOf(totals, discount));
    assert.equal(parts.reduce((s, l) => s + l.discountTotal, 0), discount, `run ${run}: ${totals} - ${discount}`);
    for (const [i, part] of parts.entries()) {
      assert.ok(Number.isInteger(part.discountTotal) && part.discountTotal >= 0, "whole, non-negative");
      assert.ok(part.total >= 1, "no item becomes free");
      assert.equal(part.total, totals[i] - part.discountTotal);
    }
  }
});

test("9.7 a discount that cannot be split across the cart is refused, not silently reduced", () => {
  // Two lines of 100 each can absorb at most 198 (one unit stays on each line).
  assert.throws(() => splitDiscount(quoteOf([100, 100], 200)), (e) => e.code === "COUPON_INVALID");
  assert.equal(splitDiscount(quoteOf([100, 100], 198)).reduce((s, l) => s + l.discountTotal, 0), 198);
});

// 9.2 Three websites, one payment -----------------------------------------------------------------
test("9.2 three websites paid together become three independent requests with their own balances", async () => {
  const { body } = await call(checkoutController, "pay", {
    body: {
      items: [website(siteA), website(siteB), website(siteA)], // the same website twice is allowed
      email: "three-sites@example.com",
      phone: null,
      provider: "manual_crypto",
      paymentType: "deposit",
    },
  });
  await call(checkoutController, "cryptoStart", { body: { token: body.accessToken, payCurrency: "usdt", payNetwork: "TRC20" } });
  const checkout = checkoutFromToken(body.accessToken);
  const group = one("SELECT * FROM checkout_payments WHERE checkout_id = ?", checkout.id);
  await call(checkoutController, "cryptoSubmitted", { body: { token: body.accessToken } }); // "I have paid"

  assert.equal(count("checkout_payments"), 1, "one payment transaction");
  const items = all("SELECT * FROM checkout_items WHERE checkout_id = ? ORDER BY id", checkout.id);
  assert.equal(items.length, 3);
  const requestIds = items.map((i) => i.request_id);
  assert.equal(new Set(requestIds).size, 3, "three distinct development requests");
  const requests = requestIds.map((id) => one("SELECT * FROM development_requests WHERE id = ?", id));
  assert.equal(new Set(requests.map((r) => r.reference)).size, 3, "three distinct references");

  await decideCheckoutPayment(group.id, { status: "confirmed", reviewerId: 1, reason: "received" });

  // Each website holds only its own deposit and owes only its own remainder: 30% of 20,000 / 10,000 / 20,000.
  const detail = requestIds.map((id) => getDevelopmentRequestDetail(id));
  assert.deepEqual(detail.map((d) => d.total), [20000, 10000, 20000]);
  assert.deepEqual(detail.map((d) => d.paid_amount), [6000, 3000, 6000]);
  assert.deepEqual(detail.map((d) => d.balance_due), [14000, 7000, 14000]);
  assert.ok(detail.every((d) => d.initial_payment_confirmed && !d.final_payment_confirmed));

  // Independence: changing one request's state must not touch the others.
  db.prepare("UPDATE development_requests SET status = 'cancelled' WHERE id = ?").run(requestIds[1]);
  assert.deepEqual(
    requestIds.map((id) => one("SELECT status FROM development_requests WHERE id = ?", id).status),
    ["in_progress", "cancelled", "in_progress"],
  );
  assert.equal(one("SELECT status FROM checkouts WHERE id = ?", checkout.id).status, "paid", "the one payment stays paid");
});

// 9.3 / 9.4 Every standalone hosting plan and domain gets its own invoice ---------------------------
test("9.3/9.4 two standalone hosting plans and two domains in one cart become four separate invoices", async () => {
  const { body } = await call(checkoutController, "pay", {
    body: {
      items: [{ hostingPlanId: hostingPlan }, { hostingPlanId: hostingPlan }, { domainPlanId: domainPlan }, { domainPlanId: domainPlan }],
      email: "invoices4@example.com", phone: null, provider: "manual_crypto", paymentType: "deposit", // deposit is ignored for these
    },
  });
  const checkout = checkoutFromToken(body.accessToken);
  assert.equal(all("SELECT 1 FROM checkout_items WHERE checkout_id = ? AND request_id IS NOT NULL", checkout.id).length, 0, "no development request");
  const items = all("SELECT * FROM checkout_items WHERE checkout_id = ? ORDER BY id", checkout.id);
  const invoiceIds = items.map((i) => i.invoice_id);
  assert.equal(new Set(invoiceIds).size, 4, "four distinct invoices");
  assert.deepEqual(items.map((i) => i.payment_stage), ["full", "full", "full", "full"], "paid in full, never as a deposit");
  const invoices = invoiceIds.map((id) => one("SELECT * FROM invoices WHERE id = ?", id));
  assert.equal(new Set(invoices.map((i) => i.reference)).size, 4);
  assert.deepEqual(invoices.map((i) => i.amount), [3000, 3000, 2000, 2000]);
});

// 10 Flutterwave webhooks --------------------------------------------------------------------------
/** Starts a card cart through the real quote -> pay flow, returning the stored payment group. */
async function startCardCart(email) {
  const cart = { items: [website(siteB), { hostingPlanId: hostingPlan }, { domainPlanId: domainPlan }], email, phone: null, provider: "flutterwave", paymentType: "deposit" };
  const { body: priced } = await call(checkoutController, "quote", { body: cart });
  assert.ok(priced.fxQuote?.token ?? priced.fxQuote?.fxQuoteToken, "a signed FX quote is returned for card payments");
  const fxQuoteToken = priced.fxQuote.token ?? priced.fxQuote.fxQuoteToken;
  const { body } = await call(checkoutController, "pay", { body: { ...cart, fxQuoteToken } });
  const checkout = checkoutFromToken(body.accessToken);
  const group = one("SELECT * FROM checkout_payments WHERE checkout_id = ?", checkout.id);
  return { checkout, group };
}
const successful = (group, over = {}) => ({
  status: "success",
  data: {
    id: 50000 + group.id, // provider transaction ids are unique per transaction
    status: "successful",
    tx_ref: group.tx_ref,
    currency: group.charged_currency,
    amount: group.charged_amount / 100,
    ...over,
  },
});
let nextEventId = 9000;
const freshId = () => (nextEventId += 1);
const webhook = (group, { hash = WEBHOOK_HASH, id = freshId(), status = "successful", event = "charge.completed" } = {}) =>
  call(webhooksController, "flutterwave", {
    body: { event, data: { id, status, tx_ref: group.tx_ref } },
    get: (name) => (name.toLowerCase() === "verif-hash" ? hash : undefined),
  });
const cartState = (checkoutId) => ({
  checkout: one("SELECT status FROM checkouts WHERE id = ?", checkoutId).status,
  requests: all("SELECT r.status FROM development_requests r JOIN checkout_items i ON i.request_id = r.id WHERE i.checkout_id = ?", checkoutId).map((r) => r.status),
  invoices: all("SELECT v.status FROM invoices v JOIN checkout_items i ON i.invoice_id = v.id WHERE i.checkout_id = ?", checkoutId).map((r) => r.status),
});

test("10 a webhook with a wrong signature changes nothing and never calls the provider", async () => {
  const { checkout, group } = await startCardCart("sig@example.com");
  const before = cartState(checkout.id);
  verifyCalls = 0;
  await assert.rejects(webhook(group, { hash: "forged" }), (e) => e.code === "BAD_SIGNATURE" && e.status === 401);
  assert.equal(verifyCalls, 0);
  assert.deepEqual(cartState(checkout.id), before);
});

test("10 a signed webhook claiming success is NOT trusted when the provider's API says otherwise", async () => {
  const { checkout, group } = await startCardCart("forged@example.com");
  flutterwaveSays = { status: "success", data: { id: 50000 + group.id, status: "failed", tx_ref: group.tx_ref, currency: group.charged_currency, amount: group.charged_amount / 100 } };
  verifyCalls = 0;
  await webhook(group); // body says "successful"; verification says "failed"
  assert.equal(verifyCalls, 1, "the provider's API was consulted");
  assert.equal(one("SELECT status FROM checkouts WHERE id = ?", checkout.id).status, "failed");
  assert.notEqual(one("SELECT status FROM checkouts WHERE id = ?", checkout.id).status, "paid");
  assert.equal(all("SELECT 1 FROM development_requests r JOIN checkout_items i ON i.request_id = r.id WHERE i.checkout_id = ? AND r.customer_access = 1", checkout.id).length, 0);
});

test("10 an underpayment stays pending and fulfils nothing", async () => {
  const { checkout, group } = await startCardCart("underpaid@example.com");
  flutterwaveSays = successful(group, { amount: group.charged_amount / 100 - 1 });
  verifyCalls = 0;
  await webhook(group);
  assert.equal(verifyCalls, 1, "the provider's API was consulted");
  assert.equal(one("SELECT flag FROM checkout_payments WHERE id = ?", group.id).flag, "amount_mismatch");
  assert.equal(one("SELECT status FROM checkouts WHERE id = ?", checkout.id).status, "awaiting_payment");
  assert.deepEqual(cartState(checkout.id).invoices, ["awaiting_payment", "awaiting_payment"]);
});

test("10 a verified payment settles every item once; repeated and replayed webhooks do nothing more", async () => {
  const { checkout, group } = await startCardCart("paid@example.com");
  flutterwaveSays = successful(group);
  const emailsBefore = count("email_logs");

  const eventId = freshId();
  const first = await webhook(group, { id: eventId });
  assert.equal(first.body.ok, true);
  const settled = cartState(checkout.id);
  assert.equal(settled.checkout, "paid");
  assert.deepEqual(settled.requests, ["in_progress"]);
  assert.deepEqual(settled.invoices, ["paid", "paid"]);
  const snapshot = {
    requests: count("development_requests"),
    invoices: count("invoices"),
    confirmed: count("payments") + count("invoice_payments"),
    hosting: count("hosting_subscriptions"),
    domains: count("domain_subscriptions"),
    emails: count("email_logs"),
  };
  const sent = all("SELECT template FROM email_logs WHERE id > ? ORDER BY id", emailsBefore).map((e) => e.template);
  assert.equal(sent.filter((t) => t === "checkoutPaid").length, 1, "exactly one combined confirmation");
  for (const unwanted of ["orderPaid", "orderDepositReceived", "invoicePaid", "hostingOrdered", "setupOrdered"])
    assert.ok(!sent.includes(unwanted), `no separate ${unwanted} email`);

  // Exact duplicate delivery.
  const duplicate = await webhook(group, { id: eventId });
  assert.equal(duplicate.body.duplicate, true);
  // Provider retries under a different event id / name for the same transaction.
  await webhook(group, { event: "charge.completed.retry" });

  assert.deepEqual(cartState(checkout.id), settled);
  assert.deepEqual(
    {
      requests: count("development_requests"),
      invoices: count("invoices"),
      confirmed: count("payments") + count("invoice_payments"),
      hosting: count("hosting_subscriptions"),
      domains: count("domain_subscriptions"),
      emails: count("email_logs"),
    },
    snapshot,
    "no extra requests, invoices, subscriptions or emails",
  );
});

test("10 an unknown transaction reference is acknowledged and ignored", async () => {
  verifyCalls = 0;
  const { body } = await webhook({ tx_ref: "does-not-exist" });
  assert.deepEqual(body, { ok: true, ignored: true });
  assert.equal(verifyCalls, 0);
});

// BUG-3 (found in A3, fixed in E2): an event is only remembered once the payment is settled, so a redelivery
// of the SAME event after an inconclusive verification (provider API error / not verifiable yet) is processed.
const eventsFor = (eventId) =>
  all("SELECT event_key FROM webhook_events WHERE provider = 'flutterwave' AND event_key LIKE ?", `${eventId}:%`);

test("BUG-3: redelivering an event that could not be verified the first time is still processed", async () => {
  const { checkout, group } = await startCardCart("retry@example.com");
  const eventId = freshId();
  flutterwaveSays = { status: "error" }; // provider API unavailable -> verification inconclusive
  const first = await webhook(group, { id: eventId });
  assert.equal(first.status, 202, "inconclusive verification is acknowledged as pending");
  assert.deepEqual(first.body, { ok: true, pending: true });
  assert.equal(eventsFor(eventId).length, 0, "an inconclusive event is not remembered");
  flutterwaveSays = successful(group); // provider recovers; Flutterwave redelivers the same event
  const second = await webhook(group, { id: eventId });
  assert.deepEqual(second.body, { ok: true });
  assert.equal(one("SELECT status FROM checkouts WHERE id = ?", checkout.id).status, "paid");
  assert.equal(eventsFor(eventId).length, 1, "the event is remembered once the payment is settled");
  // A third delivery is now a true duplicate.
  assert.equal((await webhook(group, { id: eventId })).body.duplicate, true);
});

test("BUG-3: an underpaid (held) payment is not remembered, and a later redelivery cannot double-fulfil", async () => {
  const { checkout, group } = await startCardCart("held@example.com");
  const eventId = freshId();
  flutterwaveSays = successful(group, { amount: group.charged_amount / 100 - 1 });
  const first = await webhook(group, { id: eventId });
  assert.equal(first.status, 202);
  assert.equal(eventsFor(eventId).length, 0);
  const requestsBefore = count("development_requests");
  const invoicesBefore = count("invoices");
  await webhook(group, { id: eventId }); // provider still reports the short amount
  assert.equal(one("SELECT status FROM checkouts WHERE id = ?", checkout.id).status, "awaiting_payment");
  assert.equal(count("development_requests"), requestsBefore, "no new requests");
  assert.equal(count("invoices"), invoicesBefore, "no new invoices");
});

test("BUG-3: a payment the provider reports as failed is remembered (conclusive result)", async () => {
  const { group } = await startCardCart("failed-remembered@example.com");
  const eventId = freshId();
  flutterwaveSays = { status: "success", data: { id: 60000 + group.id, status: "failed", tx_ref: group.tx_ref, currency: group.charged_currency, amount: group.charged_amount / 100 } };
  const first = await webhook(group, { id: eventId });
  assert.deepEqual(first.body, { ok: true });
  assert.equal(eventsFor(eventId).length, 1);
  assert.equal((await webhook(group, { id: eventId })).body.duplicate, true);
});

// 9.9 The combined confirmation lists every purchased item, what was paid and what is still owed.
async function confirmationFor(email) {
  const { body } = await call(checkoutController, "pay", {
    body: {
      items: [
        { templateId: siteA, hostingPlanId, domainPlanId, ownDomain: false, instructions: null }, // website + add-ons
        { hostingPlanId },   // standalone hosting
        { domainPlanId },    // standalone domain
      ],
      email, phone: null, provider: "manual_crypto", paymentType: "deposit",
    },
  });
  await call(checkoutController, "cryptoStart", { body: { token: body.accessToken, payCurrency: "usdt", payNetwork: "TRC20" } });
  const checkout = checkoutFromToken(body.accessToken);
  const group = one("SELECT * FROM checkout_payments WHERE checkout_id = ?", checkout.id);
  await call(checkoutController, "cryptoSubmitted", { body: { token: body.accessToken } });
  await decideCheckoutPayment(group.id, { status: "confirmed", reviewerId: 1, reason: "received" });
  return one("SELECT * FROM email_logs WHERE to_email = ? AND template = 'checkoutPaid'", email);
}
const hostingPlanId = hostingPlan;
const domainPlanId = domainPlan;

test("9.9 the combined email names the websites, standalone hosting and domains, amounts paid and balances", async () => {
  const mail = await confirmationFor("email-content@example.com");
  const text = mail.text_body;
  assert.match(text, /Rule Site A/, "the website");
  assert.match(text, /Rule hosting/, "the standalone hosting");
  assert.match(text, /\.rule/, "the standalone domain");
  // Website 25,000 -> 30% deposit 7,500 paid, 17,500 outstanding; hosting 3,000 and domain 2,000 paid in full.
  assert.match(text, /balance .*175\.00 due after completion/, "the website's outstanding balance");
  assert.equal((text.match(/due after completion/g) ?? []).length, 1, "only the website has an outstanding balance");
  assert.match(mail.html_body, /Amount paid/);
});

// GAP-1 (found in A3, fixed in E2).
test("9.9 the combined email also lists the hosting and domain bought as add-ons of a website", async () => {
  const mail = await confirmationFor("email-addons@example.com");
  // The website line must mention its own add-ons (hosting plan + .rule domain), not only the standalone items.
  const websiteLine = mail.text_body.split("\n").find((l) => l.includes("Rule Site A")) ?? "";
  assert.match(websiteLine, /includes: Rule hosting, Domain registration \(\.rule\)/);
  assert.match(mail.html_body, /Includes: Rule hosting, Domain registration \(\.rule\)/);
  // Standalone hosting / domain lines carry no "includes" (they are their own invoices).
  const others = mail.text_body.split("\n").filter((l) => l.startsWith("- ") && !l.includes("Rule Site A"));
  assert.equal(others.length, 2);
  for (const line of others) assert.doesNotMatch(line, /includes:/);
});

test("9.9 the combined email shows the payment method and payment reference", async () => {
  const mail = await confirmationFor("email-payment@example.com");
  assert.match(mail.text_body, /Payment method: Cryptocurrency/);
  assert.match(mail.text_body, /Payment reference: \S+/);
  assert.match(mail.text_body, /Amount paid: /);
  assert.match(mail.html_body, /Payment method/);
});
