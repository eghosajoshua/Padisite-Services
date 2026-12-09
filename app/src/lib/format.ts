/**
 * Money, date and status-label formatting helpers. Amounts are stored in minor units (cents).
 */
const CURRENCY_SYMBOLS: Record<string, string> = {
  NGN: "₦",
  GHS: "GH₵",
  GMD: "D",
  KES: "KSh",
  LRD: "L$",
  MWK: "MK",
  RWF: "FRw",
  SLL: "Le",
  TZS: "TSh",
  UGX: "USh",
  ZMW: "ZK",
  CAD: "CA$",
};

const currencyDigits = (currency: string) => {
  try {
    return (
      new Intl.NumberFormat("en-US", {
        style: "currency",
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
};

const formatCurrencyAmount = (
  amount: number,
  currency: string,
  digits: number,
) => {
  const number = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
  const symbol = CURRENCY_SYMBOLS[currency];
  if (symbol) return `${symbol}${/^[A-Za-z]/.test(symbol) ? " " : ""}${number}`;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount);
  } catch {
    return `${number} ${currency}`;
  }
};

export const money = (minor: number | null | undefined, currency = "USD") =>
  minor == null ? "—" : formatCurrencyAmount(minor / 100, currency, 2);

export const moneyMajor = (
  amount: number | null | undefined,
  currency: string,
) =>
  amount == null
    ? "—"
    : formatCurrencyAmount(amount, currency, currencyDigits(currency));

export const moneyCurrencyMinor = (
  minor: number | null | undefined,
  currency: string,
) => {
  if (minor == null) return "—";
  const digits = currencyDigits(currency);
  return formatCurrencyAmount(minor / 10 ** digits, currency, digits);
};

export const toMinor = (v: string | number) => Math.round(Number(v) * 100);
export const fromMinor = (n: number | null | undefined) =>
  n == null ? "" : String(n / 100);
export const fmtDate = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : "—";
export const fmtDateTime = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
        hour12: true,
      })
    : "—";
export const toLocalInput = (iso?: string | null) =>
  iso
    ? new Date(
        new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000,
      )
        .toISOString()
        .slice(0, 16)
    : "";
export const label = (s?: string | null) =>
  (s ?? "unknown").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
export const paymentStatusLabel = (status?: string | null) =>
  status === "paid" || status === "confirmed"
    ? "Paid"
    : status === "refunded"
      ? "Refunded"
      : status === "partially_refunded"
        ? "Partially refunded"
        : status === "failed"
          ? "Failed"
          : status === "cancelled"
            ? "Cancelled"
            : status === "expired"
              ? "Expired"
              : "Due";
export const paymentStatusTone = (
  status?: string | null,
): "amber" | "green" | "red" =>
  status === "paid" || status === "confirmed"
    ? "green"
    : status === "refunded" ||
        status === "failed" ||
        status === "cancelled" ||
        status === "expired"
      ? "red"
      : "amber";
