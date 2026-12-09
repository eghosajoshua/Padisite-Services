/**
 * Stage B1 – BUG-2 (owner decision Q3): hosting and domain plans that any order references cannot be deleted.
 * Runs over the real Express app. Covers: unused plans delete normally, each kind of reference blocks the delete
 * (development request, invoice, subscription) with a 409 PLAN_IN_USE and leaves the plan intact, the plan can be
 * switched off instead, the audit log records only real deletes, staff and admin alike, and that provisioning still works.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-plan-delete-test-"));
Object.assign(process.env, {
  NODE_ENV: "test",
  APP_URL: "http://localhost:5173",
  SESSION_SECRET: "plan-delete-test-session-secret-1234567890",
  SETTINGS_ENCRYPTION_KEY: "plan-delete-test-encryption-key-1234567890",
  BCRYPT_COST: "4",
  PADISITE_DATABASE_PATH: path.join(testDir, "test.sqlite"),
});

const { createApp } = await import("../src/app.js");
const { db } = await import("../src/db/connection.js");
const { initializeSchema } = await import("../src/db/initialize.js");
const { usersRepo } = await import("../src/repositories/users.repo.js");
const { fulfil } = await import("../src/services/fulfilment.service.js");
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
const one = (sql, ...v) => db.prepare(sql).get(...v);
const insert = (sql, ...v) => Number(db.prepare(sql).run(...v).lastInsertRowid);

async function signedIn(role, email) {
  usersRepo.create({ email, passwordHash: await bcrypt.hash(PASSWORD, 4), name: role, role, verified: true });
  const login = await fetch(base + "/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const { csrfToken } = await login.json();
  return async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      signal: AbortSignal.timeout(5000),
      headers: {
        cookie,
        "x-csrf-token": csrfToken,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}
const admin = await signedIn("admin", "plan-admin@example.com");
const staff = await signedIn("staff", "plan-staff@example.com");

let seq = 0;
const hostingPlan = (name = "Basic") =>
  insert("INSERT INTO hosting_plans (name, price, period_days) VALUES (?, 500, 30)", `${name} ${++seq}`);
const domainPlan = () => insert("INSERT INTO domain_plans (tld, price) VALUES (?, 1200)", `.t${++seq}`);
const request = (cols = "", vals = []) =>
  insert(
    `INSERT INTO development_requests (reference, source, name, email, project_name, currency, subtotal, total${cols})
     VALUES (?, 'website', 'Customer', 'customer@example.com', 'Site', 'USD', 1000, 1000${vals.map(() => ",?").join("")})`,
    `PD-${++seq}`, ...vals,
  );
const invoice = (cols = "", vals = []) =>
  insert(
    `INSERT INTO invoices (reference, name, email, amount, currency, status${cols})
     VALUES (?, 'Customer', 'customer@example.com', 1000, 'USD', 'paid'${vals.map(() => ",?").join("")})`,
    `PDI-${++seq}`, ...vals,
  );
const planExists = (table, id) => one(`SELECT 1 AS x FROM ${table} WHERE id = ?`, id) !== undefined;
const deleteAudits = (action) => one("SELECT COUNT(*) AS n FROM audit_logs WHERE action = ?", action).n;

test("an unused hosting plan and an unused domain plan delete normally", async () => {
  const h = hostingPlan();
  const d = domainPlan();
  assert.equal((await admin("DELETE", `/admin/hosting-plans/${h}`)).status, 200);
  assert.equal((await admin("DELETE", `/admin/domain-plans/${d}`)).status, 200);
  assert.equal(planExists("hosting_plans", h), false);
  assert.equal(planExists("domain_plans", d), false);
  assert.equal(deleteAudits("hosting-plans.delete"), 1);
  assert.equal(deleteAudits("domain-plans.delete"), 1);
});

const cases = [
  ["hosting", "hosting-plans", "hosting_plans", hostingPlan, [
    ["a development request", (id) => request(", hosting_plan_id", [id])],
    ["an invoice", (id) => invoice(", hosting_plan_id", [id])],
    ["a hosting subscription", (id) =>
      insert("INSERT INTO hosting_subscriptions (email, hosting_plan_id, plan_name_snapshot) VALUES ('c@example.com', ?, 'Basic')", id)],
  ]],
  ["domain", "domain-plans", "domain_plans", domainPlan, [
    ["a development request", (id) => request(", domain_plan_id", [id])],
    ["an invoice", (id) => invoice(", domain_plan_id", [id])],
    ["a domain subscription", (id) =>
      insert("INSERT INTO domain_subscriptions (email, domain_plan_id, tld_snapshot) VALUES ('c@example.com', ?, '.com')", id)],
  ]],
];
for (const [kind, route, table, makePlan, refs] of cases) {
  for (const [label, reference] of refs) {
    test(`a ${kind} plan used by ${label} cannot be deleted`, async () => {
      const plan = makePlan();
      reference(plan);
      const before = deleteAudits(`${route}.delete`);
      const res = await admin("DELETE", `/admin/${route}/${plan}`);
      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, "PLAN_IN_USE");
      assert.match(res.body.error.message, /Active/);
      assert.equal(planExists(table, plan), true, "plan untouched");
      assert.equal(deleteAudits(`${route}.delete`), before, "no delete audit entry for a refused delete");
    });
  }
}

test("a referenced plan can still be switched off (hidden) instead, then stays blocked from deletion", async () => {
  const plan = hostingPlan("Pro");
  request(", hosting_plan_id", [plan]);
  const put = await admin("PUT", `/admin/hosting-plans/${plan}`, { name: "Pro", price: 500, is_active: false });
  assert.equal(put.status, 200);
  assert.equal(one("SELECT is_active FROM hosting_plans WHERE id = ?", plan).is_active, 0);
  assert.equal((await admin("DELETE", `/admin/hosting-plans/${plan}`)).status, 409);
});

test("deleting a plan another plan's orders reference is unaffected: only the referenced plan is blocked", async () => {
  const used = hostingPlan();
  const free = hostingPlan();
  request(", hosting_plan_id", [used]);
  assert.equal((await admin("DELETE", `/admin/hosting-plans/${free}`)).status, 200);
  assert.equal((await admin("DELETE", `/admin/hosting-plans/${used}`)).status, 409);
});

test("deleting an unknown plan is 404; the guard applies to staff (who manage the catalog) as well as admins", async () => {
  assert.equal((await admin("DELETE", "/admin/hosting-plans/999999")).status, 404);
  const used = domainPlan();
  request(", domain_plan_id", [used]);
  assert.equal((await staff("DELETE", `/admin/domain-plans/${used}`)).status, 409);
  assert.equal(planExists("domain_plans", used), true);
  const free = domainPlan();
  assert.equal((await staff("DELETE", `/admin/domain-plans/${free}`)).status, 200);
});

// BUG-2 itself: the scenario from the old known-issues test, now prevented at the source.
test("BUG-2: an order for a plan can always be fulfilled because its plan cannot be deleted", async () => {
  const plan = hostingPlan();
  const req = request(", hosting_plan_id, hosting_name_snapshot, hosting_amount", [plan, "Basic", 500]);
  const paymentId = insert(
    "INSERT INTO payments (request_id, provider, tx_ref, status, amount_expected, currency) VALUES (?, 'flutterwave', ?, 'pending', 1000, 'USD')",
    req, `tx-bug2-${req}`,
  );
  assert.equal((await admin("DELETE", `/admin/hosting-plans/${plan}`)).status, 409);
  // The real payment-confirmed path: it creates the hosting subscription from the plan the order still references.
  assert.equal(fulfil(req, paymentId).fulfilled, true);
  assert.equal(one("SELECT COUNT(*) AS n FROM hosting_subscriptions WHERE development_request_id = ?", req).n, 1);
});
