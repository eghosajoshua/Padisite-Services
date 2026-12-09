/**
 * Cart checkout: one payment for the whole cart, but every website becomes its own development request
 * and every standalone hosting/domain its own invoice. Add-ons chosen inside a website stay with it.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-cart-test-"));
process.env.SESSION_SECRET = "cart-test-session-secret-0123456789abcdef";
process.env.SETTINGS_ENCRYPTION_KEY = "cart-test-encryption-key-0123456789abcdef";
process.env.PADISITE_DATABASE_PATH = path.join(testDir, "test.sqlite");

const [
  { db },
  { initializeSchema },
  { checkoutController },
  { settingsRepo },
  { applyCheckoutPaymentUpdate, decideCheckoutPayment, expireStaleCheckouts },
  { checkoutFromToken },
] = await Promise.all([
  import("../src/db/connection.js"),
  import("../src/db/initialize.js"),
  import("../src/controllers/checkout.controller.js"),
  import("../src/repositories/settings.repo.js"),
  import("../src/services/checkout.service.js"),
  import("../src/services/accessToken.service.js"),
]);

initializeSchema();

// Crypto rates come from a public API; answer 1 USDT = 1 USD without touching the network.
const realFetch = globalThis.fetch;
before(() => {
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ date: "2026-01-01", usd: { usdt: 1 } }),
  });
  settingsRepo.set("crypto_enabled", "1");
  settingsRepo.set(
    "crypto_wallets",
    JSON.stringify([{ currency: "USDT", network: "TRC20", address: "TCartTestWallet" }]),
  );
});
after(() => {
  globalThis.fetch = realFetch;
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

/** Calls a controller method with a minimal req/res pair and returns what it sent. */
async function call(method, req) {
  let body;
  let status = 200;
  const res = {
    status(code) {
      status = code;
      return this;
    },
    set() {},
    json(value) {
      body = value;
    },
  };
  await method.call(checkoutController, { user: null, query: {}, ...req }, res);
  return { status, body };
}

const insert = (sql, ...values) => Number(db.prepare(sql).run(...values).lastInsertRowid);
const one = (sql, ...values) => db.prepare(sql).get(...values);
const all = (sql, ...values) => db.prepare(sql).all(...values);
const count = (table) => one(`SELECT COUNT(*) AS n FROM ${table}`).n;

// Catalogue ------------------------------------------------------------------------------------
const site = (name, price) =>
  insert(
    "INSERT INTO templates (name, slug, status, hosted_setup_price) VALUES (?, ?, 'published', ?)",
    name,
    name.toLowerCase().replace(/\s+/g, "-"),
    price,
  );
const siteA = site("Site A", 20000);
const siteB = site("Site B", 10000);
const hostingPlan = insert(
  "INSERT INTO hosting_plans (name, price, period_days) VALUES ('Cart hosting', 3000, 30)",
);
const domainPlan = insert("INSERT INTO domain_plans (tld, price) VALUES ('.cart', 2000)");
insert("INSERT INTO coupons (code, type, value, max_uses) VALUES ('SAVE', 'fixed', 5000, 5)");

const customer = { email: "cart-customer@example.com", phone: null };
const mixedCart = {
  items: [
    // website with hosting + domain add-ons: they stay inside this website's request
    { templateId: siteA, hostingPlanId: hostingPlan, domainPlanId: domainPlan, ownDomain: false, instructions: null },
    { templateId: siteB, hostingPlanId: null, domainPlanId: null, ownDomain: true, instructions: null },
    { hostingPlanId: hostingPlan }, // standalone hosting -> its own invoice
    { domainPlanId: domainPlan }, // standalone domain  -> its own invoice
  ],
  ...customer,
  provider: "manual_crypto",
  paymentType: "deposit",
  couponCode: "SAVE",
};

/** Creates a cart and starts its crypto payment; returns what the pages would use. */
async function startCrypto(cart) {
  const { body } = await call(checkoutController.pay, { body: cart });
  await call(checkoutController.cryptoStart, {
    body: { token: body.accessToken, payCurrency: "usdt", payNetwork: "TRC20" },
  });
  const checkout = checkoutFromToken(body.accessToken);
  return { ...body, checkout, group: one("SELECT * FROM checkout_payments WHERE checkout_id = ?", checkout.id) };
}

test("a mixed cart becomes separate requests and invoices behind ONE payment", async () => {
  const before = { requests: count("development_requests"), invoices: count("invoices") };
  const { checkout, group } = await startCrypto(mixedCart);

  assert.equal(count("development_requests") - before.requests, 2, "one request per website");
  assert.equal(count("invoices") - before.invoices, 2, "one invoice per standalone hosting/domain");
  assert.equal(count("checkouts"), 1);

  // 25,000 + 10,000 + 3,000 + 2,000 = 40,000 less the 5,000 coupon, split in proportion per item.
  assert.equal(checkout.subtotal, 40000);
  assert.equal(checkout.discount_total, 5000);
  assert.equal(checkout.total, 35000);
  const items = all("SELECT * FROM checkout_items WHERE checkout_id = ? ORDER BY id", checkout.id);
  assert.deepEqual(items.map((i) => i.amount), [21875, 8750, 2625, 1750]);
  // Websites pay a 30% deposit; hosting/domain invoices are paid in full.
  assert.deepEqual(items.map((i) => i.payment_amount), [6563, 2625, 2625, 1750]);
  assert.deepEqual(items.map((i) => i.payment_stage), ["initial", "initial", "full", "full"]);
  assert.equal(checkout.payment_amount, 13563);

  // The customer makes one transfer; each item holds its own share of it.
  assert.equal(count("checkout_payments"), 1);
  assert.equal(group.amount_expected, 13563);
  const shares = [
    ...all("SELECT amount_expected FROM payments WHERE checkout_payment_id = ?", group.id),
    ...all("SELECT amount_expected FROM invoice_payments WHERE checkout_payment_id = ?", group.id),
  ];
  assert.equal(shares.length, 4);
  assert.equal(shares.reduce((sum, s) => sum + s.amount_expected, 0), 13563);

  // Add-ons stayed inside the website request: no extra invoice was created for them.
  const siteARequest = one("SELECT * FROM development_requests WHERE id = ?", items[0].request_id);
  assert.match(siteARequest.items_json, /Cart hosting/);
  assert.match(siteARequest.items_json, /\.cart/);
});

test("approving the transfer settles every item on its own, with ONE email", async () => {
  const { checkout, group, accessToken } = await startCrypto({ ...mixedCart, couponCode: null });
  const emailsBefore = count("email_logs");

  await call(checkoutController.cryptoSubmitted, { body: { token: accessToken } });
  assert.equal(one("SELECT status FROM checkouts WHERE id = ?", checkout.id).status, "confirm_payment");
  assert.ok(
    all("SELECT status FROM invoices WHERE id IN (SELECT invoice_id FROM checkout_items WHERE checkout_id = ? AND invoice_id IS NOT NULL)", checkout.id)
      .every((i) => i.status === "confirm_payment"),
  );

  await decideCheckoutPayment(group.id, { status: "confirmed", reviewerId: 1, reason: "received" });

  const items = all("SELECT * FROM checkout_items WHERE checkout_id = ? ORDER BY id", checkout.id);
  const requests = items.filter((i) => i.request_id).map((i) => one("SELECT * FROM development_requests WHERE id = ?", i.request_id));
  const invoices = items.filter((i) => i.invoice_id).map((i) => one("SELECT * FROM invoices WHERE id = ?", i.invoice_id));

  // Websites: each is in progress with only ITS share paid (deposit), not the whole cart amount.
  for (const request of requests) {
    assert.equal(request.status, "in_progress");
    assert.equal(request.customer_access, 1);
    assert.equal(request.initial_payment_confirmed, 1);
    assert.equal(request.final_payment_confirmed, 0);
  }
  const paid = requests
    .map((r) => one("SELECT SUM(amount_expected) AS n FROM payments WHERE request_id = ? AND status = 'confirmed'", r.id).n)
    .sort((a, b) => a - b);
  assert.deepEqual(paid, [3000, 7500], "each website holds only its own 30% deposit share");

  // Invoices: each paid on its own.
  assert.ok(invoices.every((i) => i.status === "paid" && i.paid_at));
  // Hosting follows the plan's 30-day period, standalone domains exist before a name is chosen.
  const hostingInvoice = invoices.find((i) => i.hosting_plan_id);
  const hosting = one("SELECT * FROM hosting_subscriptions WHERE invoice_id = ?", hostingInvoice.id);
  const days = Math.round((Date.parse(hosting.expires_at) - Date.parse(hosting.starts_at)) / 86_400_000);
  assert.equal(days, 30);
  const domainInvoice = invoices.find((i) => i.domain_plan_id);
  const domain = one("SELECT * FROM domain_subscriptions WHERE invoice_id = ?", domainInvoice.id);
  assert.equal(domain.domain_name, null);
  assert.equal(domain.tld_snapshot, ".cart");
  // The website's own add-ons were provisioned against the website request.
  assert.equal(count("hosting_subscriptions"), 2);
  assert.equal(count("domain_subscriptions"), 2);

  // One customer account, one cart-level state, one combined email.
  assert.equal(one("SELECT COUNT(DISTINCT user_id) AS n FROM development_requests WHERE email = ?", customer.email).n, 1);
  assert.equal(one("SELECT status FROM checkouts WHERE id = ?", checkout.id).status, "paid");
  const sent = all("SELECT template FROM email_logs WHERE id > ? ORDER BY id", emailsBefore).map((e) => e.template);
  assert.equal(sent.filter((t) => t === "checkoutPaid").length, 1);
  for (const unwanted of ["orderPaid", "orderDepositReceived", "invoicePaid"])
    assert.ok(!sent.includes(unwanted), `no separate ${unwanted} email`);
});


test("the coupon is counted once per cart, and approval can be reversed and restored", async () => {
  const before = one("SELECT used_count AS n FROM coupons WHERE code = 'SAVE'").n;
  const { checkout, group, accessToken } = await startCrypto(mixedCart);
  await call(checkoutController.cryptoSubmitted, { body: { token: accessToken } });

  await decideCheckoutPayment(group.id, { status: "confirmed", reviewerId: 1, reason: "ok" });
  assert.equal(one("SELECT used_count AS n FROM coupons WHERE code = 'SAVE'").n, before + 1);

  // Reverse the approval: every item goes back, nothing stays provisioned for this cart.
  await decideCheckoutPayment(group.id, { status: "failed", reviewerId: 1, reason: "mistake" });
  const items = all("SELECT * FROM checkout_items WHERE checkout_id = ?", checkout.id);
  assert.equal(one("SELECT used_count AS n FROM coupons WHERE code = 'SAVE'").n, before);
  for (const item of items.filter((i) => i.request_id)) {
    const request = one("SELECT * FROM development_requests WHERE id = ?", item.request_id);
    assert.equal(request.customer_access, 0);
    assert.equal(request.status, "awaiting_payment");
    assert.equal(request.payment_confirmation_required, 0);
  }
  for (const item of items.filter((i) => i.invoice_id))
    assert.equal(one("SELECT status FROM invoices WHERE id = ?", item.invoice_id).status, "awaiting_payment");
  assert.equal(one("SELECT status FROM checkouts WHERE id = ?", checkout.id).status, "awaiting_payment");
  assert.equal(
    one("SELECT COUNT(*) AS n FROM hosting_subscriptions WHERE invoice_id IN (SELECT invoice_id FROM checkout_items WHERE checkout_id = ?)", checkout.id).n,
    0,
  );

  // Restore it: counted again, still only once.
  await decideCheckoutPayment(group.id, { status: "confirmed", reviewerId: 1, reason: "actually fine" });
  assert.equal(one("SELECT used_count AS n FROM coupons WHERE code = 'SAVE'").n, before + 1);
  assert.equal(one("SELECT status FROM checkouts WHERE id = ?", checkout.id).status, "paid");
});

test("a failed card/crypto payment fails the websites and reopens the invoices", async () => {
  const { checkout, group } = await startCrypto({ ...mixedCart, couponCode: null });
  await applyCheckoutPaymentUpdate(group.id, { status: "failed" });

  const items = all("SELECT * FROM checkout_items WHERE checkout_id = ?", checkout.id);
  for (const item of items.filter((i) => i.request_id))
    assert.equal(one("SELECT status FROM development_requests WHERE id = ?", item.request_id).status, "failed");
  for (const item of items.filter((i) => i.invoice_id))
    assert.equal(one("SELECT status FROM invoices WHERE id = ?", item.invoice_id).status, "awaiting_payment");
  assert.equal(one("SELECT status FROM checkouts WHERE id = ?", checkout.id).status, "failed");
  assert.ok(all("SELECT status FROM payments WHERE checkout_payment_id = ?", group.id).every((p) => p.status === "failed"));
});

test("a provider confirmation arriving twice settles the cart only once", async () => {
  const { checkout, group } = await startCrypto({ ...mixedCart, couponCode: null });
  const first = await applyCheckoutPaymentUpdate(group.id, { status: "confirmed", amountReceived: 1 });
  const second = await applyCheckoutPaymentUpdate(group.id, { status: "confirmed", amountReceived: 1 });
  assert.equal(first.fulfilled, true);
  assert.equal(second.changed, false);
  assert.equal(
    one("SELECT COUNT(*) AS n FROM payments WHERE status = 'confirmed' AND request_id IN (SELECT request_id FROM checkout_items WHERE checkout_id = ?)", checkout.id).n,
    2,
  );
});

test("a single-item cart keeps the item's own reference as the order number", async () => {
  const { body } = await call(checkoutController.pay, {
    body: {
      items: [{ templateId: siteB, hostingPlanId: null, domainPlanId: null, ownDomain: true, instructions: null }],
      ...customer,
      provider: "manual_crypto",
      paymentType: "full",
    },
  });
  assert.match(body.orderNumber, /^DR-/);
  assert.equal(one("SELECT COUNT(*) AS n FROM checkout_items WHERE checkout_id = (SELECT id FROM checkouts WHERE reference = ?)", body.orderNumber).n, 1);
});

test("a card payment without a valid FX quote is rejected before anything is created", async () => {
  settingsRepo.set("flutterwave_live_secret_key", "test-secret");
  settingsRepo.set("flutterwave_enabled", "1");
  const before = { requests: count("development_requests"), invoices: count("invoices"), carts: count("checkouts") };
  await assert.rejects(
    call(checkoutController.pay, { body: { ...mixedCart, provider: "flutterwave" } }),
    (error) => error.code === "FX_QUOTE_REQUIRED",
  );
  assert.deepEqual(
    { requests: count("development_requests"), invoices: count("invoices"), carts: count("checkouts") },
    before,
  );
});

test("stale unpaid carts expire together", async () => {
  const { checkout } = await startCrypto({ ...mixedCart, couponCode: null });
  assert.equal(expireStaleCheckouts(new Date(Date.now() + 60_000).toISOString()) >= 1, true);
  const items = all("SELECT * FROM checkout_items WHERE checkout_id = ?", checkout.id);
  for (const item of items.filter((i) => i.request_id))
    assert.equal(one("SELECT status FROM development_requests WHERE id = ?", item.request_id).status, "expired");
  assert.equal(one("SELECT status FROM checkouts WHERE id = ?", checkout.id).status, "expired");
});
