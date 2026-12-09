import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-request-test-"));
process.env.SESSION_SECRET = "development-request-test-session-secret-123456";
process.env.SETTINGS_ENCRYPTION_KEY =
  "development-request-test-encryption-key-123456";
process.env.PADISITE_DATABASE_PATH = path.join(testDir, "test.sqlite");

const [
  { db },
  { initializeSchema },
  { createDevelopmentRequestToken, developmentRequestFromToken },
  { getDevelopmentRequestDetail },
  { customRequestController, customRequestSchemas },
  { customerController, customerSchemas },
  { checkoutController },
  { invoiceController },
  { settingsRepo },
  { fulfil },
  { decrypt },
] = await Promise.all([
  import("../src/db/connection.js"),
  import("../src/db/initialize.js"),
  import("../src/services/accessToken.service.js"),
  import("../src/services/order.service.js"),
  import("../src/controllers/customRequest.controller.js"),
  import("../src/controllers/customer.controller.js"),
  import("../src/controllers/checkout.controller.js"),
  import("../src/controllers/invoice.controller.js"),
  import("../src/repositories/settings.repo.js"),
  import("../src/services/fulfilment.service.js"),
  import("../src/utils/crypto.js"),
]);

initializeSchema();
after(() => {
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

function createRequest(source, reference) {
  return Number(
    db
      .prepare(
        `INSERT INTO development_requests
    (reference, source, name, email, project_name, currency, subtotal, total, status)
    VALUES (?, ?, 'Customer', 'customer@example.com', 'Website project', 'USD', 10000, 10000, ?)`,
      )
      .run(
        reference,
        source,
        source === "custom" ? "submitted" : "awaiting_payment",
      ).lastInsertRowid,
  );
}

test("website purchases and custom briefs share the development request table", () => {
  const websiteRequest = createRequest("website", "DR-WEBSITE-TEST");
  const customRequest = createRequest("custom", "DR-CUSTOM-TEST");
  const rows = db
    .prepare(
      "SELECT source, status FROM development_requests WHERE id IN (?, ?) ORDER BY id",
    )
    .all(websiteRequest, customRequest);

  assert.deepEqual(
    rows.map(({ source }) => source),
    ["website", "custom"],
  );
  assert.equal(rows[0].status, "awaiting_payment");
  assert.equal(rows[1].status, "submitted");
});

test("customers can delete unpaid requests but cannot delete paid requests", () => {
  const unpaidId = createRequest("custom", "DR-DELETE-UNPAID-TEST");
  customRequestController.deleteOwn(
    {
      params: { id: unpaidId },
      user: { id: 99, email: "customer@example.com" },
    },
    { json() {} },
  );
  assert.equal(
    db.prepare("SELECT 1 FROM development_requests WHERE id = ?").get(unpaidId),
    undefined,
  );

  const paidId = createRequest("custom", "DR-DELETE-PAID-TEST");
  db.prepare(
    `INSERT INTO payments
    (request_id, provider, tx_ref, status, amount_expected, currency)
    VALUES (?, 'manual_crypto', 'delete-paid-test', 'confirmed', 10000, 'USD')`,
  ).run(paidId);
  assert.throws(
    () =>
      customRequestController.deleteOwn(
        {
          params: { id: paidId },
          user: { id: 99, email: "customer@example.com" },
        },
        { json() {} },
      ),
    /received payment cannot be deleted/,
  );
  assert.ok(
    db.prepare("SELECT 1 FROM development_requests WHERE id = ?").get(paidId),
  );
});

test("customer access details are encrypted at rest and shown in the account detail", () => {
  const requestId = createRequest("custom", "DR-ENCRYPTED-ACCESS-INFO");
  const customerAccessInfo =
    "Email: client@example.com\nPassword: a test password";
  const body = customRequestSchemas.patch.parse({
    customer_access_info: customerAccessInfo,
  });
  customRequestController.patch(
    { params: { id: requestId }, body },
    { json() {} },
  );

  const encrypted = db
    .prepare(
      "SELECT customer_access_info_encrypted FROM development_requests WHERE id = ?",
    )
    .get(requestId).customer_access_info_encrypted;
  assert.notEqual(encrypted, customerAccessInfo);
  assert.equal(decrypt(encrypted), customerAccessInfo);

  let response;
  customerController.request(
    {
      params: { reference: "DR-ENCRYPTED-ACCESS-INFO" },
      user: { id: 99, email: "customer@example.com" },
    },
    {
      json(value) {
        response = value;
      },
    },
  );
  assert.equal(
    response.request.request.customer_access_info,
    customerAccessInfo,
  );
  assert.equal(
    "customer_access_info_encrypted" in response.request.request,
    false,
  );
});

test("URL-safe request references with underscores pass validation and load", () => {
  const reference = "DR-2026-EWQR5LU2_QO";
  createRequest("website", reference);

  assert.equal(
    customerSchemas.requestReference.parse({ reference }).reference,
    reference,
  );
  assert.equal(
    customRequestSchemas.referenceParam.parse({ reference }).reference,
    reference,
  );

  let response;
  customerController.request(
    {
      params: customerSchemas.requestReference.parse({ reference }),
      user: { id: 99, email: "customer@example.com" },
    },
    {
      json(value) {
        response = value;
      },
    },
  );
  assert.equal(response.request.request.reference, reference);
});

test("development request details retain marketplace site, hosting, and domain selections", () => {
  const requestId = createRequest("website", "DR-MARKETPLACE-DETAIL-TEST");
  const categoryId = Number(
    db
      .prepare("INSERT INTO categories (name, slug) VALUES (?, ?)")
      .run("Business", "business").lastInsertRowid,
  );
  const templateId = Number(
    db
      .prepare(
        "INSERT INTO templates (category_id, name, slug, status) VALUES (?, ?, ?, 'published')",
      )
      .run(categoryId, "Business website", "business-website").lastInsertRowid,
  );
  db.prepare(
    "INSERT INTO template_images (template_id, path, kind) VALUES (?, ?, 'thumbnail')",
  ).run(templateId, "/uploads/business-website.webp");
  db.prepare("UPDATE development_requests SET items_json = ? WHERE id = ?").run(
    JSON.stringify([
      {
        templateId,
        templateName: "Business website",
        slug: "business-website",
        lineTotal: 15000,
        services: [
          { type: "development", name: "Website development", price: 10000 },
        ],
        hosting: { name: "Starter", price: 3000 },
        domain: {
          name: "Domain registration (.com)",
          tld: ".com",
          price: 2000,
          termDays: 365,
        },
      },
    ]),
    requestId,
  );

  const [item] = getDevelopmentRequestDetail(requestId).items;
  assert.equal(item.template_url, "/business/business-website");
  assert.equal(item.thumbnail, "/uploads/business-website.webp");
  assert.equal(item.services[0].price, 10000);
  assert.deepEqual(item.hosting, { name: "Starter", price: 3000 });
  assert.deepEqual(item.domain, {
    name: "Domain registration (.com)",
    tld: ".com",
    price: 2000,
    term_days: 365,
  });
});

test("admin development request details expose related hosting and domain IDs", () => {
  const requestId = createRequest("website", "DR-RELATED-SERVICE-LINKS");
  const hostingId = Number(
    db
      .prepare(
        "INSERT INTO hosting_subscriptions (development_request_id, email, plan_name_snapshot) VALUES (?, ?, ?)",
      )
      .run(requestId, "customer@example.com", "Starter").lastInsertRowid,
  );
  const domainId = Number(
    db
      .prepare(
        "INSERT INTO domain_subscriptions (development_request_id, email, tld_snapshot) VALUES (?, ?, ?)",
      )
      .run(requestId, "customer@example.com", ".com").lastInsertRowid,
  );
  let response;

  customRequestController.detail(
    { params: { id: requestId } },
    {
      json(value) {
        response = value;
      },
    },
  );

  assert.equal(response.request.hosting_subscription_id, hostingId);
  assert.equal(response.request.domain_subscription_id, domainId);
  const hosting = db
    .prepare(
      "SELECT development_request_id, invoice_id FROM hosting_subscriptions WHERE id = ?",
    )
    .get(hostingId);
  const domain = db
    .prepare(
      "SELECT development_request_id, invoice_id FROM domain_subscriptions WHERE id = ?",
    )
    .get(domainId);
  assert.equal(hosting.development_request_id, requestId);
  assert.equal(hosting.invoice_id, null);
  assert.equal(domain.development_request_id, requestId);
  assert.equal(domain.invoice_id, null);
});

test("marketplace hosting selections create a hosting subscription on payment", () => {
  const requestId = createRequest("website", "DR-MARKETPLACE-HOSTING");
  const hostingPlanId = Number(
    db
      .prepare(
        "INSERT INTO hosting_plans (name, price, period_days) VALUES ('Marketplace hosting', 1000, 365)",
      )
      .run().lastInsertRowid,
  );
  db.prepare("UPDATE development_requests SET items_json = ? WHERE id = ?").run(
    JSON.stringify([
      {
        templateId: 7,
        templateName: "Business website",
        hostingPlanId,
        hosting: {
          id: hostingPlanId,
          name: "Marketplace hosting",
          price: 1000,
          siteNames: ["Business website"],
        },
      },
    ]),
    requestId,
  );
  const paymentId = Number(
    db
      .prepare(
        `INSERT INTO payments (request_id, provider, tx_ref, status, amount_expected, currency)
        VALUES (?, 'manual_crypto', 'marketplace-hosting-test', 'pending', 10000, 'USD')`,
      )
      .run(requestId).lastInsertRowid,
  );

  assert.equal(fulfil(requestId, paymentId).fulfilled, true);
  const hosting = db
    .prepare(
      `SELECT development_request_id, invoice_id, hosting_plan_id, plan_name_snapshot, site_name
      FROM hosting_subscriptions WHERE development_request_id = ?`,
    )
    .get(requestId);
  assert.equal(hosting.development_request_id, requestId);
  assert.equal(hosting.invoice_id, null);
  assert.equal(hosting.hosting_plan_id, hostingPlanId);
  assert.equal(hosting.plan_name_snapshot, "Marketplace hosting");
  assert.equal(hosting.site_name, "Business website");
});

test("website and custom payment links use the request payment page", () => {
  const websiteRequestId = createRequest("website", "DR-WEBSITE-LINK-TEST");
  let websiteLinks;
  customRequestController.paymentLinks(
    {
      params: { id: websiteRequestId },
      body: { quoteRevision: 0, paymentPlan: "split", finalOnly: false },
    },
    {
      json(value) {
        websiteLinks = value;
      },
    },
  );
  assert.match(websiteLinks.depositUrl, /\/request-payment\?token=/);
  assert.match(websiteLinks.finalUrl, /\/request-payment\?token=/);

  const customRequestId = createRequest("custom", "DR-CUSTOM-LINK-TEST");
  let customLinks;
  customRequestController.paymentLinks(
    {
      params: { id: customRequestId },
      body: { quoteRevision: 0, paymentPlan: "split", finalOnly: false },
    },
    {
      json(value) {
        customLinks = value;
      },
    },
  );
  assert.match(customLinks.depositUrl, /\/request-payment\?token=/);
});

test("payment decision parameters validate request and payment ids", () => {
  assert.deepEqual(
    customRequestSchemas.paymentActionParams.parse({
      id: "12",
      paymentId: "3",
    }),
    { id: 12, paymentId: 3 },
  );
  assert.throws(() =>
    customRequestSchemas.paymentActionParams.parse({
      id: "12",
      paymentId: "0",
    }),
  );
});

test("final manual payment review does not replace the project status", async () => {
  const requestId = createRequest("custom", "DR-FINAL-PAYMENT-REVIEW-TEST");
  db.prepare(
    "UPDATE development_requests SET status = 'in_progress', payment_plan = 'split', final_amount = 10000 WHERE id = ?",
  ).run(requestId);
  const paymentId = Number(
    db
      .prepare(
        `INSERT INTO payments
        (request_id, payment_stage, provider, tx_ref, status, amount_expected, currency)
        VALUES (?, 'final', 'manual_crypto', 'final-payment-review-test', 'pending', 10000, 'USD')`,
      )
      .run(requestId).lastInsertRowid,
  );
  const token = createDevelopmentRequestToken(requestId, 72, "final", 0);
  let response;

  await checkoutController.cryptoSubmitted(
    { body: { token } },
    {
      json(value) {
        response = value;
      },
    },
  );

  let request = db
    .prepare(
      "SELECT status, payment_confirmation_required FROM development_requests WHERE id = ?",
    )
    .get(requestId);
  assert.equal(request.status, "in_progress");
  assert.equal(request.payment_confirmation_required, 1);
  assert.equal(response.orderStatus, "in_progress");
  let reviewQueue;
  customRequestController.list(
    { query: { status: "confirm_payment" } },
    {
      json(value) {
        reviewQueue = value;
      },
    },
  );
  assert.ok(reviewQueue.requests.some((row) => row.id === requestId));

  assert.equal(fulfil(requestId, paymentId).fulfilled, true);
  request = db
    .prepare(
      "SELECT status, payment_confirmation_required FROM development_requests WHERE id = ?",
    )
    .get(requestId);
  assert.equal(request.status, "in_progress");
  assert.equal(request.payment_confirmation_required, 0);
  customRequestController.list(
    { query: { status: "confirm_payment" } },
    {
      json(value) {
        reviewQueue = value;
      },
    },
  );
  assert.ok(!reviewQueue.requests.some((row) => row.id === requestId));
});

test("reversing a manual payment approval clears access when no payments remain", async () => {
  const requestId = createRequest("custom", "DR-REVERSE-PAYMENT-TEST");
  const userId = Number(
    db
      .prepare("INSERT INTO users (email, name, role) VALUES (?, ?, 'admin')")
      .run("payment-review-admin@example.com", "Admin").lastInsertRowid,
  );
  db.prepare(
    "UPDATE development_requests SET status = 'in_progress', customer_access = 1, paid_at = ? WHERE id = ?",
  ).run(new Date().toISOString(), requestId);
  const paymentId = Number(
    db
      .prepare(
        `INSERT INTO payments
        (request_id, payment_stage, provider, tx_ref, status, amount_expected,
         amount_received, currency, flag, raw_response, verified_at)
         VALUES (?, 'initial', 'manual_crypto', 'reverse-payment-test', 'confirmed',
         10000, 10000, 'USD', 'manual_override', ?, ?)`,
      )
      .run(
        requestId,
        JSON.stringify({ submittedAt: new Date().toISOString() }),
        new Date().toISOString(),
      ).lastInsertRowid,
  );

  await customRequestController.paymentDecision(
    {
      params: { id: requestId, paymentId },
      body: { status: "failed" },
      user: { id: userId },
      ip: "127.0.0.1",
    },
    { json() {} },
  );

  const payment = db
    .prepare("SELECT status, is_confirmed, flag FROM payments WHERE id = ?")
    .get(paymentId);
  const request = db
    .prepare(
      "SELECT status, customer_access, paid_at, initial_payment_confirmed FROM development_requests WHERE id = ?",
    )
    .get(requestId);
  assert.equal(payment.status, "failed");
  assert.equal(payment.is_confirmed, 0);
  assert.equal(payment.flag, "manual_rejected");
  assert.equal(request.status, "awaiting_payment");
  assert.equal(request.customer_access, 0);
  assert.equal(request.paid_at, null);
  assert.equal(request.initial_payment_confirmed, 0);
});

test("confirmed payments update request stages and token scope", () => {
  const requestId = createRequest("custom", "DR-TOKEN-TEST");
  const token = createDevelopmentRequestToken(requestId, 72, "initial", 0);
  const request = developmentRequestFromToken(token);

  assert.equal(request.id, requestId);
  assert.equal(request.token_stage, "initial");
  db.prepare(
    `INSERT INTO payments
    (request_id, payment_stage, provider, tx_ref, amount_expected, currency, status)
    VALUES (?, 'initial', 'manual_crypto', 'request-payment-confirmed', 3000, 'USD', 'confirmed')`,
  ).run(requestId);

  const paymentState = db
    .prepare(
      `SELECT initial_payment_confirmed, initial_payment_status
    FROM development_requests WHERE id = ?`,
    )
    .get(requestId);
  assert.equal(paymentState.initial_payment_confirmed, 1);
  assert.equal(paymentState.initial_payment_status, "paid");
});

test("account details provide fresh links for each due payment plan", () => {
  const user = { id: 1, email: "customer@example.com" };
  const fullRequestId = createRequest("website", "DR-ACCOUNT-FULL-TEST");
  let fullResponse;
  customerController.request(
    { params: { reference: "DR-ACCOUNT-FULL-TEST" }, user },
    {
      json(value) {
        fullResponse = value;
      },
    },
  );
  const fullToken = new URL(fullResponse.paymentLinks.fullUrl).searchParams.get(
    "token",
  );
  assert.equal(developmentRequestFromToken(fullToken).token_stage, "full");
  assert.match(fullResponse.paymentLinks.fullUrl, /\/request-payment\?token=/);
  assert.equal(fullResponse.paymentLinks.depositUrl, "");
  db.prepare(
    `INSERT INTO payments
    (request_id, payment_stage, provider, tx_ref, amount_expected, currency, status)
    VALUES (?, 'full', 'manual_crypto', 'account-full-confirmed', 10000, 'USD', 'confirmed')`,
  ).run(fullRequestId);
  let confirmedResponse;
  customerController.request(
    { params: { reference: "DR-ACCOUNT-FULL-TEST" }, user },
    {
      json(value) {
        confirmedResponse = value;
      },
    },
  );
  assert.equal(confirmedResponse.paymentLinks.fullUrl, "");

  const splitRequestId = createRequest("website", "DR-ACCOUNT-SPLIT-TEST");
  db.prepare(
    "UPDATE development_requests SET payment_plan = 'split', deposit_amount = 4000, final_amount = 6000 WHERE id = ?",
  ).run(splitRequestId);
  let splitResponse;
  customerController.request(
    { params: { reference: "DR-ACCOUNT-SPLIT-TEST" }, user },
    {
      json(value) {
        splitResponse = value;
      },
    },
  );
  const initialToken = new URL(
    splitResponse.paymentLinks.depositUrl,
  ).searchParams.get("token");
  const finalToken = new URL(
    splitResponse.paymentLinks.finalUrl,
  ).searchParams.get("token");
  assert.equal(
    developmentRequestFromToken(initialToken).token_stage,
    "initial",
  );
  assert.equal(developmentRequestFromToken(finalToken).token_stage, "final");
  assert.ok(fullRequestId > 0);
});

test("quote payment links are scoped to the shared request and quote revision", () => {
  const requestId = createRequest("custom", "DR-LINKS-TEST");
  const body = customRequestSchemas.paymentLinks.parse({
    quoteRevision: 1,
    paymentPlan: "split",
    finalOnly: false,
  });
  let links;
  customRequestController.paymentLinks(
    { params: { id: requestId }, body },
    {
      json(value) {
        links = value;
      },
    },
  );

  const depositToken = new URL(links.depositUrl).searchParams.get("token");
  const finalToken = new URL(links.finalUrl).searchParams.get("token");
  assert.equal(
    developmentRequestFromToken(depositToken).token_stage,
    "initial",
  );
  assert.equal(
    developmentRequestFromToken(depositToken).token_quote_revision,
    1,
  );
  assert.equal(developmentRequestFromToken(finalToken).token_stage, "final");
  assert.equal(developmentRequestFromToken(finalToken).id, requestId);
});

test("hosting and domain checkout creates an invoice instead of a development request", async () => {
  const hostingPlanId = Number(
    db
      .prepare(
        "INSERT INTO hosting_plans (name, price, period_days) VALUES ('Checkout hosting', 3000, 365)",
      )
      .run().lastInsertRowid,
  );
  const domainPlanId = Number(
    db
      .prepare(
        "INSERT INTO domain_plans (tld, price) VALUES ('.checkout', 2000)",
      )
      .run().lastInsertRowid,
  );
  settingsRepo.set("crypto_enabled", "1");
  settingsRepo.set(
    "crypto_wallets",
    JSON.stringify([{ currency: "USDT", network: "TRC20", address: "TTestWallet123" }]),
  );
  const requestsBefore = db
    .prepare("SELECT COUNT(*) AS count FROM development_requests")
    .get().count;
  const invoicesBefore = db
    .prepare("SELECT COUNT(*) AS count FROM invoices")
    .get().count;
  let response;

  await checkoutController.pay(
    {
      body: {
        items: [{ hostingPlanId }, { domainPlanId }],
        email: "service-checkout@example.com",
        provider: "manual_crypto",
      },
      user: null,
    },
    {
      status() {
        return this;
      },
      json(value) {
        response = value;
      },
    },
  );

  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM development_requests").get()
      .count,
    requestsBefore,
  );
  const invoices = db
    .prepare(
      `SELECT i.* FROM invoices i
      JOIN checkout_items item ON item.invoice_id = i.id
      JOIN checkouts cart ON cart.id = item.checkout_id
      WHERE cart.reference = ? ORDER BY i.id`,
    )
    .all(response.orderNumber);
  assert.equal(invoices.length, 2);
  assert.ok(invoices.every((invoice) => invoice.email === "service-checkout@example.com"));
  assert.deepEqual(
    invoices.map((invoice) => invoice.amount).sort((a, b) => a - b),
    [2000, 3000],
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM invoices").get().count,
    invoicesBefore + 2,
  );
  assert.match(
    response.redirectUrl,
    /^http:\/\/localhost:5173\/checkout\/crypto\?token=/,
  );
  let adminInvoices;
  invoiceController.list(
    {},
    {
      json(value) {
        adminInvoices = value.invoices;
      },
    },
  );
  assert.ok(invoices.every((invoice) => adminInvoices.some((row) => row.id === invoice.id)));
});

test("FX quote converts the amount actually charged (invoices ignore the deposit option)", async () => {
  const hostingPlanId = Number(
    db
      .prepare(
        "INSERT INTO hosting_plans (name, price, period_days) VALUES ('FX quote hosting', 5000, 365)",
      )
      .run().lastInsertRowid,
  );
  settingsRepo.set("flutterwave_live_secret_key", "test-secret");
  settingsRepo.set("flutterwave_enabled", "1");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ result: "success", rates: { NGN: 1445.46 } }),
  });
  let response;
  try {
    await checkoutController.quote(
      {
        body: {
          items: [{ hostingPlanId }],
          provider: "flutterwave",
          paymentType: "deposit",
          countryCode: "NG",
        },
        user: null,
      },
      {
        set() {},
        json(value) {
          response = value;
        },
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(response.quote.total, 5000);
  // Hosting is an invoice item, so it is charged in full even when "deposit" is selected.
  assert.equal(response.fxQuote.amountMinor, Math.round(50 * 1445.46 * 100));
  assert.equal(response.fxQuote.minimumSatisfied, true);
});
