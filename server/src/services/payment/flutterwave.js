/**
 * Flutterwave integration: charge amount conversion, hosted checkout creation and verification.
 */
import { AppError } from "../../utils/errors.js";
import { safeEqual } from "../../utils/crypto.js";
import { providerConfig } from "./config.js";
import { countryCurrency, flutterwaveCurrencies } from "../currency.service.js";

const BASE = "https://api.flutterwave.com/v3";
const FX_BASE = "https://open.er-api.com/v6/latest";

function currencyDigits(currency) {
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits;
  } catch {
    return 2;
  }
}

function toCurrencyMinor(amount, currency) {
  return Math.round(Number(amount) * 10 ** currencyDigits(currency));
}

function fromCurrencyMinor(amount, currency) {
  return amount / 10 ** currencyDigits(currency);
}

function makeCharge(currency, amountMinor, rate, fallbackReason = null) {
  return {
    currency,
    amountMinor,
    amountMajor: fromCurrencyMinor(amountMinor, currency),
    rate,
    fallbackReason,
    minimumSatisfied: fromCurrencyMinor(amountMinor, currency) > 1,
  };
}

export function assertChargeMinimum(charge) {
  if (fromCurrencyMinor(charge.amountMinor, charge.currency) > 1) return;
  const minimum = new Intl.NumberFormat("en", {
    style: "currency",
    currency: charge.currency,
  }).format(1);
  throw new AppError(
    422,
    "CARD_AMOUNT_TOO_LOW",
    `Card payments require a charge greater than ${minimum}. Increase the order total or choose another payment method.`,
  );
}

async function exchangeRate(from, to) {
  if (from === to) return 1;
  const response = await fetch(`${FX_BASE}/${encodeURIComponent(from)}`, {
    headers: { "Cache-Control": "no-cache" },
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) return null;
  const result = await response.json();
  if (result?.result !== "success" || !result.rates) return null;
  const rate = Number(result.rates[to]);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}
const call = async (path, init = {}) => {
  const { secretKey } = providerConfig().flutterwave;
  const res = await globalThis.fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
};

/** Returns the local Flutterwave charge while keeping the order total in its base currency. */
export async function chargeFor(totalMinor, countryCode = null) {
  const { base, fxMarkupPercent } = providerConfig();
  const localCurrency = countryCurrency(countryCode);
  const currency =
    localCurrency && flutterwaveCurrencies.has(localCurrency)
      ? localCurrency
      : base;
  if (currency === base)
    return makeCharge(
      base,
      totalMinor,
      1,
      localCurrency && localCurrency !== base ? "unsupported_currency" : null,
    );

  try {
    const marketRate = await exchangeRate(base, currency);
    if (marketRate) {
      const rate = marketRate * (1 + fxMarkupPercent / 100);
      return makeCharge(
        currency,
        toCurrencyMinor((totalMinor / 100) * rate, currency),
        rate,
      );
    }
  } catch {
    // Keep checkout available in the configured base currency if FX is unavailable.
  }
  return makeCharge(base, totalMinor, 1, "fx_unavailable");
}

export async function createPayment({
  txRef,
  charge,
  email,
  phone,
  name,
  orderNumber,
  returnUrl,
  description,
}) {
  const { ok, data } = await call("/payments", {
    method: "POST",
    body: JSON.stringify({
      tx_ref: txRef,
      amount: fromCurrencyMinor(charge.amountMinor, charge.currency),
      currency: charge.currency,
      redirect_url: returnUrl,
      customer: { email, phonenumber: phone || undefined, name: name || email },
      customizations: {
        title: description ? "Padisite invoice" : "Padisite order",
        description: description
          ? `${description} (${orderNumber})`
          : orderNumber,
      },
      meta: { order_number: orderNumber },
    }),
  });
  if (!ok || data.status !== "success" || !data.data?.link)
    throw new AppError(
      502,
      "PROVIDER_ERROR",
      "Could not start the card payment. Please try again.",
      { provider: data.message },
    );
  return { url: data.data.link };
}

/** Verifies with Flutterwave's API (never trusts the browser redirect or the webhook body). */
export async function verify(payment) {
  const { ok, data } = await call(
    `/transactions/verify_by_reference?tx_ref=${encodeURIComponent(payment.tx_ref)}`,
  );
  if (!ok || data.status !== "success" || !data.data)
    return { status: "pending", raw: data }; // not attempted yet
  const t = data.data;
  const out = {
    providerReference: String(t.id),
    raw: data,
    amountReceived: toCurrencyMinor(t.amount, t.currency),
  };
  if (t.status === "successful") {
    const valid =
      t.tx_ref === payment.tx_ref &&
      String(t.currency).toUpperCase() === payment.charged_currency &&
      toCurrencyMinor(t.amount, t.currency) >= payment.charged_amount;
    return valid
      ? { ...out, status: "confirmed" }
      : { ...out, status: "pending", flag: "amount_mismatch" };
  }
  if (t.status === "failed") return { ...out, status: "failed" };
  return { ...out, status: "pending" };
}

export function verifyWebhookSignature(headerValue) {
  const { webhookHash } = providerConfig().flutterwave;
  return !!webhookHash && !!headerValue && safeEqual(headerValue, webhookHash);
}
