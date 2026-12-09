/**
 * Stage E3a – coupon rules end to end through the real checkout controller (brief 9.7): percent coupons,
 * rounding and exact distribution across cart items, minimum spend, start/expiry, usage limit, per-customer limit,
 * inactive/unknown codes, and what a coupon does (and does not) change in the stored cart.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-coupon-rules-test-"));
process.env.SESSION_SECRET = "coupon-rules-test-session-secret-123456";
process.env.SETTINGS_ENCRYPTION_KEY = "coupon-rules-test-encryption-key-123456";
process.env.PADISITE_DATABASE_PATH = path.join(testDir, "test.sqlite");

const [{ db }, { initializeSchema }, { checkoutController }, { settingsRepo }] = await Promise.all([
  import("../src/db/connection.js"),
  import("../src/db/initialize.js"),
  import("../src/controllers/checkout.controller.js"),
  import("../src/repositories/settings.repo.js"),
]);
initializeSchema();
settingsRepo.set("crypto_enabled", "1");
settingsRepo.set("crypto_wallets", JSON.stringify([{ currency: "USDT", network: "TRC20", address: "TCouponTestWallet" }]));
after(() => {
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

async function call(method, req) {
  let body;
  let status = 200;
  const res = { status(c) { status = c; return this; }, set() {}, json(v) { body = v; } };
  await method.call(checkoutController, { user: null, query: {}, ...req }, res);
  return { status, body };
}
const insert = (sql, ...v) => Number(db.prepare(sql).run(...v).lastInsertRowid);
const one = (sql, ...v) => db.prepare(sql).get(...v);
const all = (sql, ...v) => db.prepare(sql).all(...v);

let seq = 0;
const site = (price) => {
  seq += 1;
  return insert(
    "INSERT INTO templates (name, slug, status, hosted_setup_price) VALUES (?, ?, 'published', ?)",
    `Coupon Site ${seq}`, `coupon-site-${seq}`, price,
  );
};
const coupon = (code, cols = {}) => {
  const row = { type: "percent", value: 10, ...cols };
  insert(
    `INSERT INTO coupons (code, type, value, min_amount, max_uses, used_count, per_user_limit, starts_at, expires_at, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    code, row.type, row.value, row.min_amount ?? 0, row.max_uses ?? null, row.used_count ?? 0,
    row.per_user_limit ?? null, row.starts_at ?? null, row.expires_at ?? null, row.is_active ?? 1,
  );
};
const iso = (offsetMs) => new Date(Date.now() + offsetMs).toISOString();
const HOUR = 3_600_000;

let buyer = 0;
const cartOf = (templateIds, couponCode, email = `coupon-buyer-${++buyer}@example.com`) => ({
  items: templateIds.map((templateId) => ({ templateId, hostingPlanId: null, domainPlanId: null, ownDomain: true, instructions: null })),
  email,
  phone: null,
  provider: "manual_crypto",
  paymentType: "full",
  couponCode,
});
const pay = (cart) => call(checkoutController.pay, { body: cart });
const refusedWith = (promise, message) =>
  assert.rejects(promise, (e) => e.code === "COUPON_INVALID" && e.status === 422 && message.test(e.message));
const stored = (token) => {
  const checkout = one("SELECT * FROM checkouts ORDER BY id DESC");
  return { checkout, items: all("SELECT * FROM checkout_items WHERE checkout_id = ? ORDER BY id", checkout.id) };
};

test("a percent coupon is rounded down and the per-item shares add up to exactly the discount", async () => {
  coupon("PCT15", { value: 15 });
  const a = site(3333), b = site(4001), c = site(777);
  const { status } = await pay(cartOf([a, b, c], "PCT15"));
  assert.equal(status, 201);
  const { checkout, items } = stored();
  const subtotal = 3333 + 4001 + 777; // 8111
  const discount = Math.floor((subtotal * 15) / 100); // 1216 (1216.65 rounded down)
  assert.equal(checkout.subtotal, subtotal);
  assert.equal(checkout.discount_total, discount);
  assert.equal(checkout.total, subtotal - discount);
  assert.equal(items.reduce((s, i) => s + i.amount, 0), subtotal - discount, "shares sum to the cart total exactly");
  assert.ok(items.every((i) => i.amount > 0));
  // Each item pays no more than its own price and the larger item gets the larger discount.
  const prices = [3333, 4001, 777];
  items.forEach((i, n) => assert.ok(i.amount < prices[n]));
  assert.ok(prices[1] - items[1].amount >= prices[2] - items[2].amount);
});

test("code matching ignores case and surrounding spaces", async () => {
  coupon("MIXEDCase", { value: 10 });
  assert.equal((await pay(cartOf([site(10000)], "  mixedcase "))).status, 201);
  assert.equal(one("SELECT discount_total AS d FROM checkouts ORDER BY id DESC").d, 1000);
});

test("unknown and switched-off codes are refused with COUPON_INVALID and create no cart", async () => {
  coupon("OFF", { is_active: 0 });
  const before = one("SELECT COUNT(*) AS n FROM checkouts").n;
  await refusedWith(pay(cartOf([site(5000)], "NOPE")), /not valid/);
  await refusedWith(pay(cartOf([site(5000)], "OFF")), /not valid/);
  assert.equal(one("SELECT COUNT(*) AS n FROM checkouts").n, before);
});

test("minimum spend is measured on the cart subtotal: below refused, exactly at the minimum accepted", async () => {
  coupon("MIN10K", { value: 10, min_amount: 10000 });
  await refusedWith(pay(cartOf([site(9999)], "MIN10K")), /minimum/);
  assert.equal((await pay(cartOf([site(10000)], "MIN10K"))).status, 201);
  // Two sites that only reach the minimum together are fine: it is the cart that counts.
  assert.equal((await pay(cartOf([site(6000), site(4000)], "MIN10K"))).status, 201);
});

test("start and expiry dates: not yet active and expired are refused, a live window is accepted", async () => {
  coupon("FUTURE", { starts_at: iso(HOUR) });
  coupon("PAST", { expires_at: iso(-HOUR) });
  coupon("LIVE", { starts_at: iso(-HOUR), expires_at: iso(HOUR) });
  await refusedWith(pay(cartOf([site(5000)], "FUTURE")), /not active yet/);
  await refusedWith(pay(cartOf([site(5000)], "PAST")), /expired/);
  assert.equal((await pay(cartOf([site(5000)], "LIVE"))).status, 201);
});

test("the usage limit stops a coupon once used_count reaches max_uses", async () => {
  coupon("LIMITED", { max_uses: 2, used_count: 1 });
  assert.equal((await pay(cartOf([site(5000)], "LIMITED"))).status, 201, "one use left");
  coupon("SPENT", { max_uses: 2, used_count: 2 });
  await refusedWith(pay(cartOf([site(5000)], "SPENT")), /usage limit/);
});

test("per-customer limit: the same email (any letter case) is refused, another email is not", async () => {
  coupon("ONCE", { per_user_limit: 1 });
  assert.equal((await pay(cartOf([site(5000)], "ONCE", "Repeat.Buyer@example.com"))).status, 201);
  await refusedWith(pay(cartOf([site(5000)], "ONCE", "repeat.buyer@EXAMPLE.com")), /already used/);
  assert.equal((await pay(cartOf([site(5000)], "ONCE", "someone.else@example.com"))).status, 201);
});

test("a coupon that would make the cart free (oversized fixed, or 100%) is refused with ZERO_TOTAL and creates nothing", async () => {
  coupon("HUGE", { type: "fixed", value: 900000 });
  coupon("FREE100", { value: 100 });
  const before = { carts: one("SELECT COUNT(*) AS n FROM checkouts").n, redemptions: one("SELECT COUNT(*) AS n FROM coupon_redemptions").n };
  for (const code of ["HUGE", "FREE100"]) {
    await assert.rejects(
      pay(cartOf([site(5000), site(3000)], code)),
      (e) => e.status === 422 && e.code === "ZERO_TOTAL",
    );
  }
  assert.equal(one("SELECT COUNT(*) AS n FROM checkouts").n, before.carts);
  assert.equal(one("SELECT COUNT(*) AS n FROM coupon_redemptions").n, before.redemptions);
});

test("a coupon is not consumed by creating a cart; only the redemption record exists until payment", async () => {
  coupon("UNPAID", { max_uses: 3 });
  await pay(cartOf([site(5000)], "UNPAID"));
  assert.equal(one("SELECT used_count AS n FROM coupons WHERE code = 'UNPAID'").n, 0);
  assert.equal(
    one("SELECT COUNT(*) AS n FROM coupon_redemptions r JOIN coupons c ON c.id = r.coupon_id WHERE c.code = 'UNPAID'").n,
    1,
  );
});

test("a failed or expired cart releases a per-customer coupon; a live or paid cart still holds it", async () => {
  coupon("RETRY", { per_user_limit: 1 });
  const email = "abandoned@example.com";
  const latest = () => "id = (SELECT MAX(id) FROM checkouts)";
  await pay(cartOf([site(5000)], "RETRY", email));
  await refusedWith(pay(cartOf([site(5000)], "RETRY", email)), /already used/); // still awaiting payment
  for (const status of ["expired", "failed"]) {
    db.prepare(`UPDATE checkouts SET status = ? WHERE ${latest()}`).run(status);
    assert.equal((await pay(cartOf([site(5000)], "RETRY", email))).status, 201, `usable again after a ${status} cart`);
  }
  db.prepare(`UPDATE checkouts SET status = 'paid', paid_at = ? WHERE ${latest()}`).run(new Date().toISOString());
  await refusedWith(pay(cartOf([site(5000)], "RETRY", email)), /already used/); // paid: really used
});
