import { db } from "../db/connection.js";
import { randomToken, sha256 } from "../utils/crypto.js";
import { addMinutes, nowIso } from "../utils/time.js";

export function createInvoiceToken(invoiceId, hours = null) {
  const token = randomToken();
  db.prepare(
    `INSERT INTO invoice_tokens (invoice_id, token_hash, expires_at)
     VALUES (?, ?, ?)`,
  ).run(
    invoiceId,
    sha256(token),
    hours == null ? null : addMinutes(hours * 60),
  );
  return token;
}

export function invoiceFromToken(token) {
  if (!token) return null;
  return (
    db
      .prepare(
        `SELECT i.*, t.payment_id AS token_payment_id
         FROM invoice_tokens t JOIN invoices i ON i.id = t.invoice_id
         WHERE t.token_hash = ? AND (t.expires_at IS NULL OR t.expires_at > ?)`,
      )
      .get(sha256(token), nowIso()) ?? null
  );
}

export function bindInvoiceTokenToPayment(token, paymentId) {
  return db
    .prepare("UPDATE invoice_tokens SET payment_id = ? WHERE token_hash = ?")
    .run(paymentId, sha256(token));
}
