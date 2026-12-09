/**
 * Stage C3 (part 1) – authorization policy, read from the live router.
 *
 * No HTTP and no database rows: the router is walked, the guards that apply to every route are
 * collected (router-level `use(...)` guards included, in registration order) and the REAL guard
 * functions are executed against anonymous, customer, staff, admin and unknown-role users.
 * The tables below are the intended policy. A new route that is not listed, a route that loses
 * its guard, or a guard that is widened or narrowed fails this file.
 *
 * Companion: authorization-http.test.js sends real requests through the whole app.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-authz-policy-test-"));
Object.assign(process.env, {
  NODE_ENV: "test",
  APP_URL: "http://localhost:5173",
  SESSION_SECRET: "authz-policy-test-session-secret-1234567890",
  SETTINGS_ENCRYPTION_KEY: "authz-policy-test-encryption-key-1234567890",
  PADISITE_DATABASE_PATH: path.join(testDir, "test.sqlite"),
});

const { default: routes } = await import("../src/routes/index.js");
const { db } = await import("../src/db/connection.js");
const { requireAuth, requireRole } = await import("../src/middleware/auth.js");

after(() => {
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

/* ---- the router, with the guards that apply to each route ---- */

const registered = [];
(function walk(router, prefix, inherited) {
  const guards = [...inherited]; // guards registered so far in this router also protect nested routers below them
  for (const layer of router.stack) {
    if (layer.route) {
      const own = layer.route.stack.map((s) => s.handle).filter((h) => h.guard);
      for (const method of Object.keys(layer.route.methods)) {
        const fullPath = prefix + layer.route.path;
        registered.push({
          key: `${method.toUpperCase()} ${fullPath}`,
          path: fullPath,
          guards: [...guards, ...own],
        });
      }
    } else if (layer.handle.stack) {
      walk(layer.handle, prefix + (String(layer.regexp).includes("admin") ? "/admin" : ""), guards);
    } else if (layer.handle.guard) {
      guards.push(layer.handle);
    }
  }
})(routes, "", []);

const adminRoutes = registered.filter((r) => r.path.startsWith("/admin/"));
const accountRoutes = registered.filter((r) => r.path.startsWith("/account/"));
const otherRoutes = registered.filter((r) => !adminRoutes.includes(r) && !accountRoutes.includes(r));

/** Runs a route's guards in order. Resolves to "pass" or the HTTP status of the first refusal. */
function outcome(route, user) {
  for (const guard of route.guards) {
    let result = "pass";
    guard({ user }, {}, (err) => {
      if (err) result = err.status;
    });
    if (result !== "pass") return result;
  }
  return "pass";
}

const ANON = undefined;
const CUSTOMER = { id: 1, role: "customer" };
const STAFF = { id: 2, role: "staff" };
const ADMIN = { id: 3, role: "admin" };

/* ---- the intended policy ---- */

/** /admin routes only an admin may call. Every other /admin route is open to staff as well. */
const ADMIN_ONLY = [
  "PATCH /admin/users/:id/status",
  "DELETE /admin/staff/:id",
  "PATCH /admin/staff/:id/role",
  "POST /admin/development-requests/:id/payments/:paymentId/decision",
  "POST /admin/development-requests/:id/refunds/:refundId/reverse",
  "GET /admin/customers/export",
  "POST /admin/invoices/:id/payments/:paymentId/decision",
  "POST /admin/invoices/:id/refunds/:refundId/reverse",
  "DELETE /admin/invoices/:id",
  "DELETE /admin/hosting/:id",
  "DELETE /admin/domains/:id",
  "POST /admin/staff",
  "GET /admin/audit-logs",
  "GET /admin/emails",
  "GET /admin/emails/:id",
  "POST /admin/emails/:id/resend",
  "GET /admin/settings",
  "PUT /admin/settings",
  "GET /admin/settings/backup",
  "POST /admin/settings/telegram/test",
  "POST /admin/settings/visitor-telegram/test",
  "POST /admin/settings/logo",
  "POST /admin/settings/logo-dark",
  "POST /admin/settings/favicon",
  "POST /admin/settings/crypto-wallet-icon",
];

/**
 * Routes with no guard outside /admin and /account. Each is public on purpose: catalogue, guest
 * checkout and payment links (authorised by an access token or reference instead of a session),
 * the auth endpoints themselves, and the cron hook (authorised by CRON_SECRET inside the handler).
 */
const PUBLIC = [
  "GET /health",
  "GET /settings/public",
  "POST /visitors/track",
  "GET /pages/:slug",
  "POST /development-requests",
  "GET /categories",
  "GET /hosting-plans",
  "GET /domain-plans",
  "GET /templates",
  "GET /templates/:slug",
  "POST /internal/run-jobs",
  "GET /auth/me",
  "POST /auth/register",
  "POST /auth/login",
  "POST /auth/logout",
  "POST /auth/verify-email",
  "POST /auth/resend-verification",
  "POST /auth/forgot-password",
  "POST /auth/reset-password",
  "GET /checkout/options",
  "GET /invoices/access",
  "POST /invoices/quote",
  "POST /invoices/pay",
  "GET /development-requests/payment-access",
  "POST /development-requests/payment-quote",
  "POST /development-requests/payment-pay",
  "POST /invoices/crypto-submitted",
  "POST /invoices/crypto-retry",
  "POST /checkout/quote",
  "POST /checkout/pay",
  "GET /development-requests/status",
  "POST /development-requests/crypto-start",
  "POST /development-requests/crypto-submitted",
  "POST /development-requests/crypto-retry",
  "GET /development-requests/access",
  "POST /development-requests/request-access",
  "GET /development-requests/:reference",
];

/* ---- tests ---- */

test("the router walk finds every route (139 in total, 92 under /admin, 10 under /account)", () => {
  assert.equal(registered.length, 139);
  assert.equal(adminRoutes.length, 92);
  assert.equal(accountRoutes.length, 10);
  assert.equal(new Set(registered.map((r) => r.key)).size, registered.length, "no duplicate method+path");
});

test("every /admin route is guarded by a role guard that lists only staff and/or admin", () => {
  for (const route of adminRoutes) {
    assert.ok(route.guards.length > 0, `${route.key} has no guard`);
    for (const guard of route.guards) {
      assert.ok(Array.isArray(guard.guard.roles), `${route.key}: requireAuth alone would let customers in`);
      assert.ok(
        guard.guard.roles.every((role) => role === "admin" || role === "staff"),
        `${route.key}: guard allows ${guard.guard.roles}`,
      );
    }
  }
});

test("/admin: anonymous gets 401, a customer 403, an unknown role 403; staff and admin follow the policy table", () => {
  const adminOnly = new Set(ADMIN_ONLY);
  for (const route of adminRoutes) {
    assert.equal(outcome(route, ANON), 401, `${route.key} anonymous`);
    assert.equal(outcome(route, CUSTOMER), 403, `${route.key} customer`);
    assert.equal(outcome(route, { id: 9, role: "owner" }), 403, `${route.key} unknown role`);
    assert.equal(outcome(route, { id: 9 }), 403, `${route.key} user without a role`);
    assert.equal(outcome(route, ADMIN), "pass", `${route.key} admin`);
    assert.equal(
      outcome(route, STAFF),
      adminOnly.has(route.key) ? 403 : "pass",
      `${route.key} staff`,
    );
  }
});

test("the admin-only list is exactly the policy table (25 routes); nothing was widened or narrowed", () => {
  const actual = adminRoutes.filter((r) => outcome(r, STAFF) === 403).map((r) => r.key);
  assert.deepEqual(actual.sort(), [...ADMIN_ONLY].sort());
  assert.equal(ADMIN_ONLY.length, 25);
  assert.equal(adminRoutes.length - ADMIN_ONLY.length, 67, "67 routes are open to staff and admin");
});

test("/account: every route needs a session; anonymous 401, any signed-in role passes", () => {
  for (const route of accountRoutes) {
    assert.equal(outcome(route, ANON), 401, `${route.key} anonymous`);
    for (const user of [CUSTOMER, STAFF, ADMIN]) assert.equal(outcome(route, user), "pass", route.key);
  }
});

test("outside /admin and /account only the listed routes are unguarded (a new open route fails here)", () => {
  const open = otherRoutes.filter((r) => r.guards.length === 0).map((r) => r.key);
  assert.deepEqual(open.sort(), [...PUBLIC].sort());
  assert.equal(otherRoutes.length, PUBLIC.length, "every non-admin, non-account route is in the public table");
});

test("no state-changing admin route is reachable by GET (reads never mutate)", () => {
  const mutatingByGet = adminRoutes.filter((r) => r.key.startsWith("GET ") && /\/(delete|remove|resend|renew|decision)\b/.test(r.path));
  assert.deepEqual(mutatingByGet.map((r) => r.key), []);
});

test("guard behaviour: requireRole and requireAuth refuse a missing user and an empty role set", () => {
  const run = (guard, user) => {
    let result = "pass";
    guard({ user }, {}, (err) => err && (result = err.status));
    return result;
  };
  assert.equal(run(requireAuth, undefined), 401);
  assert.equal(run(requireAuth, null), 401);
  assert.equal(run(requireAuth, { role: "customer" }), "pass");
  assert.equal(run(requireRole("admin"), undefined), 401);
  assert.equal(run(requireRole(), { role: "admin" }), 403, "a guard with no roles lets nobody in");
  assert.equal(run(requireRole("admin", "staff"), { role: "Admin" }), 403, "role names are case-sensitive");
  assert.equal(run(requireRole("admin"), { role: ["admin"] }), 403, "a role must be the exact string");
});
