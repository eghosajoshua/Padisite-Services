/**
 * Stage E4a-2 – refund HTTP layer (owner decision Q4: bookkeeping only), over the real Express app.
 * Covers: access (anonymous 401, customer 403; staff may record, only admins reverse: Q4-e), CSRF, strict validation, recording and
 * reversing per website request and per invoice, ownership of the refund id in the URL, independence of
 * sibling items, admin detail responses, no leaking of encrypted access info, dashboard and customer totals
 * net of refunds, and BUG-4 (amounts credited in a different charged currency must not be mixed in).
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-refunds-http-test-"));
Object.assign(process.env, {
  NODE_ENV: "test",
  APP_URL: "http://localhost:5173",
  SESSION_SECRET: "refunds-http-test-session-secret-1234567890",
  SETTINGS_ENCRYPTION_KEY: "refunds-http-test-encryption-key-1234567890",
  BCRYPT_COST: "4",
  PADISITE_DATABASE_PATH: path.join(testDir, "test.sqlite"),
});

const { createApp } = await import("../src/app.js");
const { db } = await import("../src/db/connection.js");
const { initializeSchema } = await import("../src/db/initialize.js");
const { usersRepo } = await import("../src/repositories/users.repo.js");
const { outbox } = await import("../src/services/email/index.js");
const { getDevelopmentRequestDetail } = await import("../src/services/order.service.js");
const { encrypt } = await import("../src/utils/crypto.js");
const { default: bcrypt } = await import("bcryptjs");
initializeSchema();

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;
after(() => {
  server.closeAllConnections();
  server.close();
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

const PASSWORD = "correct horse battery";
const one = (sql, ...v) => { const row = db.prepare(sql).get(...v); return row && { ...row }; };
const all = (sql, ...v) => db.prepare(sql).all(...v).map((row) => ({ ...row }));
const insert = (sql, ...v) => Number(db.prepare(sql).run(...v).lastInsertRowid);

function client() {
  const c = {
    cookie: null,
    csrf: null,
    async call(method, url, { body, csrf = true } = {}) {
      const res = await fetch(base + url, {
        method,
        signal: AbortSignal.timeout(5000),
        headers: {
          ...(c.cookie ? { cookie: c.cookie } : {}),
          ...(c.csrf && csrf ? { "x-csrf-token": c.csrf } : {}),
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null, setCookie: res.headers.get("set-cookie") };
    },
  };
  return c;
}
async function signedIn(role, email) {
  usersRepo.create({ email, passwordHash: await bcrypt.hash(PASSWORD, 4), name: role, role, verified: true });
  const c = client();
  const res = await c.call("POST", "/auth/login", { body: { email, password: PASSWORD } });
  assert.equal(res.status, 200);
  c.cookie = res.setCookie.split(";")[0];
  c.csrf = res.body.csrfToken;
  return c;
}

const admin = await signedIn("admin", "refund-http-admin@example.com");
const staff = await signedIn("staff", "refund-http-staff@example.com");
const customer = await signedIn("customer", "refund-http-customer@example.com");
const anon = client();

let seq = 0;
/** A website request with one confirmed payment of `paid` (and optionally a different charged currency). */
function seedRequest({ total = 20000, paid = total, email = "buyer@example.com", received = null, status = "in_progress" } = {}) {
  seq += 1;
  const id = insert(
    `INSERT INTO development_requests (reference, source, name, email, project_name, currency, subtotal, total, status, customer_access, customer_access_info_encrypted)
     VALUES (?, 'website', 'Buyer', ?, 'Site', 'USD', ?, ?, ?, 1, ?)`,
    `RH-${seq}`, email, total, total, status, encrypt("ENCRYPTED-SECRET"),
  );
  insert(
    `INSERT INTO payments (request_id, provider, tx_ref, status, amount_expected, amount_received, currency, charged_currency, verified_at)
     VALUES (?, 'flutterwave', ?, 'confirmed', ?, ?, 'USD', ?, ?)`,
    id, `RH-TX-${seq}`, paid, received, received ? "NGN" : null, new Date().toISOString(),
  );
  return id;
}
function seedInvoice({ amount = 3000, email = "buyer@example.com" } = {}) {
  seq += 1;
  const id = insert(
    "INSERT INTO invoices (reference, name, email, amount, currency, status) VALUES (?, 'Buyer', ?, ?, 'USD', 'paid')",
    `RHI-${seq}`, email, amount,
  );
  insert(
    `INSERT INTO invoice_payments (invoice_id, provider, tx_ref, status, amount_expected, currency, verified_at)
     VALUES (?, 'manual_crypto', ?, 'confirmed', ?, 'USD', ?)`,
    id, `RHI-TX-${seq}`, amount, new Date().toISOString(),
  );
  return id;
}

const record = (c, id, body) => c.call("POST", `/admin/development-requests/${id}/refunds`, { body });
const recordInv = (c, id, body) => c.call("POST", `/admin/invoices/${id}/refunds`, { body });
const state = (id) => one("SELECT status, customer_access FROM development_requests WHERE id = ?", id);

test("anonymous 401 and customer 403 cannot record or reverse a refund; nothing is written", async () => {
  const req = seedRequest();
  const inv = seedInvoice();
  const body = { amount: 100, reason: "x" };
  for (const [who, status] of [[anon, 401], [customer, 403]]) {
    assert.equal((await record(who, req, body)).status, status);
    assert.equal((await recordInv(who, inv, body)).status, status);
    assert.equal((await who.call("POST", `/admin/development-requests/${req}/refunds/1/reverse`)).status, status);
    assert.equal((await who.call("POST", `/admin/invoices/${inv}/refunds/1/reverse`)).status, status);
  }
  assert.equal(all("SELECT id FROM request_refunds WHERE request_id = ?", req).length, 0);
  assert.equal(all("SELECT id FROM invoice_refunds WHERE invoice_id = ?", inv).length, 0);
});

test("a signed-in admin without the CSRF token, or from a foreign origin, is refused", async () => {
  const req = seedRequest();
  const noToken = await admin.call("POST", `/admin/development-requests/${req}/refunds`, { body: { amount: 100, reason: "x" }, csrf: false });
  assert.equal(noToken.status, 403);
  assert.equal(noToken.body.error.code, "BAD_CSRF");
  const foreign = await fetch(`${base}/admin/development-requests/${req}/refunds`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: admin.cookie, "x-csrf-token": admin.csrf, origin: "https://evil.example" },
    body: JSON.stringify({ amount: 100, reason: "x" }),
  });
  assert.equal(foreign.status, 403);
  assert.equal(all("SELECT id FROM request_refunds WHERE request_id = ?", req).length, 0);
});

test("invalid bodies are rejected with field errors and record nothing", async () => {
  const req = seedRequest();
  const bad = [
    {}, // nothing
    { amount: 100 }, // no reason
    { amount: 100, reason: "   " }, // blank reason
    { amount: 0, reason: "x" },
    { amount: -5, reason: "x" },
    { amount: 10.5, reason: "x" },
    { amount: "100", reason: "x" }, // string, not a number
    { amount: 100, reason: "x".repeat(501) },
    { amount: 100, reason: "x", keepAccess: "no" },
    { amount: 100, reason: "x", status: "refunded" }, // unknown field (strict)
    { amount: 100, reason: "x", actorId: 1 },
  ];
  for (const body of bad) {
    const res = await record(admin, req, body);
    assert.equal(res.status, 422, JSON.stringify(body));
    assert.ok(res.body.error.code);
  }
  assert.equal((await record(admin, "abc", { amount: 100, reason: "x" })).status, 422);
  assert.equal((await record(admin, 0, { amount: 100, reason: "x" })).status, 422);
  assert.equal((await record(admin, 999999, { amount: 100, reason: "x" })).status, 404);
  assert.equal((await recordInv(admin, 999999, { amount: 100, reason: "x" })).status, 404);
  assert.equal(all("SELECT id FROM request_refunds WHERE request_id = ?", req).length, 0);
});

test("recording refunds over HTTP: partial then full; only that website changes; no secrets in the response", async () => {
  const a = seedRequest({ total: 20000 });
  const b = seedRequest({ total: 10000 });
  const bBefore = state(b);

  const partial = await record(admin, a, { amount: 5000, reason: "scope reduced" });
  assert.equal(partial.status, 201);
  assert.deepEqual(partial.body.totals, { paid: 20000, refunded: 5000, refundable: 15000 });
  assert.equal(partial.body.refund.reason, "scope reduced");
  assert.equal(partial.body.refunds.length, 1);
  assert.equal(partial.body.refunds[0].can_reverse, true);
  assert.equal(partial.body.refunds[0].actor_name, "admin");
  assert.equal(partial.body.request.status, "in_progress");
  assert.equal(JSON.stringify(partial.body).includes("ENCRYPTED-SECRET"), false);
  assert.equal(JSON.stringify(partial.body).includes("customer_access_info"), false);

  const tooMuch = await record(admin, a, { amount: 15001, reason: "too much" });
  assert.equal(tooMuch.status, 422);
  assert.equal(tooMuch.body.error.code, "REFUND_EXCEEDS_PAID");

  const rest = await record(admin, a, { amount: 15000, reason: "cancelled", keepAccess: false });
  assert.equal(rest.status, 201);
  assert.deepEqual(state(a), { status: "refunded", customer_access: 0 });
  assert.equal((await record(admin, a, { amount: 1, reason: "again" })).body.error.code, "NOTHING_TO_REFUND");

  assert.deepEqual(state(b), bBefore, "the sibling website is untouched");
  assert.equal(all("SELECT id FROM request_refunds WHERE request_id = ?", b).length, 0);
});

test("the admin request detail lists refunds (with reasons) and totals; the customer order view hides reasons", async () => {
  const id = seedRequest({ total: 20000 });
  await record(admin, id, { amount: 2500, reason: "internal note about goodwill" });
  const detail = await admin.call("GET", `/admin/development-requests/${id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.request.customer_access_info, "ENCRYPTED-SECRET", "the detail endpoint still decrypts for staff");
  assert.deepEqual(detail.body.refundSummary, { paid: 20000, refunded: 2500, refundable: 17500 });
  assert.equal(detail.body.refunds[0].reason, "internal note about goodwill");
  assert.equal(detail.body.refunds[0].amount, 2500);
  assert.equal((await staff.call("GET", `/admin/development-requests/${id}`)).status, 200, "staff can read");

  const customerView = getDevelopmentRequestDetail(id);
  assert.equal(customerView.refunded_total, 2500);
  assert.equal(JSON.stringify(customerView).includes("goodwill"), false, "reason is staff-only");
});

test("reversal: only the latest refund, only via its own item, only once; status and access are restored", async () => {
  const id = seedRequest({ total: 20000 });
  const other = seedRequest({ total: 20000 });
  const first = (await record(admin, id, { amount: 5000, reason: "first" })).body.refund;
  const second = (await record(admin, id, { amount: 15000, reason: "second", keepAccess: false })).body.refund;
  assert.deepEqual(state(id), { status: "refunded", customer_access: 0 });

  const url = (item, refund) => `/admin/development-requests/${item}/refunds/${refund}/reverse`;
  assert.equal((await admin.call("POST", url(id, first.id))).body.error.code, "NOT_LATEST_REFUND");
  // A refund id taken from another item's URL is "not found", never reversed.
  assert.equal((await admin.call("POST", url(other, second.id))).status, 404);
  assert.equal(one("SELECT reversed_at FROM request_refunds WHERE id = ?", second.id).reversed_at, null);

  const undone = await admin.call("POST", url(id, second.id));
  assert.equal(undone.status, 200);
  assert.deepEqual(state(id), { status: "in_progress", customer_access: 1 });
  assert.deepEqual(undone.body.totals, { paid: 20000, refunded: 5000, refundable: 15000 });
  assert.equal(undone.body.refunds.find((r) => r.id === first.id).can_reverse, true);
  assert.equal((await admin.call("POST", url(id, second.id))).body.error.code, "ALREADY_REVERSED");
  assert.equal(JSON.stringify(undone.body).includes("ENCRYPTED-SECRET"), false);
  assert.equal((await admin.call("POST", url(id, 999999))).status, 404);
});

test("invoice refunds over HTTP: per invoice, capped, reversible, listed in the admin detail only", async () => {
  const inv = seedInvoice({ amount: 3000 });
  const sibling = seedInvoice({ amount: 3000 });
  const done = await recordInv(admin, inv, { amount: 1000, reason: "partial goodwill" });
  assert.equal(done.status, 201);
  assert.deepEqual(done.body.totals, { paid: 3000, refunded: 1000, refundable: 2000 });
  assert.equal((await recordInv(admin, inv, { amount: 2001, reason: "too much" })).body.error.code, "REFUND_EXCEEDS_PAID");
  assert.equal((await recordInv(admin, inv, { amount: 1, reason: "x", keepAccess: false })).status, 422, "request-only fields are refused");

  const detail = await admin.call("GET", `/admin/invoices/${inv}`);
  assert.equal(detail.body.refunds.length, 1);
  assert.equal(detail.body.refundSummary.refunded, 1000);
  assert.equal(detail.body.invoice.status, "paid", "the invoice keeps its status");
  assert.equal(one("SELECT status FROM invoice_payments WHERE invoice_id = ?", inv).status, "confirmed", "payment rows are never changed");
  assert.equal((await admin.call("GET", `/admin/invoices/${sibling}`)).body.refundSummary.refunded, 0);

  assert.equal((await admin.call("POST", `/admin/invoices/${sibling}/refunds/${done.body.refund.id}/reverse`)).status, 404);
  const undone = await admin.call("POST", `/admin/invoices/${inv}/refunds/${done.body.refund.id}/reverse`);
  assert.equal(undone.status, 200);
  assert.equal(undone.body.totals.refunded, 0);
});

test("the customer-facing invoice endpoints never expose refund reasons or actors", async () => {
  const inv = seedInvoice({ amount: 3000, email: "refund-http-customer@example.com" });
  await recordInv(admin, inv, { amount: 500, reason: "secret staff reason" });
  const mine = await customer.call("GET", `/account/invoices/${inv}`);
  assert.equal(mine.status, 200);
  assert.equal(JSON.stringify(mine.body).includes("secret staff reason"), false);
  assert.equal("refunds" in mine.body, false);
});

test("an email is sent only when staff ask for it", async () => {
  const id = seedRequest({ email: "notify-me@example.com" });
  await record(admin, id, { amount: 100, reason: "silent" });
  assert.equal(outbox.filter((m) => m.to === "notify-me@example.com").length, 0);
  await record(admin, id, { amount: 100, reason: "tell them", notifyCustomer: true });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(outbox.filter((m) => m.to === "notify-me@example.com").length, 1);
});

test("every refund action is in the audit log with the acting admin", async () => {
  const id = seedRequest();
  const inv = seedInvoice();
  const r = (await record(admin, id, { amount: 100, reason: "log me" })).body.refund;
  await admin.call("POST", `/admin/development-requests/${id}/refunds/${r.id}/reverse`);
  const i = (await recordInv(admin, inv, { amount: 100, reason: "log me too" })).body.refund;
  await admin.call("POST", `/admin/invoices/${inv}/refunds/${i.id}/reverse`);
  const actions = all("SELECT action, actor_id FROM audit_logs WHERE entity_id IN (?, ?) AND action LIKE '%refund%' ORDER BY id", String(id), String(inv));
  assert.deepEqual(actions.map((a) => a.action), ["request.refund.record", "request.refund.reverse", "invoice.refund.record", "invoice.refund.reverse"]);
  assert.ok(actions.every((a) => a.actor_id === usersRepo.findByEmail("refund-http-admin@example.com").id));
});

test("dashboard revenue and customer lifetime spend are net of refunds, for websites and invoices", async () => {
  const email = "totals-customer@example.com";
  const request = seedRequest({ total: 20000, email });
  const invoice = seedInvoice({ amount: 3000, email });
  usersRepo.create({ email, passwordHash: null, name: "Totals", role: "customer", verified: true });

  const spent = async () =>
    (await admin.call("GET", `/admin/customers?q=${encodeURIComponent(email)}`)).body.customers[0].total_spent;
  const revenue = async () => (await admin.call("GET", "/admin/stats?days=30")).body.totals.revenue;

  const revenueBefore = await revenue();
  assert.equal(await spent(), 23000);

  await record(admin, request, { amount: 4000, reason: "r" });
  await recordInv(admin, invoice, { amount: 1000, reason: "i" });
  assert.equal(await spent(), 18000);
  assert.equal(await revenue(), revenueBefore - 5000);

  // Reversing brings them back.
  const refunds = all("SELECT id FROM invoice_refunds WHERE invoice_id = ?", invoice);
  await admin.call("POST", `/admin/invoices/${invoice}/refunds/${refunds[0].id}/reverse`);
  assert.equal(await spent(), 19000);
  assert.equal(await revenue(), revenueBefore - 4000);
});

test("BUG-4: a payment charged in another currency is counted in the order currency everywhere", async () => {
  const email = "ngn-customer@example.com";
  // $200.00 order, charged as NGN 300,000.00 (amount_received is in the charged currency).
  const id = seedRequest({ total: 20000, paid: 20000, received: 30_000_000, email });
  usersRepo.create({ email, passwordHash: null, name: "Ngn", role: "customer", verified: true });

  const view = getDevelopmentRequestDetail(id);
  assert.equal(view.paid_amount, 20000, "order view reports what was credited, not the NGN figure");
  assert.equal(view.balance_due, 0);

  const total = (await admin.call("GET", `/admin/customers?q=${encodeURIComponent(email)}`)).body.customers[0].total_spent;
  assert.equal(total, 20000, "lifetime spend is not inflated by the charged currency");

  // Partially paid order: the balance must still show what is outstanding.
  const partial = seedRequest({ total: 20000, paid: 6000, received: 9_000_000 });
  const partialView = getDevelopmentRequestDetail(partial);
  assert.equal(partialView.paid_amount, 6000);
  assert.equal(partialView.balance_due, 14000);
});

test("staff may record refunds but not reverse them (Q4-e); an admin can reverse a staff refund", async () => {
  const staffId = one("SELECT id FROM users WHERE email = ?", "refund-http-staff@example.com").id;
  const req = seedRequest({ total: 20000 });
  assert.equal((await record(staff, req, { amount: 5000, reason: "staff refund" })).status, 201);
  const refundId = all("SELECT id FROM request_refunds WHERE request_id = ?", req)[0].id;
  assert.equal(one("SELECT actor_id FROM request_refunds WHERE id = ?", refundId).actor_id, staffId);
  assert.equal((await staff.call("POST", `/admin/development-requests/${req}/refunds/${refundId}/reverse`)).status, 403);
  assert.equal(one("SELECT reversed_at FROM request_refunds WHERE id = ?", refundId).reversed_at, null, "still active");
  assert.equal((await admin.call("POST", `/admin/development-requests/${req}/refunds/${refundId}/reverse`)).status, 200);

  const inv = seedInvoice({ amount: 3000 });
  assert.equal((await recordInv(staff, inv, { amount: 1000, reason: "staff refund" })).status, 201);
  const invRefund = all("SELECT id FROM invoice_refunds WHERE invoice_id = ?", inv)[0].id;
  assert.equal((await staff.call("POST", `/admin/invoices/${inv}/refunds/${invRefund}/reverse`)).status, 403);
  assert.equal((await admin.call("POST", `/admin/invoices/${inv}/refunds/${invRefund}/reverse`)).status, 200);
  assert.ok(one("SELECT 1 AS x FROM audit_logs WHERE actor_id = ? AND action LIKE '%refund%'", staffId));
});

// E5a – the daily revenue series is net of refunds, on the day each refund was recorded.
test("daily revenue subtracts refunds on the refund date (websites and invoices); reversal removes it; totals still agree", async () => {
  const dayOf = (offset) => new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
  const daily = async () => {
    const body = (await admin.call("GET", "/admin/stats?days=30")).body;
    return { byDay: Object.fromEntries(body.daily.map((d) => [d.day, d.revenue])), total: body.totals.revenue };
  };
  const before = await daily();

  // A website paid 5 days ago and an invoice paid 4 days ago.
  const req = seedRequest({ total: 20000 });
  db.prepare("UPDATE payments SET verified_at = ? WHERE request_id = ?").run(`${dayOf(5)}T10:00:00.000Z`, req);
  const inv = seedInvoice({ amount: 3000 });
  db.prepare("UPDATE invoice_payments SET verified_at = ? WHERE invoice_id = ?").run(`${dayOf(4)}T10:00:00.000Z`, inv);
  const paid = await daily();
  assert.equal(paid.byDay[dayOf(5)] - before.byDay[dayOf(5)], 20000);
  assert.equal(paid.byDay[dayOf(4)] - before.byDay[dayOf(4)], 3000);

  // Refund the website today and the invoice two days ago (back-dated), through the real endpoints.
  assert.equal((await record(admin, req, { amount: 5000, reason: "partial" })).status, 201);
  assert.equal((await recordInv(admin, inv, { amount: 1000, reason: "partial" })).status, 201);
  const invRefund = one("SELECT id FROM invoice_refunds WHERE invoice_id = ?", inv).id;
  db.prepare("UPDATE invoice_refunds SET created_at = ? WHERE id = ?").run(`${dayOf(2)}T09:00:00.000Z`, invRefund);
  const refunded = await daily();
  assert.equal(refunded.byDay[dayOf(5)], paid.byDay[dayOf(5)], "the original payment day is untouched");
  assert.equal(refunded.byDay[dayOf(4)], paid.byDay[dayOf(4)]);
  assert.equal(refunded.byDay[dayOf(0)] - paid.byDay[dayOf(0)], -5000, "website refund lands today");
  assert.equal(refunded.byDay[dayOf(2)] - paid.byDay[dayOf(2)], -1000, "invoice refund lands on its own date");
  assert.equal(refunded.total - paid.total, -6000, "headline total moved by the same amount");

  // Reversing the website refund removes it from the series.
  const refundId = one("SELECT id FROM request_refunds WHERE request_id = ?", req).id;
  assert.equal((await admin.call("POST", `/admin/development-requests/${req}/refunds/${refundId}/reverse`)).status, 200);
  const reversed = await daily();
  assert.equal(reversed.byDay[dayOf(0)], paid.byDay[dayOf(0)]);
  assert.equal(reversed.byDay[dayOf(2)] - paid.byDay[dayOf(2)], -1000, "the other refund is unaffected");

  // A day with only refunds (no sales) is net-negative: the honest figure is returned, the chart draws it empty.
  assert.equal(before.byDay[dayOf(8)], 0, "no sales on that day");
  assert.equal((await recordInv(admin, inv, { amount: 500, reason: "old" })).status, 201);
  const oldRefund = db.prepare("SELECT MAX(id) AS id FROM invoice_refunds WHERE invoice_id = ?").get(inv).id;
  db.prepare("UPDATE invoice_refunds SET created_at = ? WHERE id = ?").run(`${dayOf(8)}T09:00:00.000Z`, oldRefund);
  assert.equal((await daily()).byDay[dayOf(8)], -500);
});

// E5b – the customer's invoice page shows only a refunded total.
test("customer invoice detail carries refunded_total (active refunds only) and never reasons or staff names", async () => {
  const email = "refund-http-customer@example.com";
  const inv = seedInvoice({ amount: 3000, email });
  const get = () => customer.call("GET", `/account/invoices/${inv}`);
  assert.equal((await get()).body.invoice.refunded_total, 0);

  assert.equal((await recordInv(admin, inv, { amount: 700, reason: "SECRET-REASON-ONE" })).status, 201);
  assert.equal((await recordInv(staff, inv, { amount: 300, reason: "SECRET-REASON-TWO" })).status, 201);
  const shown = await get();
  assert.equal(shown.status, 200);
  assert.equal(shown.body.invoice.refunded_total, 1000);
  const text = JSON.stringify(shown.body);
  assert.ok(!text.includes("SECRET-REASON"), "no reasons");
  assert.ok(!text.includes("refund-http-staff@example.com") && !text.includes("refund-http-admin@example.com"), "no staff identity");
  assert.equal(shown.body.refunds, undefined);
  assert.equal(shown.body.refundSummary, undefined);

  // Reversing the latest refund lowers the total; another customer's invoice is still not reachable.
  const latest = one("SELECT id FROM invoice_refunds WHERE invoice_id = ? ORDER BY id DESC", inv).id;
  assert.equal((await admin.call("POST", `/admin/invoices/${inv}/refunds/${latest}/reverse`)).status, 200);
  assert.equal((await get()).body.invoice.refunded_total, 700);
  const other = seedInvoice({ amount: 500, email: "someone-else@example.com" });
  assert.equal((await customer.call("GET", `/account/invoices/${other}`)).status, 404);
});
