/**
 * Signs and verifies short-lived FX quotes so the amount a customer sees is the amount charged.
 */
import crypto from "node:crypto";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/errors.js";
import { randomToken, safeEqual } from "../../utils/crypto.js";

const QUOTE_TTL_MS = 3 * 60 * 1000;
const SIGNING_KEY = crypto
  .createHmac("sha256", env.SESSION_SECRET)
  .update("padisite-checkout-fx-quote-v1")
  .digest();

function signature(payload) {
  return crypto
    .createHmac("sha256", SIGNING_KEY)
    .update(payload)
    .digest("base64url");
}

export function signFxQuote({ totalMinor, baseCurrency, countryCode, charge }) {
  const expiresAt = Date.now() + QUOTE_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({
      id: randomToken(12),
      totalMinor,
      baseCurrency,
      countryCode,
      chargeCurrency: charge.currency,
      chargedAmount: charge.amountMinor,
      rate: charge.rate,
      minimumSatisfied: charge.minimumSatisfied,
      fallbackReason: charge.fallbackReason,
      expiresAt,
    }),
  ).toString("base64url");
  return { token: `${payload}.${signature(payload)}`, expiresAt };
}

export function verifyFxQuote(token, expected) {
  const [payload, providedSignature, extra] = String(token ?? "").split(".");
  if (
    !payload ||
    !providedSignature ||
    extra ||
    !safeEqual(providedSignature, signature(payload))
  )
    throw new AppError(
      422,
      "FX_QUOTE_INVALID",
      "Refresh the card conversion quote and try again.",
    );

  let quote;
  try {
    quote = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw new AppError(
      422,
      "FX_QUOTE_INVALID",
      "Refresh the card conversion quote and try again.",
    );
  }

  if (quote.expiresAt <= Date.now())
    throw new AppError(
      409,
      "FX_QUOTE_EXPIRED",
      "The card conversion quote expired. Refresh it and try again.",
    );
  if (
    quote.totalMinor !== expected.totalMinor ||
    quote.baseCurrency !== expected.baseCurrency ||
    quote.countryCode !== expected.countryCode
  )
    throw new AppError(
      422,
      "FX_QUOTE_MISMATCH",
      "The cart or country changed. Refresh the card conversion quote.",
    );

  return {
    currency: quote.chargeCurrency,
    amountMinor: quote.chargedAmount,
    rate: quote.rate,
    minimumSatisfied: quote.minimumSatisfied,
    fallbackReason: quote.fallbackReason,
  };
}
