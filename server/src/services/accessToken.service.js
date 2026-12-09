/** Hashed guest and payment access tokens for development requests. */
import { db } from "../db/connection.js";
import { randomToken, sha256 } from "../utils/crypto.js";
import { addMinutes, nowIso } from "../utils/time.js";

/** Tokens are stored hashed; pass null hours for a non-expiring token. */
export function createDevelopmentRequestToken(
  requestId,
  hours = 72,
  stage = null,
  quoteRevision = 0,
  paymentId = null,
) {
  const paymentStage = stage === "deposit" ? "initial" : stage;
  const token = randomToken();
  db.prepare(
    `INSERT INTO development_request_tokens
      (request_id, stage, quote_revision, payment_id, token_hash, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    requestId,
    paymentStage,
    quoteRevision,
    paymentId,
    sha256(token),
    hours == null ? null : addMinutes(hours * 60),
  );
  return token;
}
export function developmentRequestFromToken(token) {
  if (!token) return null;
  return (
    db
      .prepare(
        `SELECT dr.*, dr.reference AS order_number,
          t.stage AS token_stage, t.quote_revision AS token_quote_revision,
          t.payment_id AS token_payment_id
         FROM development_request_tokens t JOIN development_requests dr ON dr.id = t.request_id
         WHERE t.token_hash = ? AND (t.expires_at IS NULL OR t.expires_at > ?)`,
      )
      .get(sha256(token), nowIso()) ?? null
  );
}
export function bindDevelopmentRequestTokenToPayment(token, paymentId) {
  return db
    .prepare(
      "UPDATE development_request_tokens SET payment_id = ? WHERE token_hash = ?",
    )
    .run(paymentId, sha256(token));
}
export const purgeExpiredTokens = () =>
  db
    .prepare(
      "DELETE FROM development_request_tokens WHERE expires_at IS NOT NULL AND expires_at <= ?",
    )
    .run(nowIso());

// ---------------------------------------------------------------------------------------------
// Checkout (cart) tokens: one link for a cart that may contain several requests and invoices.
// ---------------------------------------------------------------------------------------------

/** Creates a hashed access token for a cart; pass null hours for a non-expiring token. */
export function createCheckoutToken(checkoutId, hours = 48) {
  const token = randomToken();
  db.prepare(
    "INSERT INTO checkout_tokens (checkout_id, token_hash, expires_at) VALUES (?, ?, ?)",
  ).run(
    checkoutId,
    sha256(token),
    hours == null ? null : addMinutes(hours * 60),
  );
  return token;
}

/** Resolves a cart token to its checkout row, or null when unknown/expired. */
export function checkoutFromToken(token) {
  if (!token) return null;
  return (
    db
      .prepare(
        `SELECT c.*
         FROM checkout_tokens t JOIN checkouts c ON c.id = t.checkout_id
         WHERE t.token_hash = ? AND (t.expires_at IS NULL OR t.expires_at > ?)`,
      )
      .get(sha256(token), nowIso()) ?? null
  );
}

