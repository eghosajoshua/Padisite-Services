/**
 * Stage C1 – error responses, validation, route inventory and SMTP host handling, over real HTTP.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { request } from "node:http";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-api-errors-test-"));
Object.assign(process.env, {
  NODE_ENV: "test",
  APP_URL: "http://localhost:5173",
  SESSION_SECRET: "api-errors-test-session-secret-1234567890",
  SETTINGS_ENCRYPTION_KEY: "api-errors-test-encryption-key-1234567890",
  PADISITE_DATABASE_PATH: path.join(testDir, "test.sqlite"),
});

const { createApp } = await import("../src/app.js");
const { db } = await import("../src/db/connection.js");
const { default: routes } = await import("../src/routes/index.js");
const { authService } = await import("../src/services/auth.service.js");
const { usersRepo } = await import("../src/repositories/users.repo.js");
const { settingsRepo } = await import("../src/repositories/settings.repo.js");
const { sendEmail } = await import("../src/services/email/index.js");
const { default: nodemailer } = await import("nodemailer");
const { default: bcrypt } = await import("bcryptjs");

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;

after(() => {
  server.closeAllConnections();
  server.close();
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

const admin = usersRepo.create({ email: "admin@example.com", role: "admin", verified: true });
const session = authService.createSession(admin, {});

async function call(method, url, { body, raw, headers = {}, signedIn = true } = {}) {
  const res = await fetch(base + url, {
    method,
    signal: AbortSignal.timeout(3000), // a handler that never answers must fail the test
    headers: {
      ...(signedIn
        ? { cookie: `pp_session=${session.token}`, "x-csrf-token": session.csrfToken }
        : {}),
      ...(body !== undefined || raw !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const coupon = (code) => ({ code, type: "percent", value: 10 });

test("a duplicate value answers 409 ALREADY_EXISTS (create and update), not 500", async () => {
  const first = await call("POST", "/admin/coupons", { body: coupon("SAVE10") });
  assert.equal(first.status, 201);
  const again = await call("POST", "/admin/coupons", { body: coupon("SAVE10") });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, "ALREADY_EXISTS");

  const other = await call("POST", "/admin/coupons", { body: coupon("OTHER") });
  const renamed = await call("PUT", `/admin/coupons/${other.body.item.id}`, { body: coupon("SAVE10") });
  assert.equal(renamed.status, 409);
});

test("a foreign key violation answers 409 CONSTRAINT and is logged", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const res = await call("POST", "/admin/services", {
    body: { name: "Setup", price: 100, template_id: 999999 },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, "CONSTRAINT");
  assert.equal(warn.mock.callCount(), 1);
});

test("invalid input answers 422 VALIDATION_ERROR with per-field messages", async () => {
  const res = await call("POST", "/admin/coupons", { body: { code: "x", type: "percent", value: 500 } });
  assert.equal(res.status, 422);
  assert.equal(res.body.error.code, "VALIDATION_ERROR");
  assert.ok(res.body.error.fields.code);
});

test("unreadable requests answer 4xx in the standard shape", async (t) => {
  const error = t.mock.method(console, "error", () => {});
  const badJson = await call("POST", "/auth/login", { raw: "{nope", signedIn: false });
  assert.deepEqual([badJson.status, badJson.body.error.code], [400, "BAD_JSON"]);

  const charset = await call("POST", "/auth/login", {
    raw: "{}",
    signedIn: false,
    headers: { "content-type": "application/json; charset=latin9" },
  });
  assert.deepEqual([charset.status, charset.body.error.code], [415, "BAD_REQUEST"]);

  const badPath = await call("GET", "/pages/%E0%A4%A");
  assert.deepEqual([badPath.status, badPath.body.error.code], [400, "BAD_REQUEST"]);
  assert.equal(error.mock.callCount(), 0);
});

test("changing your own role answers with an error instead of hanging", async () => {
  const res = await call("PATCH", `/admin/staff/${admin.id}/role`, { body: { role: "staff" } });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.message, "You cannot change your own role.");
  const missing = await call("PATCH", "/admin/staff/999999/role", { body: { role: "staff" } });
  assert.equal(missing.status, 404);
});

test("a repeated ?status= on the admin request list is rejected, a single one still works", async () => {
  const repeated = await call("GET", "/admin/development-requests?status=a&status=b");
  assert.equal(repeated.status, 422);
  for (const query of ["", "?status=pending", "?status=confirm_payment"])
    assert.equal((await call("GET", `/admin/development-requests${query}`)).status, 200);
});

test("webhook rejections use the standard error shape", async () => {
  const res = await call("POST", "/webhooks/flutterwave", { body: {}, signedIn: false });
  assert.deepEqual([res.status, res.body.error.code], [503, "WEBHOOK_NOT_CONFIGURED"]);
  settingsRepo.set("flutterwave_sandbox", "true");
  settingsRepo.set("flutterwave_sandbox_webhook_hash", "expected-hash", { secret: true });
  const bad = await call("POST", "/webhooks/flutterwave", {
    body: {},
    signedIn: false,
    headers: { "verif-hash": "wrong" },
  });
  assert.deepEqual([bad.status, bad.body.error.code], [401, "BAD_SIGNATURE"]);
});

test("signing in works when the client sends no User-Agent header", async () => {
  usersRepo.create({
    email: "noagent@example.com",
    passwordHash: await bcrypt.hash("a-long-password", 4),
    verified: true,
  });
  const body = JSON.stringify({ email: "noagent@example.com", password: "a-long-password" });
  // node:http, unlike fetch, adds no User-Agent of its own.
  const status = await new Promise((resolve, reject) => {
    const req = request(`${base}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) },
    });
    req.on("response", (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on("error", reject);
    req.end(body);
  });
  assert.equal(status, 200);
});

/* ---- route inventory: a new route that skips validation or error handling fails here ---- */
const registered = [];
(function walk(router, prefix) {
  for (const layer of router.stack) {
    if (layer.route) {
      const handlers = layer.route.stack.map((s) => s.handle);
      for (const method of Object.keys(layer.route.methods))
        registered.push({ method: method.toUpperCase(), path: prefix + layer.route.path, handlers });
    } else if (layer.handle.stack) {
      walk(layer.handle, prefix + (String(layer.regexp).includes("admin") ? "/admin" : ""));
    }
  }
})(routes, "");
const name = (r) => `${r.method} ${r.path}`;

/** Mutating routes that take no JSON body (nothing, path ids only, or an image upload). */
const NO_BODY = new Set([
  "POST /internal/run-jobs",
  "POST /auth/logout",
  "POST /admin/templates/:id/images",
  "POST /admin/categories/:id/image",
  "POST /admin/invoices/:id/resend",
  "POST /admin/invoices/:id/link",
  "POST /admin/development-requests/:id/refunds/:refundId/reverse",
  "POST /admin/invoices/:id/refunds/:refundId/reverse",
  "POST /admin/emails/:id/resend",
  "POST /admin/settings/telegram/test",
  "POST /admin/settings/visitor-telegram/test",
  "POST /admin/settings/logo",
  "POST /admin/settings/logo-dark",
  "POST /admin/settings/favicon",
  "POST /admin/settings/crypto-wallet-icon",
]);

test("every POST/PUT/PATCH route validates its body, or is a listed no-body route", () => {
  const missing = registered
    .filter((r) => ["POST", "PUT", "PATCH"].includes(r.method))
    .filter((r) => !r.handlers.some((h) => h.validates === "body"))
    .map(name);
  assert.deepEqual(missing.sort(), [...NO_BODY].sort());
});

test("every route with a path parameter validates it (page slug is a plain lookup)", () => {
  const missing = registered
    .filter((r) => r.path.includes("/:") && !r.handlers.some((h) => h.validates === "params"))
    .map(name);
  assert.deepEqual(missing, ["GET /pages/:slug"]);
});

test("no route handler is a bare async function (Express 4 would never see its errors)", () => {
  assert.ok(registered.length > 100, "route walk found the routes");
  const bare = registered.filter((r) => r.handlers.at(-1).constructor.name === "AsyncFunction");
  assert.deepEqual(bare.map(name), []);
});

test("an SMTP host saved as a URL is still reduced to a bare host name when sending", async (t) => {
  const seen = [];
  t.mock.method(nodemailer, "createTransport", (options) => {
    seen.push(options);
    return { sendMail: async () => ({}) };
  });
  settingsRepo.set("email_provider", "smtp");
  settingsRepo.set("smtp_port", "465");
  for (const stored of ["https://mail.example.com", "mail.example.com:465/", "mail.example.com"]) {
    settingsRepo.set("smtp_host", stored);
    await sendEmail("verifyEmail", "someone@example.com", { name: "S", url: "http://x" });
  }
  assert.deepEqual(seen.map((o) => o.host), Array(3).fill("mail.example.com"));
  assert.equal(seen[0].secure, true);
});
