/**
 * Stage E3c – request/response SHAPE of the cart flow, over the real Express app: options → quote → pay →
 * crypto start → submitted → status → (staff confirms) → status → access (the order the return page renders).
 * The client (app_1) reads these fields directly, so every field it reads is asserted here by name and type.
 * Includes BUG-5: the return page asks /development-requests/access with the CART token after payment.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-cart-shape-"));
Object.assign(process.env, {
  NODE_ENV: "test",
  APP_URL: "http://localhost:5173",
  SESSION_SECRET: "cart-shape-test-session-secret-1234567890",
  SETTINGS_ENCRYPTION_KEY: "cart-shape-test-encryption-key-1234567890",
  BCRYPT_COST: "4",
  PADISITE_DATABASE_PATH: path.join(testDir, "test.sqlite"),
});

const { createApp } = await import("../src/app.js");
const { db } = await import("../src/db/connection.js");
const { initializeSchema } = await import("../src/db/initialize.js");
const { settingsRepo } = await import("../src/repositories/settings.repo.js");
const { decideCheckoutPayment } = await import("../src/services/checkout.service.js");
initializeSchema();

const insert = (sql, ...v) => Number(db.prepare(sql).run(...v).lastInsertRowid);
const siteId = insert("INSERT INTO templates (name, slug, status, hosted_setup_price) VALUES ('Shape Site','shape-site','published',20000)");
const hostingId = insert("INSERT INTO hosting_plans (name, price, period_days) VALUES ('Shape hosting', 3000, 30)");
const domainId = insert("INSERT INTO domain_plans (tld, price) VALUES ('.shape', 2000)");
insert("INSERT INTO coupons (code, type, value, max_uses) VALUES ('SHAPE5', 'fixed', 5000, 5)");
settingsRepo.set("crypto_enabled", "1");
settingsRepo.set("crypto_wallets", JSON.stringify([{ currency: "USDT", network: "TRC20", address: "TShapeWallet" }]));

// Crypto rates come from a public API; answer 1 USDT = 1 USD, pass local calls through.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) =>
  String(url).startsWith("http://127.0.0.1")
    ? realFetch(url, options)
    : { ok: true, json: async () => ({ date: "2026-01-01", usd: { usdt: 1 } }) };

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

async function http(method, url, body) {
  const res = await realFetch(base + url, {
    method,
    signal: AbortSignal.timeout(5000),
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

/** Asserts that every listed key exists with the given type ("string?" = string or null). */
function shape(value, spec, where) {
  assert.ok(value && typeof value === "object", `${where} is an object`);
  for (const [key, type] of Object.entries(spec)) {
    const v = value[key];
    if (type.endsWith("?")) {
      assert.ok(v === null || typeof v === type.slice(0, -1), `${where}.${key} should be ${type}, got ${JSON.stringify(v)}`);
    } else {
      assert.equal(typeof v, type, `${where}.${key} should be ${type}, got ${JSON.stringify(v)}`);
    }
  }
}

const items = [
  { templateId: siteId, hostingPlanId: hostingId, domainPlanId: domainId, ownDomain: false },
  { hostingPlanId: hostingId },
  { domainPlanId: domainId },
];
const customer = { email: "shape@example.com", phone: null };
let token;

test("GET /checkout/options has what the checkout page reads", async () => {
  const { status, body } = await http("GET", "/checkout/options");
  assert.equal(status, 200);
  shape(body, { currency: "string", depositPercent: "number" }, "options");
  assert.ok(Array.isArray(body.providers) && body.providers.length > 0);
  for (const p of body.providers) shape(p, { id: "string", label: "string" }, "provider");
  assert.ok(Array.isArray(body.countries));
  assert.ok(Array.isArray(body.wallets));
  for (const w of body.wallets) shape(w, { currency: "string", network: "string", icon: "string", isDefault: "boolean" }, "wallet");
});

test("POST /checkout/quote returns the priced lines and totals the cart and checkout pages render", async () => {
  const { status, body } = await http("POST", "/checkout/quote", { items, couponCode: "SHAPE5", ...customer, paymentType: "deposit", provider: "manual_crypto" });
  assert.equal(status, 200);
  assert.ok("fxQuote" in body && body.fxQuote === null, "no card quote for crypto");
  const q = body.quote;
  shape(q, { currency: "string", subtotal: "number", discountTotal: "number", total: "number" }, "quote");
  shape(q.coupon, { code: "string", discount: "number" }, "quote.coupon");
  assert.equal(q.subtotal, 30000);
  assert.equal(q.discountTotal, 5000);
  assert.equal(q.total, 25000);
  assert.equal(q.lines.length, 3);
  for (const line of q.lines) {
    assert.ok(Array.isArray(line.services), "line.services is always an array (QuoteLine maps it)");
    shape(line, { templateName: "string", lineTotal: "number" }, "line");
    for (const s of line.services) shape(s, { name: "string", price: "number", originalPrice: "number", discountType: "string", discountValue: "number" }, "service");
    if (line.hosting) shape(line.hosting, { name: "string", price: "number", quantity: "number" }, "line.hosting");
    if (line.domain) shape(line.domain, { name: "string", price: "number" }, "line.domain");
  }
  assert.equal(q.lines.reduce((sum, l) => sum + l.lineTotal, 0), q.subtotal, "lines add up to the subtotal; the coupon comes off after");
  assert.equal(q.subtotal - q.discountTotal, q.total);
});

test("quote errors use the envelope the client reads (code + message), COUPON_INVALID by code", async () => {
  const bad = await http("POST", "/checkout/quote", { items, couponCode: "NOPE", ...customer });
  assert.equal(bad.status >= 400 && bad.status < 500, true);
  shape(bad.body.error, { code: "string", message: "string" }, "error");
  assert.equal(bad.body.error.code, "COUPON_INVALID");
  const invalid = await http("POST", "/checkout/quote", { items: [] });
  assert.equal(invalid.status, 422);
  shape(invalid.body.error, { code: "string", message: "string" }, "error");
  assert.equal(typeof invalid.body.error.fields, "object", "field errors the forms show are under error.fields");
});

test("POST /checkout/pay returns 201 with redirectUrl, orderNumber and accessToken", async () => {
  const { status, body } = await http("POST", "/checkout/pay", { items, couponCode: "SHAPE5", ...customer, provider: "manual_crypto", paymentType: "deposit" });
  assert.equal(status, 201);
  shape(body, { redirectUrl: "string", orderNumber: "string", accessToken: "string" }, "pay");
  assert.ok(body.redirectUrl.includes(`token=${body.accessToken}`), "redirects to the crypto page with the token");
  token = body.accessToken;
});

test("status before the customer pays: no payment yet, amounts are the first payment", async () => {
  const { status, body } = await http("GET", `/development-requests/status?token=${token}`);
  assert.equal(status, 200);
  shape(body, { orderNumber: "string", reference: "string", status: "string", email: "string", total: "number", totalPaid: "number", balanceDue: "number", currency: "string", itemCount: "number" }, "status");
  assert.equal(body.status, "awaiting_payment");
  assert.equal(body.totalPaid, 0);
  assert.equal(body.balanceDue, body.total);
  assert.equal(body.itemCount, 3);
  assert.equal(body.payment, null);
});

test("crypto-start, crypto-submitted and the status the crypto page polls", async () => {
  const start = await http("POST", "/development-requests/crypto-start", { token, payCurrency: "usdt", payNetwork: "TRC20" });
  assert.equal(start.status, 200);
  assert.equal(start.body.started, true);
  shape(start.body, { redirectUrl: "string" }, "crypto-start");

  const sent = await http("POST", "/development-requests/crypto-submitted", { token });
  assert.equal(sent.status, 200);
  shape(sent.body, { submittedAt: "string", alreadySubmitted: "boolean", orderStatus: "string", paymentConfirmationRequired: "boolean" }, "crypto-submitted");
  assert.equal(sent.body.orderStatus, "confirm_payment");

  const { body } = await http("GET", `/development-requests/status?token=${token}`);
  assert.equal(body.status, "confirm_payment");
  shape(body.payment, { provider: "string", status: "string", amount: "number", payAddress: "string", payAmount: "string", payCurrency: "string", network: "string", submittedAt: "string" }, "status.payment");
  assert.equal(body.payment.provider, "manual_crypto");
  assert.equal(body.payment.payAddress, "TShapeWallet");
  assert.equal(body.payment.amount, body.total);
});

test("after approval the status says paid and the return page can load its order (BUG-5)", async () => {
  const group = db.prepare("SELECT id FROM checkout_payments").get();
  await decideCheckoutPayment(group.id, { status: "confirmed", reviewerId: 1, reason: "received" });

  const status = (await http("GET", `/development-requests/status?token=${token}`)).body;
  assert.equal(status.status, "paid");
  assert.equal(status.balanceDue, 0);
  assert.equal(status.totalPaid, status.total);
  assert.equal(status.payment.status, "confirmed");

  // The return page next calls /access with the SAME token and reads `.order`.
  const access = await http("GET", `/development-requests/access?token=${token}`);
  assert.equal(access.status, 200, "a paid cart's token opens its order, not TOKEN_INVALID");
  const order = access.body.order;
  shape(order, { order_number: "string", status: "string", created_at: "string", currency: "string", total: "number", discount_total: "number", customer_access: "boolean", email: "string" }, "order");
  assert.equal(order.order_number, status.orderNumber);
  assert.equal(order.total, 25000, "order total is the whole cart after the coupon");
  assert.equal(order.discount_total, 5000);
  assert.equal(order.coupon_code, "SHAPE5");
  assert.equal(order.customer_access, true, "the website request gives project updates");
  shape(order.payment, { provider: "string", status: "string" }, "order.payment");
  assert.equal(order.payment.provider, "manual_crypto");
  assert.equal(order.payment.pay_currency, "USDT");

  // OrderItems reads id, template_name, services[], domain_name, domain_tld per item.
  assert.equal(order.items.length, 3, "website + standalone hosting + standalone domain");
  assert.deepEqual(order.items.map((i) => i.id), [1, 2, 3]);
  for (const item of order.items) {
    shape(item, { template_name: "string" }, "item");
    assert.ok(Array.isArray(item.services));
  }
  assert.equal(order.items[0].template_name, "Shape Site");
  assert.ok(order.items[0].services.length > 0, "the website's services are listed");
  assert.equal(order.items[2].domain_tld, ".shape", "the standalone domain shows its extension");
  assert.equal(order.items.some((i) => i.thumbnail === undefined || i.template_slug === undefined), false);
});

test("an unknown token is TOKEN_INVALID on status and access, never a crash", async () => {
  for (const url of ["/development-requests/status?token=", "/development-requests/access?token="]) {
    const res = await http("GET", url + "x".repeat(43));
    assert.equal(res.status, 404, url);
    assert.equal(res.body.error.code, "TOKEN_INVALID");
  }
});
