/**
 * Stage C3 (part 2) – customers cannot see or change each other's orders and invoices.
 *
 * The /account handlers are plain (req, res) functions, so the REAL controllers run here against a
 * real SQLite database holding two customers (and an admin), without going through Express. The
 * guards that put `req.user` there are covered by authorization-policy.test.js and auth.test.js.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-isolation-test-"));
Object.assign(process.env, {
  NODE_ENV: "test",
  APP_URL: "http://localhost:5173",
  SESSION_SECRET: "isolation-test-session-secret-1234567890",
  SETTINGS_ENCRYPTION_KEY: "isolation-test-encryption-key-1234567890",
  PADISITE_DATABASE_PATH: path.join(testDir, "test.sqlite"),
});

const { db } = await import("../src/db/connection.js");
const { initializeSchema } = await import("../src/db/initialize.js");
const { usersRepo } = await import("../src/repositories/users.repo.js");
const { customerController } = await import("../src/controllers/customer.controller.js");
const { invoiceController } = await import("../src/controllers/invoice.controller.js");
const { customRequestController } = await import("../src/controllers/customRequest.controller.js");

initializeSchema();

after(() => {
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

/** Runs a handler like the router would: resolves to {body} or {status} when it throws an AppError. */
function call(handler, { user, params = {}, body = {}, query = {} }) {
  const res = { body: undefined, json(value) { this.body = value; return this; } };
  try {
    handler({ user, params, body, query }, res);
    return { body: res.body };
  } catch (err) {
    if (typeof err.status !== "number") throw err; // only HTTP errors are an "answer"
    return { status: err.status };
  }
}

const alice = usersRepo.create({ email: "alice@example.com", name: "Alice", verified: true });
const bob = usersRepo.create({ email: "bob@example.com", name: "Bob", verified: true });
const staff = usersRepo.create({ email: "staff@example.com", name: "Staff", role: "staff", verified: true });

const insertRequest = (ref, userId, email) =>
  db
    .prepare(
      `INSERT INTO development_requests
       (reference, source, user_id, name, email, project_name, currency, subtotal, total)
       VALUES (?, 'website', ?, 'Customer', ?, 'Website', 'USD', 5000, 5000)`,
    )
    .run(ref, userId, email).lastInsertRowid;
const insertInvoice = (ref, userId, email) =>
  db
    .prepare(
      `INSERT INTO invoices (reference, user_id, name, email, amount, currency)
       VALUES (?, ?, 'Customer', ?, 5000, 'USD')`,
    )
    .run(ref, userId, email).lastInsertRowid;
const exists = (table, id) => !!db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id);

const aliceRequest = insertRequest("DR-ISO-ALICE", alice.id, alice.email);
const bobRequest = insertRequest("DR-ISO-BOB", bob.id, bob.email);
const aliceInvoice = insertInvoice("INV-ISO-ALICE", alice.id, alice.email);
const bobInvoice = insertInvoice("INV-ISO-BOB", bob.id, bob.email);

test("a customer's request list contains only their own requests", () => {
  const mine = call(customerController.requests, { user: alice });
  assert.deepEqual(mine.body.requests.map((r) => r.request.reference), ["DR-ISO-ALICE"]);
  const his = call(customerController.requests, { user: bob });
  assert.deepEqual(his.body.requests.map((r) => r.request.reference), ["DR-ISO-BOB"]);
});

test("opening another customer's request by its reference answers 404, not 403 (it does not confirm it exists)", () => {
  assert.equal(call(customerController.request, { user: alice, params: { reference: "DR-ISO-BOB" } }).status, 404);
  assert.equal(call(customerController.request, { user: alice, params: { reference: "DR-DOES-NOT-EXIST" } }).status, 404);
  assert.ok(call(customerController.request, { user: alice, params: { reference: "DR-ISO-ALICE" } }).body.request);
});

test("a customer cannot delete another customer's request; their own unpaid one can be deleted", () => {
  const denied = call(customRequestController.deleteOwn, { user: alice, params: { id: bobRequest } });
  assert.equal(denied.status, 404);
  assert.ok(exists("development_requests", bobRequest), "Bob's request is untouched");

  const own = insertRequest("DR-ISO-ALICE-2", alice.id, alice.email);
  assert.deepEqual(call(customRequestController.deleteOwn, { user: alice, params: { id: own } }).body, { ok: true });
  assert.ok(!exists("development_requests", own));
});

test("a request with a received payment cannot be deleted even by its owner", () => {
  const paid = insertRequest("DR-ISO-PAID", alice.id, alice.email);
  db.prepare(
    `INSERT INTO payments (request_id, provider, tx_ref, status, amount_expected, currency)
     VALUES (?, 'manual_crypto', 'iso-paid', 'confirmed', 5000, 'USD')`,
  ).run(paid);
  assert.equal(call(customRequestController.deleteOwn, { user: alice, params: { id: paid } }).status, 400);
  assert.ok(exists("development_requests", paid));
});

test("a customer's invoice list, detail and delete are limited to their own invoices", () => {
  const list = call(invoiceController.accountList, { user: alice });
  assert.deepEqual(list.body.invoices.map((i) => i.reference), ["INV-ISO-ALICE"]);

  assert.equal(call(invoiceController.accountDetail, { user: alice, params: { id: bobInvoice } }).status, 404);
  assert.ok(call(invoiceController.accountDetail, { user: alice, params: { id: aliceInvoice } }).body.invoice);

  assert.equal(call(invoiceController.deleteOwn, { user: alice, params: { id: bobInvoice } }).status, 404);
  assert.ok(exists("invoices", bobInvoice), "Bob's invoice is untouched");

  const own = insertInvoice("INV-ISO-ALICE-2", alice.id, alice.email);
  assert.deepEqual(call(invoiceController.deleteOwn, { user: alice, params: { id: own } }).body, { ok: true });
  assert.ok(!exists("invoices", own));
});

test("ownership also follows the email on the record (guest orders placed with the account's email)", () => {
  const guestRequest = insertRequest("DR-ISO-GUEST", null, alice.email);
  const guestInvoice = insertInvoice("INV-ISO-GUEST", null, alice.email);
  assert.ok(call(customerController.request, { user: alice, params: { reference: "DR-ISO-GUEST" } }).body.request);
  assert.ok(call(invoiceController.accountDetail, { user: alice, params: { id: guestInvoice } }).body.invoice);
  assert.equal(call(customerController.request, { user: bob, params: { reference: "DR-ISO-GUEST" } }).status, 404);
  assert.equal(call(invoiceController.accountDetail, { user: bob, params: { id: guestInvoice } }).status, 404);
  assert.equal(call(customRequestController.deleteOwn, { user: bob, params: { id: guestRequest } }).status, 404);
});

test("staff and admin accounts are customers on /account: they see only their own records there", () => {
  assert.deepEqual(call(customerController.requests, { user: staff }).body.requests, []);
  assert.equal(call(customerController.request, { user: staff, params: { reference: "DR-ISO-ALICE" } }).status, 404);
  assert.equal(call(invoiceController.accountDetail, { user: staff, params: { id: aliceInvoice } }).status, 404);
});

test("the public status lookup returns only the status fields, never contact details or amounts paid", () => {
  const res = call(customRequestController.publicStatus, { params: { reference: "DR-ISO-ALICE" } });
  assert.deepEqual(
    Object.keys(res.body.request).sort(),
    ["currency", "project_name", "project_type", "quoted_amount", "reference", "status", "updated_at"],
  );
  assert.equal(call(customRequestController.publicStatus, { params: { reference: "DR-NOPE" } }).status, 404);
});
