/**
 * Debounced server quote for the cart with a small cache.
 */
import { useEffect, useState } from "react";
import { api, ApiError } from "../api/client";
import { CartItem } from "../context/CartContext";

const body = (items: CartItem[], coupon: string) => ({
  items: items.map((i) =>
    i.kind === "domain"
      ? { domainPlanId: i.domainPlanId }
      : i.kind === "hosting"
        ? { hostingPlanId: i.hostingPlanId }
        : {
            templateId: i.templateId,
            hostingPlanId: i.hostingPlanId,
            domainPlanId: i.ownDomain ? null : i.domainPlanId,
            ownDomain: i.ownDomain,
          },
  ),
  couponCode: coupon || null,
});

type PaymentQuote = {
  provider?: string;
  countryCode?: string;
  paymentType?: "deposit" | "full";
};
type QuoteResult = { quote: any; fxQuote: any };
const quoteCache = new Map<string, QuoteResult>();
const QUOTE_CACHE_LIMIT = 30;

export function clearCartQuoteCache() {
  quoteCache.clear();
}

function cacheQuote(sig: string, result: QuoteResult) {
  quoteCache.delete(sig);
  quoteCache.set(sig, result);
  if (quoteCache.size > QUOTE_CACHE_LIMIT) {
    const oldestSig = quoteCache.keys().next().value;
    if (oldestSig !== undefined) quoteCache.delete(oldestSig);
  }
}

/** Server-priced quote for the whole cart. On failure, identifies which items are no longer purchasable. */
export function useCartQuote(
  items: CartItem[],
  coupon: string,
  payment?: PaymentQuote,
) {
  const [quoteResult, setQuoteResult] = useState<{
    sig: string;
    result: QuoteResult;
  } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [badKeys, setBadKeys] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const sig = JSON.stringify({
    ...body(items, coupon),
    ...(payment
      ? {
          ...(payment.provider ? { provider: payment.provider } : {}),
          ...(payment.paymentType ? { paymentType: payment.paymentType } : {}),
          ...(payment.countryCode ? { countryCode: payment.countryCode } : {}),
        }
      : {}),
  });
  const cachedResult = quoteCache.get(sig);
  const currentResult =
    quoteResult?.sig === sig ? quoteResult.result : cachedResult;
  const quote = currentResult?.quote ?? null;
  const fxQuote = currentResult?.fxQuote ?? null;

  useEffect(() => {
    if (!items.length) {
      setQuoteResult(null);
      setError(null);
      setBadKeys({});
      return;
    }
    let live = true;
    setLoading(true);
    setError(null);
    setBadKeys({});
    const t = setTimeout(async () => {
      try {
        const r = await api("/checkout/quote", {
          method: "POST",
          body: JSON.parse(sig),
        });
        if (live) {
          const result = { quote: r.quote, fxQuote: r.fxQuote ?? null };
          cacheQuote(sig, result);
          setQuoteResult({ sig, result });
          setError(null);
          setBadKeys({});
        }
      } catch (e) {
        if (!live) return;
        setError(e as ApiError);
        if ((e as ApiError).code !== "COUPON_INVALID") {
          const bad: Record<string, string> = {};
          await Promise.all(
            items.map(async (it) => {
              try {
                await api("/checkout/quote", {
                  method: "POST",
                  body: body([it], ""),
                });
              } catch (x) {
                bad[it.key] = (x as ApiError).message;
              }
            }),
          );
          if (live) setBadKeys(bad);
        }
      } finally {
        if (live) setLoading(false);
      }
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, tick]);

  const reload = () => setTick((current) => current + 1);
  return { quote, fxQuote, error, badKeys, loading, reload };
}
