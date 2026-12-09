/**
 * Country to currency mapping and the list of currencies Flutterwave supports.
 */
import countryToCurrency from "country-to-currency";

export const flutterwaveCurrencies = new Set([
  "CAD",
  "EUR",
  "GBP",
  "GHS",
  "GMD",
  "KES",
  "LRD",
  "MWK",
  "NGN",
  "RWF",
  "SLL",
  "TZS",
  "UGX",
  "USD",
  "XAF",
  "XOF",
  "ZAR",
  "ZMW",
]);

export const countryCurrency = (countryCode) =>
  countryToCurrency[String(countryCode ?? "").toUpperCase()] ?? null;

export const countryOptions = Object.entries(countryToCurrency)
  .filter(([, currency]) => flutterwaveCurrencies.has(currency))
  .map(([code, currency]) => ({
    code,
    currency,
    name: new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code,
  }))
  .sort((a, b) => a.name.localeCompare(b.name));
