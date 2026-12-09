/**
 * Payment provider webhooks (signature verified) that confirm or fail payments.
 */
import { db } from "../db/connection.js";
import { AppError } from "../utils/errors.js";
import {
  reconcile,
  reconcileInvoicePayment,
} from "../services/payment/index.js";
import { reconcileCheckoutPayment } from "../services/checkout.service.js";
import { providerConfig } from "../services/payment/config.js";
import { verifyWebhookSignature as flwSig } from "../services/payment/flutterwave.js";

const seen = (provider, key) =>
  !!db
    .prepare(
      "SELECT 1 FROM webhook_events WHERE provider = ? AND event_key = ?",
    )
    .get(provider, key);
// A payment in one of these states has not been settled by the provider yet.
const UNSETTLED = new Set(["initiated", "pending"]);
const settled = (table, id) =>
  !UNSETTLED.has(db.prepare(`SELECT status FROM ${table} WHERE id = ?`).get(id)?.status);
const remember = (provider, key) =>
  db
    .prepare(
      "INSERT OR IGNORE INTO webhook_events (provider, event_key) VALUES (?, ?)",
    )
    .run(provider, key);

/**
 * Webhooks authenticate by signature, then RE-VERIFY with the provider's API: the body is only used to find the payment.
 * Idempotent: duplicates are acknowledged without work, and fulfilment itself only works on a pending order.
 * An event is only remembered once the payment has reached a settled state (confirmed / failed / expired).
 * If verification was inconclusive (provider API error, transaction not verifiable yet, amount mismatch held
 * for review) the event is NOT remembered, so a redelivery of the same event is processed again (BUG-3).
 * If verification throws (network failure) the error propagates as 5xx so the provider retries.
 */
export const webhooksController = {
  async flutterwave(req, res) {
    if (!providerConfig().flutterwave.webhookHash)
      throw new AppError(503, "WEBHOOK_NOT_CONFIGURED", "Webhook not configured.");
    if (!flwSig(req.get("verif-hash")))
      throw new AppError(401, "BAD_SIGNATURE", "Invalid signature.");
    const d = req.body?.data ?? {};
    if (!d.tx_ref) return res.json({ ok: true, ignored: true });
    const cartPayment = db
      .prepare("SELECT id FROM checkout_payments WHERE tx_ref = ? AND provider = 'flutterwave'")
      .get(String(d.tx_ref));
    const invoicePayment = cartPayment ? null : db
      .prepare(
        "SELECT id FROM invoice_payments WHERE tx_ref = ? AND provider = 'flutterwave'",
      )
      .get(String(d.tx_ref));
    const p =
      cartPayment ??
      invoicePayment ??
      db
        .prepare(
          "SELECT id FROM payments WHERE tx_ref = ? AND provider = 'flutterwave'",
        )
        .get(String(d.tx_ref));
    if (!p) return res.json({ ok: true, ignored: true });
    const key = `${d.id ?? "x"}:${d.status ?? ""}:${req.body.event ?? ""}`;
    if (seen("flutterwave", key))
      return res.json({ ok: true, duplicate: true });
    let table;
    if (cartPayment) {
      table = "checkout_payments";
      await reconcileCheckoutPayment(p.id);
    } else if (invoicePayment) {
      table = "invoice_payments";
      await reconcileInvoicePayment(p.id);
    } else {
      table = "payments";
      await reconcile(p.id);
    }
    if (!settled(table, p.id))
      return res.status(202).json({ ok: true, pending: true });
    remember("flutterwave", key);
    res.json({ ok: true });
  },
};
