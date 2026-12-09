/**
 * Tokenised payment page for invoices and custom-request payment links.
 */
import { FormEvent, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Skeleton,
} from "../../components/ui";
import { SpamFolderNotice } from "../../components/SpamFolderNotice";
import { api, ApiError } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { label, money, moneyCurrencyMinor, moneyMajor } from "../../lib/format";
import { QRCodeSVG } from "qrcode.react";

type InvoiceData = {
  id?: number;
  kind?: "invoice" | "request" | "balance";
  invoiceNumber: string;
  description: string;
  template: string | null;
  service: string | null;
  hosting: string | null;
  domain: string | null;
  domainTld: string | null;
  email: string;
  amount: number;
  currency: string;
  status: string;
  fullPaymentConfirmed?: boolean;
  stage?: "deposit" | "final" | null;
  stagePayable?: boolean;
  stagePaid?: boolean;
  payment: {
    id?: number;
    provider: string;
    status: string;
    payAddress?: string | null;
    payAmount?: string | null;
    payCurrency?: string | null;
    network?: string | null;
    submittedAt?: string | null;
    retryRequestedAt?: string | null;
  } | null;
  providers: { id: string; label: string }[];
};

type FxQuote = {
  currency: string;
  amountMinor: number;
  minimumSatisfied: boolean;
  rate: number;
  fallbackReason: string | null;
  token: string;
  expiresAt: number;
};

type CryptoWallet = {
  currency: string;
  network: string;
  icon?: string;
  isDefault?: boolean;
};

export function InvoiceSuccess() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { data, loading, error, reload } = useFetch<InvoiceData>(
    token ? `/invoices/access?token=${encodeURIComponent(token)}` : null,
  );

  useEffect(() => {
    if (!token || data?.fullPaymentConfirmed) return;
    const timer = window.setInterval(reload, 4000);
    return () => window.clearInterval(timer);
  }, [data?.fullPaymentConfirmed, reload, token]);

  if (!token)
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <EmptyState
          title="Payment link is missing"
          body="Open the invoice link from your email."
        />
      </div>
    );
  if (loading && !data)
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <Skeleton className="h-64" />
      </div>
    );
  if (error)
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <EmptyState title="Payment status unavailable" body={error.message} />
      </div>
    );

  const paid = data?.fullPaymentConfirmed;
  return (
    <div className="mx-auto max-w-xl px-4 py-12 sm:py-16">
      <Card className="space-y-5 text-center">
        <div
          className={`mx-auto grid h-16 w-16 place-items-center rounded-full ${paid ? "bg-green-100 text-green-700" : "bg-brand-soft text-brand"}`}
        >
          {paid ? "✓" : "…"}
        </div>
        <div>
          <p className="text-xs font-semibold uppercase text-mute">
            Invoice {data?.invoiceNumber}
          </p>
          <h1 className="mt-2 font-display text-2xl font-bold">
            {paid ? "Payment confirmed" : "Confirming your payment"}
          </h1>
          <p className="mt-2 text-sm text-mute">
            {paid
              ? `We received ${money(data?.amount ?? 0, data?.currency ?? "USD")}. A confirmation was sent to ${data?.email ?? "your email"}.`
              : "We’re verifying the payment with the provider. This page will update automatically."}
          </p>
        </div>
        {paid ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Link
              to={
                data?.id ? `/account/invoices/${data.id}` : "/account/invoices"
              }
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-signal px-5 text-sm font-semibold text-[#12201F]"
            >
              View invoice
            </Link>
            <Link
              to="/"
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-line px-5 text-sm font-semibold"
            >
              Back to store
            </Link>
          </div>
        ) : (
          <div className="h-1.5 overflow-hidden rounded bg-line">
            <div className="h-full w-1/3 animate-pulse bg-brand" />
          </div>
        )}
      </Card>
    </div>
  );
}

export default function InvoicePayment({
  kind = "invoice",
}: {
  kind?: "invoice" | "request";
}) {
  const documentType = kind === "invoice" ? "invoice" : "payment request";
  const paymentApi =
    kind === "invoice" ? "/invoices" : "/development-requests/payment";
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const stage = params.get("stage") ?? "";
  const { data, loading, error, reload } = useFetch<InvoiceData>(
    token
      ? `${paymentApi}${kind === "invoice" ? "/access" : "-access"}?token=${encodeURIComponent(token)}${stage ? `&stage=${stage}` : ""}`
      : null,
  );
  const [countryCode, setCountryCode] = useState("");
  const [selectedWalletKey, setSelectedWalletKey] = useState("");
  const [provider, setProvider] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [fxQuote, setFxQuote] = useState<FxQuote | null>(null);
  const [fxLoading, setFxLoading] = useState(false);
  const [quoteClock, setQuoteClock] = useState(Date.now());
  const [quoteRevision, setQuoteRevision] = useState(0);
  const optionsPath = countryCode
    ? `/checkout/options?country=${encodeURIComponent(countryCode)}`
    : "/checkout/options";
  const options = useFetch<{
    countryCode: string | null;
    countries: { code: string; name: string; currency: string }[];
    wallets: CryptoWallet[];
  }>(token ? optionsPath : null);
  const wallets = options.data?.wallets ?? [];
  const selectedWallet = wallets.find(
    (wallet) => `${wallet.currency}:${wallet.network}` === selectedWalletKey,
  );
  const activePayment =
    data?.payment &&
    ["initiated", "pending", "partially_paid"].includes(data.payment.status)
      ? data.payment
      : null;
  const selectedProviderActive = activePayment?.provider === provider;

  useEffect(() => {
    if (!provider && data?.providers.length) setProvider(data.providers[0].id);
  }, [data?.providers, provider]);
  useEffect(() => {
    if (!countryCode && options.data?.countryCode)
      setCountryCode(options.data.countryCode);
  }, [countryCode, options.data]);
  useEffect(() => {
    if (!selectedWalletKey && wallets.length) {
      const wallet = wallets.find((item) => item.isDefault) ?? wallets[0];
      setSelectedWalletKey(`${wallet.currency}:${wallet.network}`);
    }
  }, [selectedWalletKey, wallets]);
  useEffect(() => {
    if (
      provider !== "flutterwave" ||
      selectedProviderActive ||
      data?.stagePayable === false ||
      !["awaiting_payment", "confirm_payment", "in_progress"].includes(
        data?.status ?? "",
      )
    ) {
      setFxQuote(null);
      return;
    }
    let live = true;
    setFxLoading(true);
    setFxQuote(null);
    api<FxQuote>(`${paymentApi}${kind === "invoice" ? "/quote" : "-quote"}`, {
      method: "POST",
      body: {
        token,
        stage: stage || undefined,
        countryCode: countryCode || undefined,
      },
    })
      .then((quote) => {
        if (live) setFxQuote(quote);
      })
      .catch((e) => {
        if (live) setErr((e as ApiError).message);
      })
      .finally(() => {
        if (live) setFxLoading(false);
      });
    return () => {
      live = false;
    };
  }, [
    countryCode,
    data?.stagePayable,
    data?.status,
    kind,
    paymentApi,
    provider,
    quoteRevision,
    selectedProviderActive,
    token,
  ]);
  useEffect(() => {
    if (!fxQuote) return;
    const timer = window.setInterval(() => setQuoteClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [fxQuote]);
  useEffect(() => {
    if (
      kind !== "invoice" ||
      data?.payment?.provider !== "flutterwave" ||
      !["initiated", "pending"].includes(data.payment.status)
    )
      return;
    const timer = window.setInterval(reload, 5000);
    return () => window.clearInterval(timer);
  }, [data?.payment?.provider, data?.payment?.status, kind, reload]);

  async function retryPayment() {
    setBusy(true);
    setErr("");
    try {
      await api<{ retried: boolean }>(
        kind === "invoice"
          ? "/invoices/crypto-retry"
          : "/development-requests/crypto-retry",
        {
          method: "POST",
          body: {
            token,
            paymentId: data?.payment?.id,
            stage: stage || undefined,
          },
        },
      );
      reload();
      setQuoteRevision((revision) => revision + 1);
    } catch (e) {
      setErr((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitCryptoPayment() {
    setBusy(true);
    setErr("");
    try {
      await api("/invoices/crypto-submitted", {
        method: "POST",
        body: { token, paymentId: data?.payment?.id },
      });
      reload();
    } catch (e) {
      setErr((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  async function pay(event: FormEvent) {
    event.preventDefault();
    if (!provider) return setErr("Choose a payment method.");
    if (
      provider === "flutterwave" &&
      !selectedProviderActive &&
      (!fxQuote || quoteClock >= fxQuote.expiresAt || !fxQuote.minimumSatisfied)
    )
      return setErr("Refresh the card conversion quote and try again.");
    setBusy(true);
    setErr("");
    try {
      const result = await api<{ redirectUrl: string | null }>(
        `${paymentApi}${kind === "invoice" ? "/pay" : "-pay"}`,
        {
          method: "POST",
          body: {
            token,
            stage: stage || undefined,
            provider,
            payCurrency:
              provider === "manual_crypto"
                ? selectedWallet?.currency.toLowerCase()
                : undefined,
            payNetwork:
              provider === "manual_crypto"
                ? selectedWallet?.network
                : undefined,
            countryCode: countryCode || undefined,
            fxQuoteToken: fxQuote?.token,
          },
        },
      );
      if (result.redirectUrl) window.location.assign(result.redirectUrl);
      else if (provider === "manual_crypto") {
        window.location.assign(
          kind === "invoice"
            ? `/invoice/crypto?token=${encodeURIComponent(token)}`
            : `/checkout/crypto?token=${encodeURIComponent(token)}${stage ? `&stage=${encodeURIComponent(stage)}` : ""}`,
        );
      } else {
        reload();
        setBusy(false);
      }
    } catch (e) {
      setErr((e as ApiError).message);
      setBusy(false);
    }
  }

  if (!token)
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <EmptyState
          title={
            kind === "invoice"
              ? "Invoice link is missing"
              : "Payment link is missing"
          }
          body={`Open the payment link from your ${documentType} email.`}
        />
      </div>
    );
  if (loading)
    return (
      <div className="mx-auto max-w-xl space-y-4 px-4 py-16">
        <Skeleton className="h-12" />
        <Skeleton className="h-64" />
      </div>
    );
  if (error || !data)
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <EmptyState
          title={
            kind === "invoice"
              ? "Invoice unavailable"
              : "Payment request unavailable"
          }
          body={
            error?.message ??
            `This ${documentType} link is invalid or has expired.`
          }
        />
      </div>
    );

  const payable =
    ["awaiting_payment", "confirm_payment", "in_progress"].includes(
      data.status,
    ) && data.stagePayable !== false;
  const paymentAwaitingReview =
    data.payment?.status === "pending" &&
    !!data.payment?.submittedAt &&
    !data.payment?.retryRequestedAt;
  const fxQuoteExpired = !fxQuote || quoteClock >= fxQuote.expiresAt;
  const documentLabel =
    data.kind === "balance"
      ? "Order"
      : data.kind === "request" || kind === "request"
        ? "Payment request"
        : "Invoice";
  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:py-16">
      <Card className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs text-mute">
              {documentLabel} {data.invoiceNumber}
            </p>
            <h1 className="mt-1 text-2xl font-bold">{data.description}</h1>
            <p className="mt-1 text-sm text-mute">Billed to {data.email}</p>
          </div>
          <Badge>{label(data.status)}</Badge>
        </div>

        {(data.template ||
          data.service ||
          data.hosting ||
          data.domain ||
          data.domainTld) && (
          <dl className="grid gap-2 border-y border-line py-4 text-sm sm:grid-cols-2">
            {data.template && (
              <div>
                <dt className="text-mute">Website</dt>
                <dd className="font-medium">{data.template}</dd>
              </div>
            )}
            {data.service && (
              <div>
                <dt className="text-mute">Service</dt>
                <dd className="font-medium">{data.service}</dd>
              </div>
            )}
            {data.hosting && (
              <div>
                <dt className="text-mute">Hosting</dt>
                <dd className="font-medium">{data.hosting}</dd>
              </div>
            )}
            {data.domain && (
              <div>
                <dt className="text-mute">Domain</dt>
                <dd className="font-medium">{data.domain}</dd>
              </div>
            )}
            {data.domainTld && (
              <div>
                <dt className="text-mute">Domain registration</dt>
                <dd className="font-medium">{data.domainTld} · 1 year</dd>
              </div>
            )}
          </dl>
        )}

        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm text-mute">Amount due</span>
          <span className="text-2xl font-bold">
            {money(data.amount, data.currency)}
          </span>
        </div>

        {data.fullPaymentConfirmed ? (
          <div className="space-y-4">
            <Alert kind="success">
              This {documentType} has been paid. A receipt was sent to your
              email.
            </Alert>
            <SpamFolderNotice />
          </div>
        ) : data.stagePaid ? (
          <Alert kind="success">
            {data.stage === "deposit"
              ? "Your initial payment has been confirmed. The remaining balance is due before handover."
              : "Your final payment has been confirmed."}
          </Alert>
        ) : kind === "invoice" && activePayment?.provider === "flutterwave" ? (
          <Alert kind="info">
            We’re confirming your payment. This page will update automatically.
          </Alert>
        ) : paymentAwaitingReview ? (
          <div className="space-y-3">
            <Alert kind="info">
              Your payment notice was submitted and is awaiting review. We’ll
              email you when it has been checked.
            </Alert>
            {err && <Alert>{err}</Alert>}
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              loading={busy}
              onClick={retryPayment}
            >
              Make payment again
            </Button>
          </div>
        ) : kind === "invoice" &&
          data.payment?.provider === "manual_crypto" &&
          data.payment.status === "pending" &&
          !data.payment.submittedAt &&
          data.payment.payAddress ? (
          <div className="space-y-4">
            <Alert kind="info">
              Send the exact amount below, then report the payment for review.
            </Alert>
            <div className="flex flex-wrap items-center gap-4 border-y border-line py-4">
              <QRCodeSVG value={data.payment.payAddress} size={112} />
              <dl className="grid min-w-0 flex-1 gap-3 text-sm">
                <div>
                  <dt className="text-mute">Amount</dt>
                  <dd className="font-semibold">
                    {data.payment.payAmount} {data.payment.payCurrency}
                    {data.payment.network ? ` · ${data.payment.network}` : ""}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-mute">Wallet address</dt>
                  <dd className="break-all font-mono text-xs">
                    {data.payment.payAddress}
                  </dd>
                </div>
              </dl>
            </div>
            {err && <Alert>{err}</Alert>}
            <Button
              type="button"
              className="w-full"
              loading={busy}
              onClick={submitCryptoPayment}
            >
              I sent the payment
            </Button>
          </div>
        ) : data.stage === "final" && data.stagePayable === false ? (
          <Alert kind="info">
            The final payment will be available after the initial payment is
            confirmed.
          </Alert>
        ) : payable ? (
          <form onSubmit={pay} className="space-y-4">
            {provider === "flutterwave" && !selectedProviderActive && (
              <>
                {!!options.data?.countries.length && (
                  <div>
                    <label
                      htmlFor="invoice-country"
                      className="mb-1.5 block text-sm font-medium"
                    >
                      Country or region
                    </label>
                    <select
                      id="invoice-country"
                      value={countryCode}
                      onChange={(event) => setCountryCode(event.target.value)}
                      className="min-h-[44px] w-full rounded-lg border border-line bg-surface px-3 text-base sm:text-sm"
                    >
                      {!countryCode && <option value="">Select country</option>}
                      {options.data.countries.map((country) => (
                        <option key={country.code} value={country.code}>
                          {country.name} ({country.currency})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {fxLoading && <Skeleton className="h-14" />}
                {fxQuote && (
                  <div className="border-t border-line pt-3">
                    <p className="text-xl font-bold text-ink">
                      You will pay:{" "}
                      {moneyCurrencyMinor(
                        fxQuote.amountMinor,
                        fxQuote.currency,
                      )}
                    </p>
                    {fxQuote.currency !== data.currency && (
                      <p className="mt-1 text-xs text-mute">
                        Converted from {money(data.amount, data.currency)} at 1{" "}
                        {data.currency} ={" "}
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
                        {moneyMajor(1, fxQuote.currency)}. Choose another
                        payment method.
                      </p>
                    )}
                    {fxQuoteExpired && (
                      <div className="mt-2 flex items-center justify-between gap-3">
                        <span className="text-xs text-red-700">
                          This conversion quote expired.
                        </span>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() =>
                            setQuoteRevision((revision) => revision + 1)
                          }
                          disabled={fxLoading}
                        >
                          Refresh rate
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-semibold">
                Choose payment method
              </legend>
              {data.providers.map((method) => (
                <button
                  key={method.id}
                  type="button"
                  aria-pressed={provider === method.id}
                  onClick={() => setProvider(method.id)}
                  className={`flex min-h-14 w-full items-center justify-between rounded-lg border px-4 text-left text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${provider === method.id ? "border-brand bg-brand-soft ring-1 ring-brand/20" : "border-line hover:border-brand/50"}`}
                >
                  {method.label}
                  <span
                    className={`grid h-5 w-5 place-items-center rounded-full border ${provider === method.id ? "border-brand bg-brand text-white" : "border-line"} shrink-0`}
                    aria-hidden="true"
                  >
                    {provider === method.id ? "✓" : ""}
                  </span>
                </button>
              ))}
            </fieldset>
            {provider === "manual_crypto" && (
              <div>
                <label
                  htmlFor="invoice-crypto-wallet"
                  className="mb-1.5 block text-sm font-medium"
                >
                  Cryptocurrency wallet
                </label>
                <select
                  id="invoice-crypto-wallet"
                  value={selectedWalletKey}
                  onChange={(event) => setSelectedWalletKey(event.target.value)}
                  disabled={options.loading || wallets.length === 0}
                  className="min-h-[44px] w-full rounded-lg border border-line bg-surface px-3 text-base sm:text-sm"
                  required
                >
                  {!selectedWalletKey && (
                    <option value="">
                      {options.loading ? "Loading wallets…" : "Select a wallet"}
                    </option>
                  )}
                  {wallets.map((wallet) => {
                    const key = `${wallet.currency}:${wallet.network}`;
                    return (
                      <option key={key} value={key}>
                        {wallet.currency} · {wallet.network}
                      </option>
                    );
                  })}
                </select>
                {options.error && <Alert>{options.error.message}</Alert>}
                {!options.loading && !options.error && wallets.length === 0 && (
                  <p className="mt-1 text-sm text-red-700">
                    No cryptocurrency wallets are currently available.
                  </p>
                )}
              </div>
            )}
            {data.providers.length === 0 && (
              <Alert>
                No payment methods are currently available. Contact the store
                for assistance.
              </Alert>
            )}
            {err && <Alert>{err}</Alert>}
            <Button
              type="submit"
              loading={busy}
              disabled={
                !provider ||
                data.providers.length === 0 ||
                (provider === "manual_crypto" &&
                  (options.loading || !selectedWallet)) ||
                (provider === "flutterwave" &&
                  !selectedProviderActive &&
                  (fxLoading ||
                    !fxQuote ||
                    fxQuoteExpired ||
                    !fxQuote.minimumSatisfied))
              }
              className="w-full"
            >
              Continue to payment
            </Button>
          </form>
        ) : (
          <Alert>
            This {documentType} is no longer payable. Contact the store if you
            need help.
          </Alert>
        )}
      </Card>
    </div>
  );
}
