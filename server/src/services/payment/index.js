/**
 * Payment lifecycle for a single development request or a single invoice (balance payments, quote
 * links, admin invoices). Cart checkouts are handled by services/checkout.service.js; any payment that
 * belongs to a cart (checkout_payment_id set) is delegated there, so webhooks, polling and background
 * jobs need no special cases.
 */
import { db } from "../../db/connection.js";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/errors.js";
import { randomToken } from "../../utils/crypto.js";
import { nowIso } from "../../utils/time.js";
import { providerConfig } from "./config.js";
import * as flw from "./flutterwave.js";
import {
  assertProviderAvailable,
  cardCharge,
  cryptoInstructions,
  parseRaw,
} from "./helpers.js";
import { fulfil, fulfilInvoice } from "../fulfilment.service.js";
import { sendEmail } from "../email/index.js";
import {
  notifyDepositReceived,
  notifyPaid,
  notifyFailed,
} from "../notification.service.js";
import {
  applyCheckoutPaymentUpdate,
  reconcileCheckoutPayment,
} from "../checkout.service.js";

export { availableProviders } from "./helpers.js";

const adapters = { flutterwave: flw };
const initialStage = (stage) => (stage === "deposit" ? "initial" : stage);
const ACTIVE = ["initiated", "pending"];
const SETTLED = ["confirmed", "refunded", "partially_refunded"];
const safeRef = () => randomToken(6).replace(/[^A-Za-z0-9]/g, "x");
const appUrl = () => env.APP_URL.replace(/\/+$/, "");

function updateRow(table, id, values) {
  const columns = Object.keys(values)
    .map((key) => `${key} = ?`)
    .join(", ");
  return db
    .prepare(`UPDATE ${table} SET ${columns}, updated_at = ? WHERE id = ?`)
    .run(...Object.values(values), nowIso(), id);
}

/** Expires other open attempts for a request when the customer switches payment method. */
export function supersedeOtherPaymentMethods(
  requestId,
  provider,
  quoteRevision = null,
  stage = undefined,
) {
  const rows =
    quoteRevision == null
      ? db
          .prepare(
            `SELECT id, raw_response FROM payments
             WHERE request_id = ? AND provider != ? AND status IN ('initiated','pending')`,
          )
          .all(requestId, provider)
      : db
          .prepare(
            `SELECT id, raw_response FROM payments
             WHERE request_id = ? AND payment_stage IS ? AND quote_revision = ?
               AND provider != ? AND status IN ('initiated','pending')`,
          )
          .all(requestId, initialStage(stage) ?? null, quoteRevision, provider);
  let changes = 0;
  for (const payment of rows) {
    if (parseRaw(payment.raw_response).submittedAt) continue; // already reported: staff decide
    changes += db
      .prepare(
        "UPDATE payments SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('initiated','pending')",
      )
      .run(nowIso(), payment.id).changes;
  }
  return { changes };
}

/**
 * Creates the payment attempt row and talks to the provider.
 * `table`/`ownerColumn` select between request payments and invoice payments.
 */
async function startAttempt({
  table,
  ownerColumn,
  ownerId,
  extraColumns = {},
  txPrefix,
  provider,
  amount,
  charge,
  crypto,
  createCardPayment,
  cryptoRedirect,
  onFailure,
}) {
  const txRef = `${txPrefix}-${ownerId}-${safeRef()}`;
  const values = {
    [ownerColumn]: ownerId,
    ...extraColumns,
    provider,
    tx_ref: txRef,
    amount_expected: amount,
    currency: providerConfig().base,
    charged_amount: charge?.amountMinor ?? null,
    charged_currency: charge?.currency ?? null,
    rate_used: charge?.rate ?? null,
    ...(crypto ?? {}),
    status: crypto ? "pending" : "initiated",
  };
  const paymentId = Number(
    db
      .prepare(
        `INSERT INTO ${table} (${Object.keys(values).join(", ")})
         VALUES (${Object.keys(values)
           .map(() => "?")
           .join(", ")})`,
      )
      .run(...Object.values(values)).lastInsertRowid,
  );
  if (crypto) return { redirectUrl: cryptoRedirect, paymentId };
  try {
    const { url } = await createCardPayment(txRef);
    updateRow(table, paymentId, { status: "pending", pay_url: url });
    return { redirectUrl: url, paymentId };
  } catch (error) {
    updateRow(table, paymentId, { status: "failed" });
    onFailure?.();
    throw error;
  }
}

/** Starts a payment for one development request (deposit, balance or full amount). */
export async function startPayment({
  order: request,
  provider,
  email,
  name,
  phone,
  countryCode,
  fxQuoteToken,
  paymentAmount,
  paymentStage = "full",
  customStage = null,
  quoteRevision = 0,
  payCurrency,
  payNetwork,
  accessToken,
  description,
  keepOrderPendingOnFailure = false,
}) {
  assertProviderAvailable(provider);
  const requestId = request.requestId ?? request.orderId ?? request.id;
  const reference =
    request.reference ?? request.orderNumber ?? request.order_number;
  const amount = paymentAmount ?? request.quote?.total ?? request.total;
  const stage = initialStage(customStage ?? paymentStage);

  // For first-time checkouts a payment that cannot start marks the request failed; for balance
  // payments the request simply stays payable.
  const failOrder = () => {
    if (!keepOrderPendingOnFailure)
      db.prepare(
        "UPDATE development_requests SET status = 'failed' WHERE id = ? AND status = 'awaiting_payment'",
      ).run(requestId);
  };

  let charge = null;
  let crypto = null;
  try {
    if (provider === "flutterwave")
      charge = await cardCharge({
        amount,
        fxQuoteToken,
        countryCode,
        allowLiveQuote: keepOrderPendingOnFailure,
      });
    else if (provider === "manual_crypto")
      crypto = await cryptoInstructions({ amount, payCurrency, payNetwork });
  } catch (error) {
    failOrder();
    throw error;
  }

  return startAttempt({
    table: "payments",
    ownerColumn: "request_id",
    ownerId: requestId,
    extraColumns: { payment_stage: stage, quote_revision: quoteRevision },
    txPrefix: "DR",
    provider,
    amount,
    charge,
    crypto,
    cryptoRedirect: `${env.APP_URL}/checkout/crypto?token=${encodeURIComponent(accessToken)}`,
    createCardPayment: (txRef) =>
      flw.createPayment({
        txRef,
        charge,
        email,
        phone,
        name,
        orderNumber: reference,
        returnUrl: `${appUrl()}/checkout/return?token=${encodeURIComponent(accessToken)}`,
        description,
      }),
    onFailure: failOrder,
  });
}

/** Starts a payment for one invoice. */
export async function startInvoicePayment({
  invoice,
  provider,
  countryCode,
  fxQuoteToken,
  payCurrency,
  payNetwork,
  accessToken,
}) {
  assertProviderAvailable(provider);
  const amount = invoice.amount;
  const charge =
    provider === "flutterwave"
      ? await cardCharge({ amount, fxQuoteToken, countryCode })
      : null;
  const crypto =
    provider === "manual_crypto"
      ? await cryptoInstructions({ amount, payCurrency, payNetwork })
      : null;

  return startAttempt({
    table: "invoice_payments",
    ownerColumn: "invoice_id",
    ownerId: invoice.id,
    txPrefix: "INV",
    provider,
    amount,
    charge,
    crypto,
    cryptoRedirect: null,
    createCardPayment: (txRef) =>
      flw.createPayment({
        txRef,
        charge,
        email: invoice.email,
        phone: invoice.phone,
        name: invoice.name,
        orderNumber: invoice.reference,
        returnUrl: `${appUrl()}/invoice/success?token=${encodeURIComponent(accessToken)}`,
        description: invoice.description,
      }),
  });
}

/** Lets the customer pick a different wallet before (or after retrying) reporting a transfer. */
export async function refreshCryptoPayment(paymentId, { payCurrency, payNetwork }) {
  const payment = db
    .prepare(
      `SELECT * FROM payments WHERE id = ? AND provider = 'manual_crypto'
       AND status IN ('initiated','pending')`,
    )
    .get(paymentId);
  if (!payment)
    throw new AppError(409, "CRYPTO_PAYMENT_MISSING", "There is no active crypto payment to update.");
  const raw = parseRaw(payment.raw_response);
  // A reported transfer is locked unless the customer explicitly asked to retry.
  if (raw.submittedAt && !raw.retryRequestedAt)
    throw new AppError(
      409,
      "CRYPTO_PAYMENT_SUBMITTED",
      "Payment has already been reported and its wallet cannot be changed.",
    );
  const instructions = await cryptoInstructions({
    amount: payment.amount_expected,
    payCurrency,
    payNetwork,
    baseCurrency: payment.currency,
  });
  // Optimistic guard: only write if nobody changed the row while we fetched the rate.
  const updated = db
    .prepare(
      `UPDATE payments SET status = 'pending', pay_address = ?, pay_amount = ?, pay_currency = ?,
         raw_response = ?, updated_at = ?
       WHERE id = ? AND provider = 'manual_crypto' AND status IN ('initiated','pending')
         AND raw_response IS ?`,
    )
    .run(
      instructions.pay_address,
      instructions.pay_amount,
      instructions.pay_currency,
      instructions.raw_response,
      nowIso(),
      payment.id,
      payment.raw_response,
    );
  if (updated.changes !== 1)
    throw new AppError(409, "CRYPTO_PAYMENT_CHANGED", "Payment status changed. Reload the page and try again.");
}

// ---------------------------------------------------------------------------------------------
// Applying provider results
// ---------------------------------------------------------------------------------------------

/** Columns every provider result may refresh, regardless of outcome. */
const commonValues = (payment, normalized) => ({
  provider_reference: normalized.providerReference ?? payment.provider_reference,
  pay_currency: normalized.payCurrency ?? payment.pay_currency,
  raw_response: normalized.raw ? JSON.stringify(normalized.raw) : payment.raw_response,
  flag: normalized.flag ?? payment.flag,
});

/** Outcomes that never change the order, shared by request and invoice payments. */
function applyNeutralOutcome(table, payment, normalized) {
  const common = commonValues(payment, normalized);
  if (normalized.status === "partially_paid") {
    updateRow(table, payment.id, {
      ...common,
      status: "pending",
      amount_received: normalized.amountReceived ?? null,
      flag: null,
    });
    return { changed: true };
  }
  updateRow(table, payment.id, {
    ...common,
    status: payment.status === "initiated" ? "pending" : payment.status,
  });
  return { changed: false };
}

/** Applies a provider result to a request payment. */
export async function applyPaymentUpdate(paymentId, normalized) {
  const payment = db.prepare("SELECT * FROM payments WHERE id = ?").get(paymentId);
  if (!payment || SETTLED.includes(payment.status)) return { changed: false };
  if (payment.checkout_payment_id)
    return applyCheckoutPaymentUpdate(payment.checkout_payment_id, normalized);
  const request = db
    .prepare("SELECT * FROM development_requests WHERE id = ?")
    .get(payment.request_id);
  if (!request) return { changed: false };
  const common = commonValues(payment, normalized);

  if (normalized.status === "confirmed") {
    if (["cancelled", "refunded"].includes(request.status)) {
      // Money arrived for a request that was cancelled meanwhile: record it and flag it for staff.
      updateRow("payments", paymentId, {
        ...common,
        status: "confirmed",
        amount_received: normalized.amountReceived ?? null,
        verified_at: nowIso(),
        flag: `paid_after_${request.status}`,
      });
      return { changed: true, needsReview: true };
    }
    const result = fulfil(request.id, payment.id, {
      providerReference: normalized.providerReference,
      payCurrency: normalized.payCurrency,
      amountReceived: normalized.amountReceived,
      raw: normalized.raw,
      flag: normalized.flag,
    });
    if (!result.fulfilled) return { changed: false };
    const confirmedTotal = Number(
      db
        .prepare(
          "SELECT COALESCE(SUM(amount_expected), 0) AS total FROM payments WHERE request_id = ? AND status = 'confirmed'",
        )
        .get(request.id).total,
    );
    if (payment.payment_stage === "initial" && request.payment_plan === "split")
      await notifyDepositReceived(
        request.id,
        payment.amount_expected,
        Math.max(0, request.total - confirmedTotal),
      );
    if (confirmedTotal >= request.total) await notifyPaid(request.id);
    return { changed: true, fulfilled: true };
  }

  if (["failed", "expired"].includes(normalized.status)) {
    updateRow("payments", paymentId, { ...common, status: normalized.status });
    const alreadyPaid = db
      .prepare("SELECT 1 FROM payments WHERE request_id = ? AND status = 'confirmed' LIMIT 1")
      .get(request.id);
    if (!alreadyPaid) {
      db.prepare(
        "UPDATE development_requests SET status = ?, updated_at = ? WHERE id = ? AND status = 'awaiting_payment'",
      ).run(normalized.status, nowIso(), request.id);
      await notifyFailed(request.id, normalized.status);
    }
    return { changed: true };
  }
  return applyNeutralOutcome("payments", payment, normalized);
}

/** Applies a provider result to an invoice payment. */
export async function applyInvoicePaymentUpdate(paymentId, normalized) {
  const payment = db.prepare("SELECT * FROM invoice_payments WHERE id = ?").get(paymentId);
  if (!payment || SETTLED.includes(payment.status)) return { changed: false };
  if (payment.checkout_payment_id)
    return applyCheckoutPaymentUpdate(payment.checkout_payment_id, normalized);
  const invoice = db.prepare("SELECT * FROM invoices WHERE id = ?").get(payment.invoice_id);
  if (!invoice) return { changed: false };

  if (normalized.status === "confirmed") {
    const result = fulfilInvoice(invoice.id, payment.id, {
      providerReference: normalized.providerReference,
      payCurrency: normalized.payCurrency,
      amountReceived: normalized.amountReceived,
      raw: normalized.raw,
      flag: normalized.flag,
    });
    if (!result.fulfilled) return { changed: result.needsReview ?? false, ...result };
    try {
      await sendEmail("invoicePaid", invoice.email, {
        invoiceNumber: invoice.reference,
        description: invoice.description,
        amount: invoice.amount,
        currency: invoice.currency,
      });
    } catch (error) {
      console.error("[invoice paid email]", error.message);
    }
    return { changed: true, fulfilled: true };
  }
  if (["failed", "expired"].includes(normalized.status)) {
    updateRow("invoice_payments", paymentId, {
      ...commonValues(payment, normalized),
      status: normalized.status,
    });
    db.prepare(
      "UPDATE invoices SET status = 'awaiting_payment', updated_at = ? WHERE id = ? AND status != 'paid'",
    ).run(nowIso(), invoice.id);
    return { changed: true };
  }
  return applyNeutralOutcome("invoice_payments", payment, normalized);
}

// ---------------------------------------------------------------------------------------------
// Polling a provider (safety net for missed webhooks)
// ---------------------------------------------------------------------------------------------

async function reconcileRow(table, paymentId, apply, { minIntervalMs = 0 } = {}) {
  const payment = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(paymentId);
  if (!payment || payment.provider === "manual_crypto") return null;
  if (payment.checkout_payment_id)
    return reconcileCheckoutPayment(payment.checkout_payment_id, { minIntervalMs });
  if (
    minIntervalMs &&
    payment.last_checked_at &&
    Date.now() - Date.parse(payment.last_checked_at) < minIntervalMs
  )
    return { skipped: true };
  db.prepare(`UPDATE ${table} SET last_checked_at = ? WHERE id = ?`).run(nowIso(), paymentId);
  return apply(paymentId, await adapters[payment.provider].verify(payment));
}

export const reconcile = (paymentId, options) =>
  reconcileRow("payments", paymentId, applyPaymentUpdate, options);

export const reconcileInvoicePayment = (paymentId, options) =>
  reconcileRow("invoice_payments", paymentId, applyInvoicePaymentUpdate, options);
