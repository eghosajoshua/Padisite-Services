/**
 * Cart checkout.
 *
 * A customer pays for a cart ONCE (a single card charge or crypto transfer), but every item in it is
 * processed on its own:
 *   - each website  -> its own development request
 *   - each standalone hosting plan / domain -> its own invoice
 * Add-ons chosen inside a website (hosting, domain) stay inside that website's request.
 *
 * Data model (see schema.sql):
 *   checkouts / checkout_items   the cart and its members
 *   checkout_payments            the one real transaction with the provider
 *   payments / invoice_payments  per-item "shares" of that transaction (checkout_payment_id set),
 *                                so reviews, receipts and refunds stay per item
 *
 * Every function that touches money runs inside a transaction; provider calls happen outside of one.
 */
import { db, tx } from "../db/connection.js";
import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";
import { randomToken } from "../utils/crypto.js";
import { nowIso } from "../utils/time.js";
import { formatMoney } from "../utils/money.js";
import { quote } from "./pricing.service.js";
import { createDevelopmentRequest, getDevelopmentRequestDetail } from "./order.service.js";
import { depositPercent, providerConfig } from "./payment/config.js";
import {
  assertProviderAvailable,
  cardCharge,
  cryptoInstructions,
  parseRaw,
} from "./payment/helpers.js";
import * as flw from "./payment/flutterwave.js";
import {
  fulfil,
  fulfilInvoice,
  reverseInvoiceApproval,
  reverseRequestApproval,
} from "./fulfilment.service.js";
import {
  createCheckoutToken,
  createDevelopmentRequestToken,
} from "./accessToken.service.js";
import { createInvoiceToken } from "./invoiceToken.service.js";
import { sendEmail } from "./email/index.js";
import { notifyTelegram } from "./telegram.service.js";
import { authService } from "./auth.service.js";
import { usersRepo } from "../repositories/users.repo.js";

const ACTIVE = ["initiated", "pending"];
/** Columns copied from the cart-level payment onto each per-item share whenever they change. */
const MIRRORED = [
  "status",
  "raw_response",
  "flag",
  "pay_url",
  "pay_address",
  "pay_currency",
  "pay_expires_at",
  "last_checked_at",
];

// ---------------------------------------------------------------------------------------------
// Pricing helpers
// ---------------------------------------------------------------------------------------------

/**
 * Spreads the cart discount across lines in proportion to their price. Every line keeps at least one
 * minor unit so no item becomes free; rounding leftovers go to the earliest lines.
 */
export function splitDiscount(result) {
  const discounts = result.lines.map((line) =>
    Math.min(
      Math.max(0, line.lineTotal - 1),
      result.subtotal
        ? Math.floor((result.discountTotal * line.lineTotal) / result.subtotal)
        : 0,
    ),
  );
  let remaining =
    result.discountTotal - discounts.reduce((sum, value) => sum + value, 0);
  for (let i = 0; i < result.lines.length && remaining > 0; i += 1) {
    const room = Math.max(0, result.lines[i].lineTotal - 1 - discounts[i]);
    const take = Math.min(room, remaining);
    discounts[i] += take;
    remaining -= take;
  }
  if (remaining > 0)
    throw new AppError(
      422,
      "COUPON_INVALID",
      "The discount cannot be split across the items in your cart.",
    );
  return result.lines.map((line, i) => ({
    ...line,
    discountTotal: discounts[i],
    total: line.lineTotal - discounts[i],
  }));
}

/** Amount due now for one line: websites may pay a deposit, hosting/domain invoices are paid in full. */
function dueNow(line, paymentType, percent) {
  if (!line.templateId || paymentType !== "deposit" || percent <= 0)
    return line.total;
  return Math.min(
    line.total,
    Math.max(1, Math.ceil((line.total * percent) / 100)),
  );
}

/** What the customer is charged today for the whole cart (used by both the quote and the payment). */
export function cartPaymentAmount(quoteResult, paymentType) {
  const percent = depositPercent();
  return splitDiscount(quoteResult).reduce(
    (sum, line) => sum + dueNow(line, paymentType, percent),
    0,
  );
}

// ---------------------------------------------------------------------------------------------
// Creating a cart
// ---------------------------------------------------------------------------------------------

const newReference = (prefix) =>
  `${prefix}-${new Date().getFullYear()}-${randomToken(8).toUpperCase()}`;

function createWebsiteRecord({
  item,
  line,
  stage,
  due,
  email,
  phone,
  user,
  paymentType,
}) {
  const request = createDevelopmentRequest({
    items: [item],
    couponCode: null, // the coupon is applied to the whole cart, not re-applied per item
    email,
    phone,
    user,
    paymentType: stage === "initial" ? "deposit" : paymentType,
    notify: false,
  });
  const lines = request.quote.lines.map((requestLine) => ({
    ...requestLine,
    originalLineTotal: requestLine.lineTotal,
    lineTotal: line.total,
    discountTotal: line.discountTotal,
  }));
  const split = stage === "initial";
  db.prepare(
    `UPDATE development_requests SET subtotal = ?, discount_total = ?, total = ?,
       quoted_amount = ?, development_amount = ?, payment_plan = ?, deposit_amount = ?,
       final_amount = ?, items_json = ?, updated_at = ? WHERE id = ?`,
  ).run(
    line.lineTotal,
    line.discountTotal,
    line.total,
    line.total,
    line.total,
    split ? "split" : "full",
    split ? due : 0,
    split ? line.total - due : line.total,
    JSON.stringify(lines),
    nowIso(),
    request.orderId,
  );
  return {
    kind: "request",
    id: request.orderId,
    reference: request.orderNumber,
    name: line.templateName,
    amount: line.total,
    paymentAmount: due,
    paymentStage: stage,
  };
}

function createInvoiceRecord({ line, email, phone, user, currency }) {
  const reference = newReference("INV");
  const lines = [
    { description: line.templateName, amount: line.lineTotal },
    ...(line.discountTotal > 0
      ? [{ description: "Checkout discount", amount: -line.discountTotal }]
      : []),
  ];
  const id = Number(
    db
      .prepare(
        `INSERT INTO invoices
           (reference, user_id, name, email, phone, amount, currency, status, lines_json, description,
            hosting_plan_id, hosting_name_snapshot, domain_plan_id, domain_tld_snapshot)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'awaiting_payment', ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        reference,
        user?.id ?? null,
        user?.name || email.split("@")[0],
        email,
        phone || user?.phone || null,
        line.total,
        currency,
        JSON.stringify(lines),
        line.templateName,
        line.hosting?.id ?? null,
        line.hosting?.name ?? null,
        line.domain?.id ?? null,
        line.domain?.tld ?? null,
      ).lastInsertRowid,
  );
  return {
    kind: "invoice",
    id,
    reference,
    name: line.templateName,
    amount: line.total,
    paymentAmount: line.total,
    paymentStage: "full",
  };
}

/**
 * Turns a cart into a checkout plus one record per item. All-or-nothing: if anything fails nothing is
 * left behind.
 * @returns {{checkout: object, records: object[], accessToken: string}}
 */
export function createCheckout({
  items,
  couponCode,
  email,
  phone,
  user,
  paymentType,
}) {
  const customerEmail = user?.email ?? email;
  const created = tx(() => {
    const result = quote({ items, couponCode, email: customerEmail });
    if (result.total <= 0)
      throw new AppError(
        422,
        "ZERO_TOTAL",
        "The checkout total must be greater than zero.",
      );

    const percent = depositPercent();
    const records = splitDiscount(result).map((line, index) => {
      if (line.total <= 0)
        throw new AppError(
          422,
          "INVALID_CART",
          "Every item in the cart must have a positive total.",
        );
      if (!line.templateId)
        return createInvoiceRecord({
          line,
          email: customerEmail,
          phone,
          user,
          currency: result.currency,
        });
      const due = dueNow(line, paymentType, percent);
      return createWebsiteRecord({
        item: items[index],
        line,
        stage: due < line.total ? "initial" : "full",
        due,
        email: customerEmail,
        phone,
        user,
        paymentType,
      });
    });

    const paymentAmount = records.reduce((sum, r) => sum + r.paymentAmount, 0);
    // A one-item cart keeps its record's own reference so the customer sees a single order number.
    const reference =
      records.length === 1 ? records[0].reference : newReference("CB");
    const checkoutId = Number(
      db
        .prepare(
          `INSERT INTO checkouts
             (reference, user_id, email, currency, subtotal, discount_total, total, payment_amount, coupon_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          reference,
          user?.id ?? null,
          customerEmail,
          result.currency,
          result.subtotal,
          result.discountTotal,
          result.total,
          paymentAmount,
          result.coupon?.id ?? null,
        ).lastInsertRowid,
    );
    const addItem = db.prepare(
      `INSERT INTO checkout_items (checkout_id, request_id, invoice_id, amount, payment_stage, payment_amount)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const r of records)
      addItem.run(
        checkoutId,
        r.kind === "request" ? r.id : null,
        r.kind === "invoice" ? r.id : null,
        r.amount,
        r.paymentStage,
        r.paymentAmount,
      );
    if (result.coupon)
      db.prepare(
        "INSERT INTO coupon_redemptions (coupon_id, checkout_id, email) VALUES (?, ?, ?)",
      ).run(result.coupon.id, checkoutId, customerEmail);

    return {
      checkout: db
        .prepare("SELECT * FROM checkouts WHERE id = ?")
        .get(checkoutId),
      records,
      accessToken: createCheckoutToken(checkoutId, 48),
    };
  });

  for (const r of created.records.filter((record) => record.kind === "request"))
    void notifyTelegram(
      "new_request",
      `New website development request\nReference: ${r.reference}\nCustomer: ${customerEmail}\nTotal: ${formatMoney(r.amount, created.checkout.currency)}`,
    );
  return created;
}

// ---------------------------------------------------------------------------------------------
// Payment rows (cart-level transaction + per-item shares)
// ---------------------------------------------------------------------------------------------

const checkoutItems = (checkoutId) =>
  db
    .prepare("SELECT * FROM checkout_items WHERE checkout_id = ? ORDER BY id")
    .all(checkoutId);

const setClause = (values) =>
  Object.keys(values)
    .map((key) => `${key} = ?`)
    .join(", ");

/**
 * Updates the cart-level payment and (unless `mirror` is false) copies the shared columns onto every
 * per-item share. Settlement passes `mirror: false` because fulfilment confirms each share itself.
 */
function updateGroupPayment(groupId, values, { mirror = true } = {}) {
  const now = nowIso();
  db.prepare(
    `UPDATE checkout_payments SET ${setClause(values)}, updated_at = ? WHERE id = ?`,
  ).run(...Object.values(values), now, groupId);
  const shared = Object.fromEntries(
    Object.entries(values).filter(([key]) => MIRRORED.includes(key)),
  );
  if (!mirror || !Object.keys(shared).length) return;
  for (const table of ["payments", "invoice_payments"])
    db.prepare(
      `UPDATE ${table} SET ${setClause(shared)}, updated_at = ? WHERE checkout_payment_id = ?`,
    ).run(...Object.values(shared), now, groupId);
}

/** Splits `total` across `weights` so the parts add up exactly (remainder to the last part). */
function allocate(total, weights) {
  if (total == null) return weights.map(() => null);
  const sum = weights.reduce((a, b) => a + b, 0);
  let used = 0;
  return weights.map((weight, i) => {
    if (i === weights.length - 1) return total - used;
    const part = Math.round((total * weight) / sum);
    used += part;
    return part;
  });
}

/** Expires earlier unsubmitted attempts so only one live payment exists per cart. */
function supersedeAttempts(checkoutId) {
  for (const attempt of db
    .prepare(
      `SELECT id, raw_response FROM checkout_payments WHERE checkout_id = ? AND status IN ('initiated','pending')`,
    )
    .all(checkoutId)) {
    if (parseRaw(attempt.raw_response).submittedAt) continue; // under admin review: leave alone
    updateGroupPayment(attempt.id, { status: "expired" });
  }
}

function insertPayments({
  checkout,
  items,
  txRef,
  provider,
  charge,
  crypto,
  status,
}) {
  const now = nowIso();
  const group = db
    .prepare(
      `INSERT INTO checkout_payments
         (checkout_id, provider, tx_ref, status, amount_expected, currency,
          charged_amount, charged_currency, rate_used, pay_address, pay_amount, pay_currency, raw_response)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      checkout.id,
      provider,
      txRef,
      status,
      checkout.payment_amount,
      providerConfig().base,
      charge?.amountMinor ?? null,
      charge?.currency ?? null,
      charge?.rate ?? null,
      crypto?.pay_address ?? null,
      crypto?.pay_amount ?? null,
      crypto?.pay_currency ?? null,
      crypto?.raw_response ?? null,
    );
  const groupId = Number(group.lastInsertRowid);

  const weights = items.map((item) => item.payment_amount);
  const charged = allocate(charge?.amountMinor ?? null, weights);
  const cryptoShares = crypto
    ? weights.map((w) =>
        String(
          Number(
            ((Number(crypto.pay_amount) * w) / checkout.payment_amount).toFixed(
              12,
            ),
          ),
        ),
      )
    : weights.map(() => null);

  items.forEach((item, i) => {
    const common = [
      provider,
      `${txRef}-${i + 1}`,
      status,
      item.payment_amount,
      providerConfig().base,
      charged[i],
      charge?.currency ?? null,
      charge?.rate ?? null,
      groupId,
      crypto?.pay_address ?? null,
      cryptoShares[i],
      crypto?.pay_currency ?? null,
      crypto?.raw_response ?? null,
      now,
    ];
    if (item.request_id)
      db.prepare(
        `INSERT INTO payments
           (request_id, payment_stage, provider, tx_ref, status, amount_expected, currency,
            charged_amount, charged_currency, rate_used, checkout_payment_id,
            pay_address, pay_amount, pay_currency, raw_response, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(item.request_id, item.payment_stage, ...common);
    else
      db.prepare(
        `INSERT INTO invoice_payments
           (invoice_id, provider, tx_ref, status, amount_expected, currency,
            charged_amount, charged_currency, rate_used, checkout_payment_id,
            pay_address, pay_amount, pay_currency, raw_response, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(item.invoice_id, ...common);
  });
  return groupId;
}

/**
 * Starts the single payment for a cart.
 * @returns {{redirectUrl: string|null, paymentId: number}}
 */
export async function startCheckoutPayment({
  checkout,
  provider,
  email,
  name,
  phone,
  countryCode,
  fxQuoteToken,
  payCurrency,
  payNetwork,
  accessToken,
}) {
  assertProviderAvailable(provider);
  const items = checkoutItems(checkout.id);
  const txRef = `CK-${checkout.id}-${randomToken(6).replace(/[^A-Za-z0-9]/g, "x")}`;
  const appUrl = env.APP_URL.replace(/\/+$/, "");

  // Anything that can reject the request is resolved before a payment row exists.
  const charge =
    provider === "flutterwave"
      ? await cardCharge({
          amount: checkout.payment_amount,
          fxQuoteToken,
          countryCode,
        })
      : null;
  const crypto =
    provider === "manual_crypto"
      ? await cryptoInstructions({
          amount: checkout.payment_amount,
          payCurrency,
          payNetwork,
          baseCurrency: checkout.currency,
        })
      : null;

  const groupId = tx(() => {
    supersedeAttempts(checkout.id);
    return insertPayments({
      checkout,
      items,
      txRef,
      provider,
      charge,
      crypto,
      status: crypto ? "pending" : "initiated",
    });
  });

  if (crypto)
    return {
      redirectUrl: `${appUrl}/checkout/crypto?token=${encodeURIComponent(accessToken)}`,
      paymentId: groupId,
    };

  try {
    const { url } = await flw.createPayment({
      txRef,
      charge,
      email,
      phone,
      name,
      orderNumber: checkout.reference,
      returnUrl: `${appUrl}/checkout/return?token=${encodeURIComponent(accessToken)}`,
    });
    updateGroupPayment(groupId, { status: "pending", pay_url: url });
    return { redirectUrl: url, paymentId: groupId };
  } catch (error) {
    updateGroupPayment(groupId, { status: "failed" });
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------
// Settling a cart payment
// ---------------------------------------------------------------------------------------------

const childOf = (table, column, id, groupId) =>
  db
    .prepare(
      `SELECT * FROM ${table} WHERE ${column} = ? AND checkout_payment_id = ?`,
    )
    .get(id, groupId);

/**
 * Confirms the cart payment: every item gets its own confirmed payment and is fulfilled on its own.
 * Runs in one transaction, so a failure leaves the whole cart unpaid and the provider can retry.
 */
async function settle(group, normalized = {}, { flag = null } = {}) {
  const outcome = tx(() => {
    const checkout = db
      .prepare("SELECT * FROM checkouts WHERE id = ?")
      .get(group.checkout_id);
    const now = nowIso();
    updateGroupPayment(
      group.id,
      {
        status: "confirmed",
        verified_at: now,
        provider_reference:
          normalized.providerReference ?? group.provider_reference,
        amount_received: normalized.amountReceived ?? group.amount_received,
        pay_currency: normalized.payCurrency ?? group.pay_currency,
        raw_response: normalized.raw
          ? JSON.stringify(normalized.raw)
          : group.raw_response,
        flag: flag ?? normalized.flag ?? group.flag,
      },
      { mirror: false },
    );

    const results = [];
    for (const item of checkoutItems(checkout.id)) {
      const detail = {
        payCurrency: normalized.payCurrency,
        raw: normalized.raw,
        flag: flag ?? normalized.flag,
      };
      if (item.request_id) {
        const request = db
          .prepare("SELECT * FROM development_requests WHERE id = ?")
          .get(item.request_id);
        const share = childOf("payments", "request_id", request.id, group.id);
        if (["cancelled", "refunded"].includes(request.status)) {
          // Money arrived for an item that was cancelled meanwhile: keep it, flag it for staff.
          db.prepare(
            "UPDATE payments SET status = 'confirmed', flag = ?, updated_at = ? WHERE id = ?",
          ).run(`paid_after_${request.status}`, now, share.id);
          results.push({ item, request, needsReview: true });
          continue;
        }
        const done = fulfil(request.id, share.id, {
          ...detail,
          amountReceived: share.amount_expected,
        });
        results.push({ item, request, fulfilled: done.fulfilled });
        // Fully paid now (no deposit split): the combined email covers it, so suppress the later one.
        if (item.payment_stage === "full")
          db.prepare(
            "UPDATE development_requests SET paid_email_sent_at = COALESCE(paid_email_sent_at, ?) WHERE id = ?",
          ).run(now, request.id);
      } else {
        const invoice = db
          .prepare("SELECT * FROM invoices WHERE id = ?")
          .get(item.invoice_id);
        const share = childOf(
          "invoice_payments",
          "invoice_id",
          invoice.id,
          group.id,
        );
        const done = fulfilInvoice(invoice.id, share.id, {
          ...detail,
          amountReceived: share.amount_expected,
        });
        results.push({
          item,
          invoice,
          fulfilled: done.fulfilled,
          needsReview: done.needsReview,
        });
      }
    }

    // First time this cart is paid: close it and count the coupon exactly once.
    if (!checkout.paid_at) {
      db.prepare(
        "UPDATE checkouts SET status = 'paid', paid_at = ?, updated_at = ? WHERE id = ?",
      ).run(now, now, checkout.id);
      if (checkout.coupon_id)
        db.prepare(
          "UPDATE coupons SET used_count = used_count + 1 WHERE id = ?",
        ).run(checkout.coupon_id);
    }
    return { checkout, results };
  });

  await notifyCheckoutPaid(outcome.checkout.id);
  return {
    changed: true,
    fulfilled: true,
    needsReview: outcome.results.some((r) => r.needsReview),
  };
}

/**
 * Hosting / domain bought as add-ons of a website (brief 9.5): they stay on the website's request, so the
 * receipt lists them under that website instead of as separate items. Read from the request's own snapshot
 * (items_json) so a later plan rename or deletion does not change what the customer was sold.
 */
function websiteAddOns(itemsJson) {
  let lines;
  try {
    lines = JSON.parse(itemsJson || "[]");
  } catch {
    return [];
  }
  return lines.flatMap((line) => [
    ...(line.hosting?.name ? [line.hosting.name] : []),
    ...(line.domain?.name ? [line.domain.name] : []),
  ]);
}

const PAYMENT_METHODS = {
  flutterwave: "Card / bank (Flutterwave)",
  manual_crypto: "Cryptocurrency",
};
/** Payment method and the provider's reference for the receipt (brief 9.9 "payment details"). */
const paymentDetails = (group) =>
  group
    ? {
        method: PAYMENT_METHODS[group.provider] ?? group.provider,
        reference: group.provider_reference || group.tx_ref,
      }
    : null;

/** One email for the whole cart, listing each item with its own secure link. */
async function notifyCheckoutPaid(checkoutId) {
  try {
    const checkout = db
      .prepare("SELECT * FROM checkouts WHERE id = ?")
      .get(checkoutId);
    const rows = checkoutItems(checkoutId);
    const items = rows.map((row) => {
      if (row.request_id) {
        const request = db
          .prepare(
            "SELECT reference, project_name, total, items_json FROM development_requests WHERE id = ?",
          )
          .get(row.request_id);
        return {
          name: request.project_name,
          reference: request.reference,
          addOns: websiteAddOns(request.items_json),
          paid: row.payment_amount,
          balance: Math.max(0, row.amount - row.payment_amount),
          url: `${env.APP_URL}/request?token=${encodeURIComponent(createDevelopmentRequestToken(row.request_id, 72))}`,
        };
      }
      const invoice = db
        .prepare("SELECT reference, description FROM invoices WHERE id = ?")
        .get(row.invoice_id);
      return {
        name: invoice.description,
        reference: invoice.reference,
        paid: row.payment_amount,
        balance: 0,
        url: `${env.APP_URL}/invoice?token=${encodeURIComponent(createInvoiceToken(row.invoice_id))}`,
      };
    });
    const user = usersRepo.findByEmail(checkout.email);
    const needsAccount = !!user && !user.password_hash;
    const firstRequest = rows.find((row) => row.request_id)?.request_id ?? null;

    void notifyTelegram(
      "development_request_paid",
      `Cart paid (${items.length} item${items.length === 1 ? "" : "s"})\nReference: ${checkout.reference}\nCustomer: ${checkout.email}\nAmount: ${formatMoney(checkout.payment_amount, checkout.currency)}`,
    );
    await sendEmail(
      "checkoutPaid",
      checkout.email,
      {
        reference: checkout.reference,
        currency: checkout.currency,
        amount: checkout.payment_amount,
        payment: paymentDetails(latestCheckoutPayment(checkoutId)),
        items,
        dashboardUrl: `${env.APP_URL}/account`,
        needsAccount,
      },
      { developmentRequestId: firstRequest },
    );
    if (needsAccount) await authService.sendActivation(user);
  } catch (error) {
    console.error("[notifyCheckoutPaid]", error);
  }
}

/** Marks the cart payment failed/expired and puts each item back into a sensible state. */
async function failGroup(group, status, normalized = {}) {
  const checkout = tx(() => {
    updateGroupPayment(group.id, {
      status,
      provider_reference:
        normalized.providerReference ?? group.provider_reference,
      pay_currency: normalized.payCurrency ?? group.pay_currency,
      raw_response: normalized.raw
        ? JSON.stringify(normalized.raw)
        : group.raw_response,
      flag: normalized.flag ?? group.flag,
    });
    const cart = db
      .prepare("SELECT * FROM checkouts WHERE id = ?")
      .get(group.checkout_id);
    if (cart.paid_at) return cart; // already settled by another attempt
    const now = nowIso();
    for (const item of checkoutItems(cart.id)) {
      if (item.request_id)
        db.prepare(
          "UPDATE development_requests SET status = ?, updated_at = ? WHERE id = ? AND status = 'awaiting_payment'",
        ).run(status, now, item.request_id);
      else
        db.prepare(
          "UPDATE invoices SET status = 'awaiting_payment', updated_at = ? WHERE id = ? AND status != 'paid'",
        ).run(now, item.invoice_id);
    }
    db.prepare(
      "UPDATE checkouts SET status = ?, updated_at = ? WHERE id = ?",
    ).run(status, now, cart.id);
    return cart;
  });
  if (!checkout.paid_at) await notifyCheckoutFailed(checkout, status);
  return { changed: true };
}

async function notifyCheckoutFailed(checkout, reason) {
  try {
    const claimed = db
      .prepare(
        `UPDATE development_requests SET failed_email_sent_at = ?
         WHERE id IN (SELECT request_id FROM checkout_items WHERE checkout_id = ? AND request_id IS NOT NULL)
           AND failed_email_sent_at IS NULL`,
      )
      .run(nowIso(), checkout.id);
    const hasInvoicesOnly = !db
      .prepare(
        "SELECT 1 FROM checkout_items WHERE checkout_id = ? AND request_id IS NOT NULL",
      )
      .get(checkout.id);
    if (claimed.changes === 0 && !hasInvoicesOnly) return;
    void notifyTelegram(
      "development_request_payment_failed",
      `Payment ${reason}\nCart: ${checkout.reference}\nCustomer: ${checkout.email}`,
    );
    await sendEmail("paymentFailed", checkout.email, {
      orderNumber: checkout.reference,
      reason,
      retryUrl: `${env.APP_URL}/`,
    });
  } catch (error) {
    console.error("[notifyCheckoutFailed]", error);
  }
}

/**
 * Entry point for provider results (webhook, polling, jobs).
 * @param normalized `{status: 'confirmed'|'partially_paid'|'failed'|'expired'|'pending', ...}`
 */
export async function applyCheckoutPaymentUpdate(groupId, normalized) {
  const group = db
    .prepare("SELECT * FROM checkout_payments WHERE id = ?")
    .get(groupId);
  if (!group || group.status === "confirmed") return { changed: false };

  if (normalized.status === "confirmed") return settle(group, normalized);

  if (normalized.status === "partially_paid") {
    updateGroupPayment(groupId, {
      status: "pending",
      amount_received: normalized.amountReceived ?? null,
      raw_response: normalized.raw
        ? JSON.stringify(normalized.raw)
        : group.raw_response,
    });
    return { changed: true };
  }
  if (["failed", "expired"].includes(normalized.status))
    return failGroup(group, normalized.status, normalized);

  updateGroupPayment(groupId, {
    status: group.status === "initiated" ? "pending" : group.status,
    flag: normalized.flag ?? group.flag,
    raw_response: normalized.raw
      ? JSON.stringify(normalized.raw)
      : group.raw_response,
  });
  return { changed: false };
}

/** Re-verifies a card payment with the provider (throttled with `minIntervalMs`). */
export async function reconcileCheckoutPayment(
  groupId,
  { minIntervalMs = 0 } = {},
) {
  const group = db
    .prepare("SELECT * FROM checkout_payments WHERE id = ?")
    .get(groupId);
  if (
    !group ||
    group.provider === "manual_crypto" ||
    !ACTIVE.includes(group.status)
  )
    return null;
  if (
    minIntervalMs &&
    group.last_checked_at &&
    Date.now() - Date.parse(group.last_checked_at) < minIntervalMs
  )
    return { skipped: true };
  db.prepare(
    "UPDATE checkout_payments SET last_checked_at = ? WHERE id = ?",
  ).run(nowIso(), groupId);
  return applyCheckoutPaymentUpdate(groupId, await flw.verify(group));
}

// ---------------------------------------------------------------------------------------------
// Manual crypto flow (customer reports a transfer, staff approve or reject it)
// ---------------------------------------------------------------------------------------------

export const latestCheckoutPayment = (checkoutId) =>
  db
    .prepare(
      "SELECT * FROM checkout_payments WHERE checkout_id = ? ORDER BY id DESC LIMIT 1",
    )
    .get(checkoutId) ?? null;

/** Customer says "I have paid": flag every item as awaiting staff confirmation. */
export function submitCheckoutCrypto(checkoutId) {
  return tx(() => {
    const group = latestCheckoutPayment(checkoutId);
    if (
      !group ||
      group.provider !== "manual_crypto" ||
      group.status !== "pending"
    )
      throw new AppError(
        400,
        "CRYPTO_PAYMENT_MISSING",
        "There is no active crypto payment for this order.",
      );
    const raw = parseRaw(group.raw_response);
    if (raw.submittedAt)
      return { group, submittedAt: raw.submittedAt, alreadySubmitted: true };

    const submittedAt = nowIso();
    updateGroupPayment(group.id, {
      raw_response: JSON.stringify({ ...raw, submittedAt }),
    });
    for (const item of checkoutItems(checkoutId)) {
      if (item.request_id)
        db.prepare(
          "UPDATE development_requests SET payment_confirmation_required = 1, updated_at = ? WHERE id = ?",
        ).run(submittedAt, item.request_id);
      else
        db.prepare(
          "UPDATE invoices SET status = 'confirm_payment', updated_at = ? WHERE id = ? AND status = 'awaiting_payment'",
        ).run(submittedAt, item.invoice_id);
    }
    db.prepare(
      "UPDATE checkouts SET status = 'confirm_payment', updated_at = ? WHERE id = ?",
    ).run(submittedAt, checkoutId);
    return { group, submittedAt, alreadySubmitted: false };
  });
}

/** Customer wants to pick another wallet: retire the reported payment so a fresh one can be started. */
export function retryCheckoutCrypto(checkoutId) {
  return tx(() => {
    const group = latestCheckoutPayment(checkoutId);
    if (
      !group ||
      group.provider !== "manual_crypto" ||
      !ACTIVE.includes(group.status)
    )
      throw new AppError(
        409,
        "PAYMENT_STATUS_CHANGED",
        "This payment can no longer be changed.",
      );
    const raw = parseRaw(group.raw_response);
    if (!raw.submittedAt)
      throw new AppError(
        409,
        "PAYMENT_NOT_SUBMITTED",
        "This payment has not been submitted for review.",
      );
    const now = nowIso();
    updateGroupPayment(group.id, {
      status: "expired",
      flag: "customer_retry",
      raw_response: JSON.stringify({ ...raw, retryRequestedAt: now }),
    });
    releaseReview(checkoutId, now);
  });
}

/** Items go back to "awaiting payment" after a rejected or retired crypto report. */
function releaseReview(checkoutId, now) {
  for (const item of checkoutItems(checkoutId)) {
    if (item.request_id)
      db.prepare(
        "UPDATE development_requests SET payment_confirmation_required = 0, updated_at = ? WHERE id = ?",
      ).run(now, item.request_id);
    else
      db.prepare(
        "UPDATE invoices SET status = 'awaiting_payment', updated_at = ? WHERE id = ? AND status = 'confirm_payment'",
      ).run(now, item.invoice_id);
  }
  db.prepare(
    "UPDATE checkouts SET status = 'awaiting_payment', updated_at = ? WHERE id = ? AND paid_at IS NULL",
  ).run(now, checkoutId);
}

/**
 * Staff decision on a reported crypto payment for a whole cart. Also reverses an earlier manual decision.
 * @param {'confirmed'|'failed'} status
 */
export async function decideCheckoutPayment(
  groupId,
  { status, reviewerId, reason },
) {
  const group = db
    .prepare("SELECT * FROM checkout_payments WHERE id = ?")
    .get(groupId);
  if (!group)
    throw new AppError(404, "NOT_FOUND", "Payment attempt not found.");
  const raw = {
    ...parseRaw(group.raw_response),
    reviewedBy: reviewerId,
    reviewReason: reason,
  };
  const reversing = ["confirmed", "failed"].includes(group.status);

  if (group.provider !== "manual_crypto")
    throw new AppError(
      400,
      "BAD_REQUEST",
      "Only manual crypto payments can be reviewed here.",
    );
  if (reversing && !["manual_override", "manual_rejected"].includes(group.flag))
    throw new AppError(
      400,
      "BAD_REQUEST",
      "Only manually reviewed payment decisions can be reversed.",
    );
  if (!reversing && (group.status !== "pending" || !raw.submittedAt))
    throw new AppError(
      400,
      "BAD_REQUEST",
      "The customer has not submitted this payment for review.",
    );

  if (status === "confirmed") {
    if (group.status === "failed")
      updateGroupPayment(groupId, { status: "pending", flag: null });
    const fresh = db
      .prepare("SELECT * FROM checkout_payments WHERE id = ?")
      .get(groupId);
    return settle(
      fresh,
      {
        raw,
        amountReceived: group.amount_expected,
        payCurrency: group.pay_currency,
      },
      { flag: "manual_override" },
    );
  }

  tx(() => {
    const now = nowIso();
    if (group.status === "confirmed") {
      // Undo an earlier approval on every item, then reopen the cart.
      for (const item of checkoutItems(group.checkout_id)) {
        if (item.request_id) {
          const share = childOf(
            "payments",
            "request_id",
            item.request_id,
            groupId,
          );
          reverseRequestApproval(item.request_id, share.id);
        } else {
          const share = childOf(
            "invoice_payments",
            "invoice_id",
            item.invoice_id,
            groupId,
          );
          reverseInvoiceApproval(item.invoice_id, share.id);
        }
      }
      const cart = db
        .prepare("SELECT * FROM checkouts WHERE id = ?")
        .get(group.checkout_id);
      if (cart.coupon_id)
        db.prepare(
          "UPDATE coupons SET used_count = MAX(0, used_count - 1) WHERE id = ?",
        ).run(cart.coupon_id);
      db.prepare("UPDATE checkouts SET paid_at = NULL WHERE id = ?").run(
        cart.id,
      );
    }
    updateGroupPayment(groupId, {
      status: "failed",
      flag: "manual_rejected",
      amount_received: null,
      verified_at: null,
      raw_response: JSON.stringify(raw),
    });
    releaseReview(group.checkout_id, now);
  });
  return { changed: true };
}

// ---------------------------------------------------------------------------------------------
// Abandoned carts
// ---------------------------------------------------------------------------------------------

/** Marks every unpaid item of a cart failed/expired (payment could not start, or the cart went stale). */
export function closeCheckout(checkoutId, status) {
  return tx(() => {
    const cart = db
      .prepare("SELECT * FROM checkouts WHERE id = ?")
      .get(checkoutId);
    if (!cart || cart.paid_at) return false;
    const now = nowIso();
    for (const item of checkoutItems(checkoutId)) {
      if (item.request_id)
        db.prepare(
          "UPDATE development_requests SET status = ?, updated_at = ? WHERE id = ? AND status IN ('awaiting_payment','confirm_payment')",
        ).run(status, now, item.request_id);
      else
        db.prepare(
          "UPDATE invoices SET status = ?, updated_at = ? WHERE id = ? AND status IN ('awaiting_payment','confirm_payment')",
        ).run(status, now, item.invoice_id);
    }
    db.prepare(
      "UPDATE checkouts SET status = ?, updated_at = ? WHERE id = ?",
    ).run(status, now, checkoutId);
    return true;
  });
}

/** Expires carts nobody paid for within `cutoffIso` (job). Reported-but-unreviewed crypto is kept. */
export function expireStaleCheckouts(cutoffIso) {
  let closed = 0;
  for (const cart of db
    .prepare(
      "SELECT id FROM checkouts WHERE status = 'awaiting_payment' AND created_at < ?",
    )
    .all(cutoffIso)) {
    for (const attempt of db
      .prepare(
        "SELECT id FROM checkout_payments WHERE checkout_id = ? AND status IN ('initiated','pending')",
      )
      .all(cart.id))
      updateGroupPayment(attempt.id, { status: "expired" });
    if (closeCheckout(cart.id, "expired")) closed += 1;
  }
  return closed;
}

// ---------------------------------------------------------------------------------------------
// Customer-facing status
// ---------------------------------------------------------------------------------------------

/** Status payload for the return/crypto pages, shaped like a single-request status. */
export async function getCheckoutStatus(checkout) {
  let group = latestCheckoutPayment(checkout.id);
  if (
    group &&
    ACTIVE.includes(group.status) &&
    group.provider === "flutterwave"
  ) {
    try {
      await reconcileCheckoutPayment(group.id, { minIntervalMs: 4000 });
    } catch (error) {
      console.error("[checkout status reconcile]", error.message);
    }
    group = db
      .prepare("SELECT * FROM checkout_payments WHERE id = ?")
      .get(group.id);
  }
  const cart = db
    .prepare("SELECT * FROM checkouts WHERE id = ?")
    .get(checkout.id);
  const raw = parseRaw(group?.raw_response);
  const paid = cart.status === "paid";
  return {
    orderNumber: cart.reference,
    reference: cart.reference,
    status: cart.status,
    email: cart.email,
    total: cart.payment_amount,
    totalPaid: paid ? cart.payment_amount : 0,
    balanceDue: paid ? 0 : cart.payment_amount,
    currency: cart.currency,
    itemCount: checkoutItems(cart.id).length,
    payment: group && {
      provider: group.provider,
      status: group.status,
      amount: group.amount_expected,
      payAddress: group.pay_address,
      payAmount: group.pay_amount,
      payCurrency: group.pay_currency,
      expiresAt: group.pay_expires_at,
      network: raw.network ?? null,
      submittedAt: raw.retryRequestedAt ? null : (raw.submittedAt ?? null),
    },
  };
}

/**
 * Order view for a paid (or in-progress) cart, shaped like the single-request order the return page already
 * renders (`order_number`, `items[]` with `services`, `payment`, `total` …). A cart has no single request, so
 * the websites' own item lines come first, then one line per standalone hosting/domain invoice.
 * Only data the customer already sees on their own pages is included.
 */
export function getCheckoutOrderView(checkout) {
  const cart = db.prepare("SELECT * FROM checkouts WHERE id = ?").get(checkout.id);
  const coupon = cart.coupon_id
    ? db.prepare("SELECT code FROM coupons WHERE id = ?").get(cart.coupon_id)
    : null;
  const group = db
    .prepare("SELECT provider, status, pay_currency FROM checkout_payments WHERE checkout_id = ? ORDER BY id DESC LIMIT 1")
    .get(cart.id);
  const items = [];
  let customerAccess = false;
  for (const row of checkoutItems(cart.id)) {
    if (row.request_id) {
      const detail = getDevelopmentRequestDetail(row.request_id);
      if (!detail) continue;
      customerAccess ||= Boolean(detail.customer_access);
      items.push(...detail.items);
    } else {
      const invoice = db.prepare("SELECT * FROM invoices WHERE id = ?").get(row.invoice_id);
      if (!invoice) continue;
      items.push({
        id: 0,
        template_id: null,
        template_name: invoice.description,
        template_slug: null,
        template_url: null,
        thumbnail: null,
        line_total: row.amount,
        instructions: null,
        services: [],
        hosting: invoice.hosting_plan_id || invoice.hosting_name_snapshot ? { name: invoice.hosting_name_snapshot, price: row.amount } : null,
        domain: invoice.domain_tld_snapshot ? { name: invoice.description, tld: invoice.domain_tld_snapshot, price: row.amount, term_days: 365 } : null,
        domain_name: invoice.domain_name ?? null,
        domain_tld: invoice.domain_tld_snapshot ?? null,
        is_domain: Boolean(invoice.domain_tld_snapshot),
        is_hosting: Boolean(invoice.hosting_name_snapshot),
      });
    }
  }
  items.forEach((item, index) => {
    item.id = index + 1;
  });
  return {
    id: cart.id,
    order_number: cart.reference,
    reference: cart.reference,
    email: cart.email,
    status: cart.status,
    currency: cart.currency,
    created_at: cart.created_at,
    total: cart.total,
    discount_total: cart.discount_total,
    coupon_code: coupon?.code ?? null,
    customer_access: customerAccess,
    payment: group
      ? { provider: group.provider, status: group.status, pay_currency: group.pay_currency ?? null }
      : null,
    items,
  };
}
