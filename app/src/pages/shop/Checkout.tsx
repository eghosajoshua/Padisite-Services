/**
 * Checkout: contact details, services, payment method and deposit-or-full choice.
 */
import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { useCart } from "../../context/CartContext";
import { useCartQuote } from "../../hooks/useCartQuote";
import { useFetch } from "../../hooks/useFetch";
import {
  Alert,
  Button,
  Card,
  EmptyState,
  Input,
  Skeleton,
} from "../../components/ui";
import { QuoteLine, Totals } from "../../components/QuoteLines";
import { fieldErr } from "../auth/AuthShell";
import { IconLock, IconTag } from "../../components/icons";
import { money, moneyCurrencyMinor, moneyMajor } from "../../lib/format";

export default function Checkout() {
  const { user } = useAuth();
  const cart = useCart();
  const nav = useNavigate();
  const [countryCode, setCountryCode] = useState("");
  const [quoteClock, setQuoteClock] = useState(Date.now());
  const [provider, setProvider] = useState("");
  const [paymentType, setPaymentType] = useState<"deposit" | "full">("full");
  const {
    quote,
    fxQuote,
    error: qErr,
    badKeys,
    loading,
    reload: reloadQuote,
  } = useCartQuote(
    cart.items,
    cart.coupon,
    provider === "flutterwave"
      ? { provider, countryCode: countryCode || undefined, paymentType }
      : { provider: provider || undefined, paymentType },
  );
  const optionsPath = countryCode
    ? `/checkout/options?country=${encodeURIComponent(countryCode)}`
    : "/checkout/options";
  const opts = useFetch<{
    countryCode: string | null;
    countryCurrency: string | null;
    countries: { code: string; name: string; currency: string }[];
    providers: {
      id: string;
      label: string;
    }[];
    depositPercent: number;
  }>(optionsPath);
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState(cart.coupon);
  const [couponMsg, setCouponMsg] = useState("");
  const couponBad = qErr?.code === "COUPON_INVALID";

  function applyCoupon() {
    setCouponMsg("");
    cart.setCoupon(code.trim());
  }

  // An invalid code is dropped from the cart so the order total stays visible and payable.
  useEffect(() => {
    if (couponBad) {
      setCouponMsg(qErr?.message ?? "That discount code is not valid.");
      cart.setCoupon("");
    }
  }, [couponBad]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (user) {
      setEmail(user.email);
      if (user.phone && !phone) setPhone(user.phone);
    }
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!countryCode && opts.data?.countryCode)
      setCountryCode(opts.data.countryCode);
  }, [countryCode, opts.data]);
  useEffect(() => {
    if (!provider && opts.data?.providers.length)
      setProvider(opts.data.providers[0].id);
  }, [opts.data, provider]);
  useEffect(() => {
    if (!fxQuote) return;
    const timer = window.setInterval(() => setQuoteClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [fxQuote]);
  if (!cart.items.length)
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <EmptyState
          title="Nothing to check out"
          body="Your cart is empty."
          action={
            <Link to="/">
              <Button>Home</Button>
            </Link>
          }
        />
      </div>
    );

  const blocked = Object.keys(badKeys).length > 0 || (!!qErr && !couponBad);
  const fxQuoteExpired = !fxQuote || quoteClock >= fxQuote.expiresAt;
  const depositPercent = opts.data?.depositPercent ?? 0;
  const depositAvailable =
    depositPercent > 0 &&
    !!quote?.lines.some(
      (line: any) => line.templateId && line.services?.length,
    );
  const depositAmount = quote
    ? Math.max(1, Math.ceil((quote.total * depositPercent) / 100))
    : 0;
  const paymentAmount = quote
    ? paymentType === "deposit" && depositAvailable
      ? depositAmount
      : quote.total
    : 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const r = await api<{ redirectUrl: string }>("/checkout/pay", {
        method: "POST",
        body: {
          items: cart.items.map((i) =>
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
          couponCode: cart.coupon || null,
          email,
          phone: phone || null,
          provider,
          paymentType,
          countryCode: countryCode || undefined,
          fxQuoteToken: fxQuote?.token,
        },
      });
      if (r.redirectUrl.startsWith(window.location.origin))
        nav(r.redirectUrl.slice(window.location.origin.length));
      else window.location.href = r.redirectUrl;
    } catch (x) {
      setErr(x as ApiError);
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold">Checkout</h1>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3 py-1.5 text-xs font-bold text-brand-dark">
          <IconLock size={14} /> Secure checkout
        </span>
      </div>
      <form
        onSubmit={submit}
        className="mt-6 grid gap-6 lg:grid-cols-[1fr_400px]"
        noValidate
      >
        <div className="space-y-5">
          <Card className="space-y-5">
            <h2 className="flex items-center gap-3 text-lg font-bold">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-brand text-sm font-bold text-white shrink-0">
                1
              </span>
              Your details
            </h2>
            <Input
              label="Email address"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={!!user}
              error={fieldErr(err, "email")}
              hint={
                user
                  ? "Using your account email. This order will appear in your dashboard."
                  : "No account needed. We'll email your order confirmation and create your account automatically."
              }
              required
            />
            <Input
              label="Phone (optional)"
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              error={fieldErr(err, "phone")}
            />
          </Card>

          <Card className="space-y-5">
            <h2 className="flex items-center gap-3 text-lg font-bold">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-brand text-sm font-bold text-white shrink-0">
                2
              </span>
              Payment method
            </h2>
            {provider === "flutterwave" && !!opts.data?.countries.length && (
              <div>
                <label
                  htmlFor="checkout-country"
                  className="mb-1.5 block text-sm font-semibold"
                >
                  Country or region
                </label>
                <select
                  id="checkout-country"
                  value={countryCode}
                  onChange={(event) => setCountryCode(event.target.value)}
                  className="min-h-[48px] w-full rounded-xl border border-line bg-surface px-4 text-base sm:text-sm"
                >
                  {!countryCode && <option value="">Select country</option>}
                  {opts.data.countries.map((country) => (
                    <option key={country.code} value={country.code}>
                      {country.name} ({country.currency})
                    </option>
                  ))}
                </select>
              </div>
            )}
            {opts.loading ? (
              <Skeleton className="h-12" />
            ) : !opts.data?.providers.length ? (
              <Alert>
                No payment methods are available right now. Please contact
                support.
              </Alert>
            ) : (
              <div
                className="space-y-2"
                role="radiogroup"
                aria-label="Payment method"
              >
                {opts.data.providers.map((p) => (
                  <label
                    key={p.id}
                    className={`flex min-h-[76px] cursor-pointer items-center gap-4 rounded-xl border-2 px-4 py-3 transition-all ${provider === p.id ? "border-brand bg-brand-soft shadow-brand" : "border-line hover:border-brand/50"}`}
                  >
                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg font-bold ${p.id === "flutterwave" ? "bg-signal text-[#12201F]" : "bg-orange-100 text-orange-600"}`}
                      aria-hidden="true"
                    >
                      {p.id === "flutterwave" ? (
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          aria-hidden="true"
                          className="h-6 w-6 shrink-0"
                        >
                          <rect x="3" y="5" width="18" height="14" rx="2" />
                          <path d="M3 10h18M7 15h3" />
                        </svg>
                      ) : (
                        "₿"
                      )}
                    </span>
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="font-semibold">{p.label}</span>
                      <span className="block text-xs text-mute">
                        {p.id === "flutterwave"
                          ? "Secure hosted checkout"
                          : "Pay using cryptocurrency."}
                      </span>
                    </span>
                    <input
                      type="radio"
                      name="provider"
                      className="h-5 w-5 shrink-0 accent-brand"
                      checked={provider === p.id}
                      onChange={() => setProvider(p.id)}
                    />
                  </label>
                ))}
              </div>
            )}
          </Card>
        </div>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          <Card className="space-y-5 !p-5 sm:!p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold">Order summary</h2>
              <Link
                to="/cart"
                className="text-sm font-semibold text-brand-dark underline"
              >
                Edit
              </Link>
            </div>
            {quote ? (
              <div className="space-y-3">
                {quote.lines.map((l: any) => (
                  <div
                    key={l.index}
                    className="rounded-xl border border-line/70 bg-paper/60 p-3.5"
                  >
                    <p className="mb-2 font-display font-bold">
                      {l.templateName}
                    </p>
                    <QuoteLine line={l} currency={quote.currency} />
                  </div>
                ))}
              </div>
            ) : loading ? (
              <Skeleton className="h-24" />
            ) : null}
            <div
              className="rounded-xl border border-dashed border-brand/40 bg-brand-soft/40 p-3"
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  (e.target as HTMLElement).tagName === "INPUT"
                ) {
                  e.preventDefault();
                  applyCoupon();
                }
              }}
            >
              <div className="flex items-end gap-2">
                <Input
                  label="Discount code"
                  icon={<IconTag size={16} />}
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    setCouponMsg("");
                  }}
                  className="min-w-0 flex-1"
                  error={couponMsg || undefined}
                />
                <Button
                  type="button"
                  variant="secondary"
                  className="shrink-0 !px-4"
                  onClick={applyCoupon}
                >
                  Apply
                </Button>
              </div>
              {cart.coupon && (
                <button
                  type="button"
                  className="mt-2 text-xs font-semibold text-brand-dark underline"
                  onClick={() => {
                    cart.setCoupon("");
                    setCode("");
                    setCouponMsg("");
                  }}
                >
                  Remove code {cart.coupon}
                </button>
              )}
            </div>
            {quote && (
              <div className="border-t border-line pt-4">
                <Totals quote={quote} showSubtotal />
              </div>
            )}
            {depositAvailable && quote && (
              <fieldset className="space-y-2">
                <legend className="mb-2 text-sm font-semibold">
                  Choose payment amount
                </legend>
                {(
                  [
                    ["deposit", `Pay ${depositPercent}% now`, depositAmount],
                    ["full", "Pay in full", quote.total],
                  ] as const
                ).map(([type, title, amount]) => (
                  <label
                    key={type}
                    className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 ${paymentType === type ? "border-brand bg-brand-soft/60" : "border-line"}`}
                  >
                    <input
                      type="radio"
                      name="paymentType"
                      value={type}
                      checked={paymentType === type}
                      onChange={() => setPaymentType(type)}
                      className="h-4 w-4 accent-brand"
                    />
                    <span className="flex-1 text-sm font-semibold">
                      {title}
                    </span>
                    <span className="text-sm font-bold">
                      {money(amount, quote.currency)}
                    </span>
                  </label>
                ))}
                {paymentType === "deposit" && (
                  <p className="text-xs text-mute">
                    Remaining{" "}
                    {money(quote.total - paymentAmount, quote.currency)} is due
                    after your website is completed.
                  </p>
                )}
              </fieldset>
            )}
            {provider === "flutterwave" && fxQuote && quote && (
              <div className="rounded-xl bg-brand-soft p-3.5">
                <p className="text-lg font-bold text-ink">
                  You will pay:{" "}
                  {moneyCurrencyMinor(fxQuote.amountMinor, fxQuote.currency)}
                </p>
                {fxQuote.currency !== quote.currency && (
                  <p className="mt-1 text-xs text-mute">
                    Converted from{" "}
                    {new Intl.NumberFormat(undefined, {
                      style: "currency",
                      currency: quote.currency,
                    }).format(paymentAmount / 100)}{" "}
                    at 1 {quote.currency} ={" "}
                    {new Intl.NumberFormat(undefined, {
                      maximumSignificantDigits: 6,
                    }).format(fxQuote.rate)}{" "}
                    {fxQuote.currency}.
                  </p>
                )}
                {fxQuote.fallbackReason && (
                  <p className="mt-1 text-xs text-mute">
                    {fxQuote.fallbackReason === "fx_unavailable"
                      ? "Local rates are unavailable; the store currency will be charged."
                      : "This country’s currency is not supported; the store currency will be charged."}
                  </p>
                )}
                {!fxQuote.minimumSatisfied && (
                  <p className="mt-1 text-xs text-red-700">
                    Card payments require a charge greater than{" "}
                    {moneyMajor(1, fxQuote.currency)}. Increase the order total
                    or choose another payment method.
                  </p>
                )}
                {fxQuoteExpired ? (
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <span className="text-xs text-red-700">
                      This conversion quote expired.
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={reloadQuote}
                      disabled={loading}
                    >
                      Refresh rate
                    </Button>
                  </div>
                ) : null}
              </div>
            )}
            {((qErr && !couponBad) || Object.values(badKeys).length > 0) && (
              <Alert>
                {Object.values(badKeys)[0] ?? qErr?.message}{" "}
                <Link to="/cart" className="font-semibold underline">
                  Review cart
                </Link>
              </Alert>
            )}
            {err && !err.fields && <Alert>{err.message}</Alert>}
            <Button
              type="submit"
              className="w-full !min-h-[52px] text-base"
              loading={busy}
              disabled={
                !quote ||
                blocked ||
                !provider ||
                (provider === "flutterwave" &&
                  (!fxQuote ||
                    fxQuoteExpired ||
                    loading ||
                    !fxQuote.minimumSatisfied))
              }
            >
              <IconLock size={16} />
              {provider === "manual_crypto"
                ? "Continue to crypto payment"
                : paymentType === "deposit"
                  ? "Pay initial deposit"
                  : "Pay securely"}
            </Button>
          </Card>
        </aside>
      </form>
    </div>
  );
}
