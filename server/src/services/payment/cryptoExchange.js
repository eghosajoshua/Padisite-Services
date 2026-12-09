/**
 * Looks up live crypto-per-base-currency rates for manual crypto payments.
 */
import { AppError } from "../../utils/errors.js";

const CURRENCY_API =
  "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies";
const CURRENCY_API_FALLBACK =
  "https://latest.currency-api.pages.dev/v1/currencies";
const CACHE_MS = 45_000;
const cache = new Map();

export async function cryptoUnitsPerBase(wallet, currency) {
  const ticker = String(wallet.currency ?? "").toLowerCase();
  const base = String(currency ?? "").toLowerCase();
  if (!/^[a-z0-9]{2,15}$/.test(ticker) || !/^[a-z]{3}$/.test(base))
    throw new AppError(
      422,
      "CRYPTO_CURRENCY_INVALID",
      "The configured cryptocurrency or store currency is invalid.",
    );

  let data =
    cache.get(base)?.expiresAt > Date.now() ? cache.get(base).data : null;
  let rate = Number(data?.[base]?.[ticker]);
  if (!Number.isFinite(rate) || rate <= 0) {
    data = null;
    let responseWithBase = null;
    const urls = [CURRENCY_API, CURRENCY_API_FALLBACK].map(
      (api) => `${api}/${encodeURIComponent(base)}.json`,
    );
    for (const url of urls) {
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(6000),
        });
        if (!response.ok) continue;
        const candidate = await response.json().catch(() => null);
        if (!candidate?.[base] || typeof candidate[base] !== "object") continue;
        responseWithBase ??= candidate;
        const candidateRate = Number(candidate[base][ticker]);
        if (Number.isFinite(candidateRate) && candidateRate > 0) {
          data = candidate;
          rate = candidateRate;
          break;
        }
      } catch {
        // Continue to the fallback endpoint.
      }
    }
    if (!data && responseWithBase)
      throw new AppError(
        422,
        "CRYPTO_RATE_NOT_FOUND",
        `No live ${ticker.toUpperCase()} conversion is available for ${currency}. Check the asset ticker and store currency.`,
      );
    if (!data)
      throw new AppError(
        502,
        "CRYPTO_RATE_UNAVAILABLE",
        "Live crypto conversion is temporarily unavailable. Please try again.",
      );
    cache.set(base, { data, expiresAt: Date.now() + CACHE_MS });
  }

  if (!Number.isFinite(rate) || rate <= 0)
    throw new AppError(
      422,
      "CRYPTO_RATE_NOT_FOUND",
      `No live ${ticker.toUpperCase()} conversion is available for ${currency}. Check the asset ticker and store currency.`,
    );
  return { rate, date: data.date ?? null };
}
