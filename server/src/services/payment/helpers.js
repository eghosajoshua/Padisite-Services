/**
 * Provider-level building blocks shared by every payment flow (single request, invoice, cart):
 * which providers are enabled, how a card charge is derived from a signed FX quote, and how manual
 * crypto instructions (wallet + amount) are produced.
 */
import { AppError } from "../../utils/errors.js";
import { providerConfig } from "./config.js";
import * as flw from "./flutterwave.js";
import { cryptoUnitsPerBase } from "./cryptoExchange.js";
import { verifyFxQuote } from "./fxQuote.service.js";

/** Payment methods the customer can currently choose. */
export function availableProviders() {
  const config = providerConfig();
  return [
    config.flutterwave.enabled &&
      config.flutterwave.rate > 0 && {
        id: "flutterwave",
        label: "Card / bank transfer",
        chargeCurrency: config.flutterwave.currency,
        rate: config.flutterwave.rate,
      },
    config.crypto.enabled && { id: "manual_crypto", label: "Cryptocurrency" },
  ].filter(Boolean);
}

export function assertProviderAvailable(provider) {
  if (!availableProviders().some((method) => method.id === provider))
    throw new AppError(
      400,
      "PROVIDER_DISABLED",
      "That payment method is not available right now.",
    );
}

/**
 * Card charge for `amount` (minor units of the store currency). A signed FX quote is required so the
 * customer is charged exactly what they were shown; `allowLiveQuote` lets trusted server-side flows
 * (balance reminders) fetch a fresh rate instead.
 */
export async function cardCharge({
  amount,
  fxQuoteToken,
  countryCode,
  allowLiveQuote = false,
}) {
  let charge;
  if (fxQuoteToken)
    charge = verifyFxQuote(fxQuoteToken, {
      totalMinor: amount,
      baseCurrency: providerConfig().base,
      countryCode: countryCode ?? null,
    });
  else if (allowLiveQuote) charge = await flw.chargeFor(amount);
  else
    throw new AppError(
      422,
      "FX_QUOTE_REQUIRED",
      "Refresh the card conversion quote and try again.",
    );
  flw.assertChargeMinimum(charge);
  return charge;
}

/** Looks up the configured wallet for a currency + network. */
export function findWallet(payCurrency, payNetwork) {
  const wallet = providerConfig().crypto.wallets.find(
    (item) =>
      item.currency.toLowerCase() === String(payCurrency ?? "").toLowerCase() &&
      item.network === payNetwork,
  );
  if (!wallet)
    throw new AppError(
      422,
      "CRYPTO_WALLET_INVALID",
      "Choose a supported cryptocurrency wallet.",
    );
  return wallet;
}

/**
 * Manual crypto instructions for `amount` minor units of `baseCurrency`.
 * @returns column values for the payment row (address, amount, currency, raw_response JSON).
 */
export async function cryptoInstructions({
  amount,
  payCurrency,
  payNetwork,
  baseCurrency = providerConfig().base,
}) {
  const wallet = findWallet(payCurrency, payNetwork);
  const { rate, date: rateDate } = await cryptoUnitsPerBase(wallet, baseCurrency);
  const cryptoAmount = Number(((amount / 100) * rate).toFixed(12));
  if (!Number.isFinite(cryptoAmount) || cryptoAmount <= 0)
    throw new AppError(
      422,
      "CRYPTO_RATE_INVALID",
      "The live crypto conversion rate is too small for this payment.",
    );
  return {
    pay_address: wallet.address,
    pay_amount: String(cryptoAmount),
    pay_currency: wallet.currency.toUpperCase(),
    raw_response: JSON.stringify({
      network: wallet.network,
      rate,
      rateDate,
      quoteCurrency: baseCurrency,
    }),
  };
}

/** Safe JSON.parse for the free-form raw_response column. */
export function parseRaw(value) {
  try {
    return JSON.parse(value ?? "{}") ?? {};
  } catch {
    return {};
  }
}
