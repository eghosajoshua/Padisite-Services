/**
 * Payment return/status page: polls order status, shows crypto instructions and next steps.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import { useAuth } from "../../context/AuthContext";
import { useCart } from "../../context/CartContext";
import {
  Alert,
  Button,
  Card,
  ConfirmModal,
  Modal,
  Skeleton,
} from "../../components/ui";
import { SpamFolderNotice } from "../../components/SpamFolderNotice";
import { OrderItems, OrderSummary } from "../../components/OrderView";
import { QRCodeSVG } from "qrcode.react";
import { fmtDateTime, money } from "../../lib/format";

/** Landing page after the payment provider. It never trusts the redirect: it polls the server, which verifies with the provider. */
export default function CheckoutReturn({
  crypto = false,
  invoice = false,
}: {
  crypto?: boolean;
  invoice?: boolean;
}) {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const stage = searchParams.get("stage") ?? "";
  const nav = useNavigate();
  const { user } = useAuth();
  const cart = useCart();
  const [st, setSt] = useState<any>(null);
  const [order, setOrder] = useState<any>(null);
  const [err, setErr] = useState("");
  const [tries, setTries] = useState(0);
  const [cryptoSubmitted, setCryptoSubmitted] = useState(false);
  const cleared = useRef(false);

  useEffect(() => {
    if (!token || (crypto && cryptoSubmitted)) return;
    let live = true;
    let n = 0;
    const tick = async () => {
      try {
        const s = await api(
          invoice
            ? "/invoices/access?token=" + encodeURIComponent(token)
            : "/development-requests/status?token=" + encodeURIComponent(token),
        );
        if (!live) return;
        setSt(s);
        setTries(++n);
        if (
          s.payment?.status === "confirmed" &&
          s.totalPaid > 0 &&
          s.balanceDue > 0
        ) {
          if (!cleared.current) {
            cleared.current = true;
            cart.clear();
          }
          return;
        }
        if (crypto && s.payment?.submittedAt && !s.payment?.retryRequestedAt) {
          if (!cleared.current) {
            cleared.current = true;
            cart.clear();
          }
          setCryptoSubmitted(true);
          return;
        }
        if (invoice ? s.fullPaymentConfirmed : s.status === "paid") {
          if (!cleared.current) {
            cleared.current = true;
            cart.clear();
          }
          if (invoice)
            return nav(`/invoice/success?token=${encodeURIComponent(token)}`, {
              replace: true,
            });
          if (crypto)
            return nav(`/checkout/return?token=${encodeURIComponent(token)}`, {
              replace: true,
            });
          setOrder(
            (
              await api(
                "/development-requests/access?token=" +
                  encodeURIComponent(token),
              )
            ).order,
          );
          return;
        }
        if (
          ![
            "pending",
            "confirm_payment",
            "awaiting_payment",
            "in_progress",
          ].includes(s.status)
        )
          return;
        if (n < (crypto ? 600 : 60)) timer = setTimeout(tick, 3000);
      } catch (e: any) {
        if (live) setErr(e.message);
      }
    };
    let timer = setTimeout(tick, 0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [token, cryptoSubmitted]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!token || err)
    return (
      <Wrap>
        <Alert>{err || "This link is missing its token."}</Alert>
        <Link
          to="/find-request"
          className="mt-4 inline-block font-semibold text-brand"
        >
          Find my development request
        </Link>
      </Wrap>
    );
  if (!st)
    return (
      <Wrap>
        <Skeleton className="h-32" />
      </Wrap>
    );

  if (invoice && st.fullPaymentConfirmed)
    return (
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-8">
        <h1 className="text-2xl font-bold">Invoice payment confirmed</h1>
        <p className="text-sm text-mute">
          We emailed a confirmation to <b>{st.email}</b>.
        </p>
        <Link to={`/account/invoices/${st.id}`}>
          <Button>View invoice</Button>
        </Link>
      </div>
    );
  if (st.status === "paid" && order)
    return (
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-8">
        <div>
          <h1 className="text-2xl font-bold">Payment confirmed 🎉</h1>
          <p className="mt-1 text-sm text-mute">
            We emailed a confirmation to <b>{st.email}</b>.
          </p>
          <div className="mt-4">
            <SpamFolderNotice />
          </div>
        </div>
        <OrderSummary order={order} />
        <OrderItems order={order} />
        {!user && (
          <Alert kind="info">
            We created an account for <b>{st.email}</b>. Open the "set a
            password" email we just sent to access all your purchases any time.
            Bookmark this page or use{" "}
            <Link className="font-semibold underline" to="/find-request">
              Find my development request
            </Link>{" "}
            to get a new link.
          </Alert>
        )}
        {order.items.some((i: any) => i.services.length) && (
          <Alert kind="info">
            Setup and hosting requests are tracked in your account under "My
            services".
          </Alert>
        )}
      </div>
    );
  if (
    st.payment?.status === "confirmed" &&
    st.totalPaid > 0 &&
    st.balanceDue > 0
  )
    return (
      <Wrap>
        <h1 className="text-xl font-bold">Initial payment confirmed</h1>
        <p className="mt-2 text-sm text-mute">
          We received {money(st.totalPaid, st.currency)} for request{" "}
          {st.orderNumber}. Your website work can now begin; the remaining{" "}
          {money(st.balanceDue, st.currency)} is due after completion.
        </p>
        <div className="mt-5">
          <Link to={user ? "/account" : "/find-request"}>
            <Button>{user ? "View my requests" : "Get my request link"}</Button>
          </Link>
        </div>
      </Wrap>
    );
  if (
    st.status === "failed" ||
    st.status === "expired" ||
    st.status === "cancelled"
  )
    return (
      <Wrap>
        <h1 className="text-xl font-bold">Payment {st.status}</h1>
        <p className="mt-2 text-sm text-mute">
          We couldn't confirm payment for order {st.orderNumber}, so nothing was
          released and you were not charged for it. You can try again.
        </p>
        <div className="mt-5">
          <Link to="/cart">
            <Button>Back to my cart</Button>
          </Link>
        </div>
      </Wrap>
    );
  return (
    <Wrap>
      {crypto ? (
        <CryptoDetails
          invoice={invoice}
          st={st}
          token={token}
          stage={stage}
          onSubmitted={() => {
            cart.clear();
            setCryptoSubmitted(true);
          }}
          onStarted={async () => {
            const latest = await api(
              "/development-requests/status?token=" + encodeURIComponent(token),
            );
            setSt(latest);
          }}
        />
      ) : (
        <>
          <h1 className="text-xl font-bold">Confirming your payment…</h1>
          <p className="mt-2 text-sm text-mute" aria-live="polite">
            We're checking with the payment provider. This usually takes a few
            seconds. Please keep this page open.
          </p>
          <div className="mt-4 h-1.5 overflow-hidden rounded bg-line">
            <div className="h-full w-1/3 animate-pulse bg-brand" />
          </div>
          {tries >= 20 && (
            <Alert kind="info">
              Still waiting. If you paid, we'll email your order confirmation as
              soon as the payment is confirmed.
            </Alert>
          )}
        </>
      )}
    </Wrap>
  );
}

function CryptoDetails({
  invoice = false,
  st,
  token,
  stage,
  onSubmitted,
  onStarted,
}: {
  invoice?: boolean;
  st: any;
  token: string;
  stage: string;
  onSubmitted: () => void;
  onStarted: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const [copied, setCopied] = useState("");
  const [wallets, setWallets] = useState<
    { currency: string; network: string; icon?: string; isDefault?: boolean }[]
  >([]);
  const [selected, setSelected] = useState("");
  const [walletsLoading, setWalletsLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [confirmPaymentOpen, setConfirmPaymentOpen] = useState(false);
  const [submittedAt, setSubmittedAt] = useState(
    st.payment?.retryRequestedAt ? "" : (st.payment?.submittedAt ?? ""),
  );
  const attemptedWallet = useRef("");
  const p = st?.payment ?? null;
  const paymentWallet =
    p?.payCurrency && p?.network != null ? `${p.payCurrency}:${p.network}` : "";
  const hasPaymentAddress = !!p?.payAddress && paymentWallet === selected;
  const navHome = () => navigate("/", { replace: true });

  useEffect(() => {
    let active = true;
    api<{
      wallets: {
        currency: string;
        network: string;
        icon?: string;
        isDefault?: boolean;
      }[];
    }>("/checkout/options")
      .then((result) => {
        if (active) setWallets(result.wallets ?? []);
      })
      .catch((cause: any) => {
        if (active)
          setStartError(cause.message ?? "Could not load payment options.");
      })
      .finally(() => {
        if (active) setWalletsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (p?.payCurrency && p?.network != null) {
      setSelected(`${p.payCurrency}:${p.network}`);
      return;
    }
    if (!selected && wallets.length) {
      const wallet = wallets.find((item) => item.isDefault) ?? wallets[0];
      setSelected(`${wallet.currency}:${wallet.network}`);
    }
  }, [wallets, p?.payCurrency, p?.network]);

  const selectedWallet = wallets.find(
    (wallet) => `${wallet.currency}:${wallet.network}` === selected,
  );

  const copy = async (key: string, value: string) => {
    await navigator.clipboard?.writeText(value);
    setCopied(key);
    window.setTimeout(() => setCopied(""), 1500);
  };
  const currency = String(
    selectedWallet?.currency ?? p?.payCurrency ?? "",
  ).toUpperCase();
  const coin = {
    BTC: { mark: "₿", name: "Bitcoin", color: "bg-[#F7931A] text-white" },
    ETH: { mark: "◆", name: "Ethereum", color: "bg-[#627EEA] text-white" },
    USDT: { mark: "₮", name: "Tether", color: "bg-[#26A17B] text-white" },
    USDC: { mark: "$", name: "USD Coin", color: "bg-[#2775CA] text-white" },
    LTC: { mark: "Ł", name: "Litecoin", color: "bg-[#345D9D] text-white" },
    SOL: { mark: "S", name: "Solana", color: "bg-[#111827] text-white" },
  }[currency] ?? {
    mark: currency.slice(0, 1) || "C",
    name: currency || "Crypto",
    color: "bg-brand text-white",
  };

  async function startPayment() {
    if (invoice) return;
    if (!selectedWallet || starting || submittedAt) return;
    const walletKey = `${selectedWallet.currency}:${selectedWallet.network}`;
    if (attemptedWallet.current === walletKey) return;
    attemptedWallet.current = walletKey;
    setStarting(true);
    setStartError("");
    try {
      const result = await api<{ alreadyApproved?: boolean }>(
        "/development-requests/crypto-start",
        {
          method: "POST",
          body: {
            token,
            stage: stage || undefined,
            payCurrency: selectedWallet.currency.toLowerCase(),
            payNetwork: selectedWallet.network,
          },
        },
      );
      if (result.alreadyApproved) {
        setSubmittedAt("already-approved");
        return;
      }
      await onStarted();
    } catch (cause: any) {
      attemptedWallet.current = "";
      setStartError(cause.message ?? "Could not prepare this payment.");
    } finally {
      setStarting(false);
    }
  }

  useEffect(() => {
    if (invoice) return;
    if (!selectedWallet || walletsLoading || submittedAt || hasPaymentAddress)
      return;
    void startPayment();
  }, [
    selected,
    walletsLoading,
    p?.payCurrency,
    p?.network,
    p?.payAddress,
    submittedAt,
  ]);

  async function reportPayment() {
    setSubmitting(true);
    setSubmitError("");
    try {
      const result = await api<{
        submittedAt?: string;
        alreadyApproved?: boolean;
      }>(
        invoice
          ? "/invoices/crypto-submitted"
          : "/development-requests/crypto-submitted",
        {
          method: "POST",
          body: { token },
        },
      );
      setSubmittedAt(
        result.alreadyApproved
          ? "already-approved"
          : (result.submittedAt ?? "submitted"),
      );
      onSubmitted();
    } catch (error: any) {
      setSubmitError(error.message ?? "Could not submit your payment.");
    } finally {
      setSubmitting(false);
    }
  }

  if (submittedAt)
    return (
      <Modal title="Payment submitted" onClose={() => navHome()}>
        <div className="space-y-5">
          <div>
            <p className="text-sm text-mute">
              {invoice
                ? `Invoice ${st.invoiceNumber}`
                : `Request ${st.orderNumber}`}
            </p>
            <h2 className="mt-1 text-lg font-bold">Thank you</h2>
            <p className="mt-2 text-sm text-mute">
              We’ll contact you at <b className="text-ink">{st.email}</b> with
              an update about your {invoice ? "invoice" : "request"}.
            </p>
          </div>
          <Button className="w-full" onClick={() => navHome()}>
            Go back home
          </Button>
        </div>
      </Modal>
    );

  return (
    <div className="w-full max-w-4xl space-y-5">
      <div className="flex items-center gap-3">
        {selectedWallet?.icon ? (
          <img
            src={selectedWallet.icon}
            alt=""
            className="h-10 w-10 shrink-0 rounded-full border border-line bg-white object-contain p-1"
          />
        ) : (
          <span
            className={`flex h-10 w-10 items-center justify-center rounded-full text-lg font-bold ${coin.color} shrink-0`}
          >
            {coin.mark}
          </span>
        )}
        <div>
          <p className="text-xs font-semibold uppercase text-mute">
            Cryptocurrency payment
          </p>
          <h1 className="text-lg font-bold">
            {hasPaymentAddress
              ? `Pay with ${coin.name}`
              : "Choose a cryptocurrency"}
          </h1>
          {(p?.network ?? selectedWallet?.network) && (
            <p className="mt-1 text-sm font-medium text-mute">
              Network: {selectedWallet?.network ?? p?.network}
            </p>
          )}
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-[240px_1fr]">
        <div className="space-y-3 rounded-lg border-2 border-brand/40 bg-brand-soft/50 p-4 shadow-sm">
          <label className="block text-sm font-bold" htmlFor="crypto-wallet">
            Choose payment wallet
          </label>
          <select
            id="crypto-wallet"
            value={selected}
            disabled={!!submittedAt || walletsLoading || starting}
            onChange={(event) => {
              setSelected(event.target.value);
              setStartError("");
            }}
            className="min-h-12 w-full rounded-lg border-2 border-brand/40 bg-surface px-3 text-base font-semibold shadow-sm disabled:opacity-70"
          >
            {walletsLoading && <option value="">Loading wallets…</option>}
            {!walletsLoading && !wallets.length && (
              <option value="">No wallets available</option>
            )}
            {wallets.map((wallet) => {
              const key = `${wallet.currency}:${wallet.network}`;
              return (
                <option key={key} value={key}>
                  {wallet.currency}
                  {wallet.network ? ` · ${wallet.network}` : " · No network"}
                  {wallet.isDefault ? " · Default" : ""}
                </option>
              );
            })}
          </select>
          <div className="grid min-h-[188px] place-items-center rounded-lg bg-surface p-3">
            {hasPaymentAddress ? (
              <QRCodeSVG
                value={p?.payAddress ?? ""}
                size={172}
                level="M"
                marginSize={1}
              />
            ) : (
              <p className="text-center text-sm text-mute">
                {starting
                  ? "Loading details for this wallet…"
                  : "Choose a wallet to load payment details."}
              </p>
            )}
          </div>
          <p className="text-center text-xs text-mute">
            {hasPaymentAddress
              ? "Scan to pay from your wallet"
              : starting
                ? "Preparing payment details…"
                : "Payment details appear here."}
          </p>
          {startError && <Alert>{startError}</Alert>}
        </div>
        <div className="min-w-0 space-y-4">
          {hasPaymentAddress ? (
            <>
              <div className="rounded-lg border border-line bg-paper p-4">
                <p className="text-xs font-medium text-mute">Amount</p>
                <div className="mt-1 flex items-end justify-between gap-3">
                  <strong className="break-all text-lg font-bold">
                    {p?.payAmount ?? "—"}{" "}
                    <span className="text-sm font-medium text-mute">
                      {currency}
                    </span>
                  </strong>
                  <Button
                    variant="secondary"
                    type="button"
                    onClick={() => copy("amount", `${p?.payAmount ?? ""}`)}
                  >
                    {copied === "amount" ? "Copied" : "Copy"}
                  </Button>
                </div>
                <p className="mt-2 text-xs text-mute">
                  Amount:{" "}
                  {money(p?.amount ?? st?.total ?? 0, st?.currency ?? "USD")}
                </p>
              </div>
              <div>
                <p className="text-xs font-medium text-mute">
                  {coin.name} payment address
                </p>
                <div className="mt-1 flex items-center gap-2 rounded-lg border border-line bg-surface p-3">
                  <code className="min-w-0 flex-1 break-all text-xs sm:text-sm">
                    {p?.payAddress ?? ""}
                  </code>
                  <Button
                    variant="secondary"
                    type="button"
                    className="shrink-0"
                    onClick={() => copy("address", p?.payAddress ?? "")}
                  >
                    {copied === "address" ? "Copied" : "Copy"}
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="rounded-lg border border-line bg-paper p-4">
              <p className="text-xs font-medium text-mute">Amount</p>
              <p className="mt-1 text-lg font-bold">
                {money(p?.amount ?? st?.total ?? 0, st?.currency ?? "USD")}
              </p>
              <p className="mt-2 text-xs text-mute">
                Choose a wallet to see the amount and address.
              </p>
            </div>
          )}
        </div>
      </div>
      {hasPaymentAddress && (
        <Alert kind="info">
          {p?.network
            ? `Send only ${currency} over the ${p.network} network. `
            : `Send only ${currency} to this address. `}
          Use the exact amount shown; transfers on a different network may be
          lost.
        </Alert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-xs text-mute">
        <span>
          {invoice
            ? `Invoice ${st.invoiceNumber}`
            : `Request ${st.orderNumber}`}
        </span>
        {p?.expiresAt && (
          <span>Payment window ends {fmtDateTime(p?.expiresAt)}</span>
        )}
      </div>
      {submittedAt && hasPaymentAddress ? (
        <Alert kind="success">
          {submittedAt === "already-approved"
            ? `Payment confirmed. Your ${invoice ? "invoice" : "request"} is fully paid.`
            : "Payment submitted. We’ll email you with an update shortly."}
        </Alert>
      ) : hasPaymentAddress ? (
        <div className="space-y-3">
          <Button
            type="button"
            className="w-full"
            onClick={() => {
              setSubmitError("");
              setConfirmPaymentOpen(true);
            }}
          >
            I have made this payment
          </Button>
          <ConfirmModal
            open={confirmPaymentOpen}
            title="Confirm payment"
            message={
              <div className="space-y-2">
                <p>
                  Confirm that you sent{" "}
                  {p?.payAmount ?? "the selected crypto amount"} {currency} to
                  the displayed wallet for{" "}
                  {invoice
                    ? `invoice ${st.invoiceNumber}`
                    : `request ${st.orderNumber}`}
                  .
                </p>
                {submitError && <p className="text-red-700">{submitError}</p>}
              </div>
            }
            confirmLabel="Confirm payment"
            loading={submitting}
            onCancel={() => setConfirmPaymentOpen(false)}
            onConfirm={reportPayment}
          />
        </div>
      ) : null}
    </div>
  );
}

const Wrap = ({ children }: { children: React.ReactNode }) => (
  <div className="mx-auto max-w-5xl px-4 py-12">
    <Card>{children}</Card>
  </div>
);
