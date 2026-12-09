import { useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Check,
  ConfirmModal,
  Input,
  Modal,
  Textarea,
} from "./ui";
import { api, ApiError } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { fmtDateTime, money } from "../lib/format";

type Refund = {
  id: number;
  amount: number;
  currency: string;
  reason: string;
  keep_access?: number;
  actor_name?: string | null;
  created_at: string;
  reversed_at: string | null;
  can_reverse: boolean;
};
type Summary = { paid: number; refunded: number; refundable: number };

/** "12.5" -> 1250. Whole minor units only; returns null for anything that is not a plain positive amount. */
function toMinor(text: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const minor = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return minor > 0 && Number.isSafeInteger(minor) ? minor : null;
}
const toMajorText = (minor: number) => (minor / 100).toFixed(2);

/**
 * Refund records for ONE purchased item (a website request or an invoice). Bookkeeping only: recording a
 * refund here documents money that was already paid back to the customer by other means; nothing is sent to
 * a payment provider. Everyone on staff can see the records; staff and admins can record them; only admins can reverse them.
 */
export function RefundsPanel({
  kind,
  itemId,
  currency,
  refunds,
  summary,
  onChanged,
}: {
  kind: "request" | "invoice";
  itemId: number | string;
  currency: string;
  refunds?: Refund[];
  summary?: Summary;
  onChanged: () => void;
}) {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === "admin";
  const list = refunds ?? [];
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [keepAccess, setKeepAccess] = useState(true);
  const [notifyCustomer, setNotifyCustomer] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<Refund | null>(null);

  // Nothing was paid for this item and nothing was ever refunded: there is nothing to show.
  if (!summary || (summary.paid === 0 && list.length === 0)) return null;

  const base =
    kind === "request"
      ? `/admin/development-requests/${itemId}/refunds`
      : `/admin/invoices/${itemId}/refunds`;

  const reset = () => {
    setAmount("");
    setReason("");
    setKeepAccess(true);
    setNotifyCustomer(false);
    setErrors({});
    setFormError("");
  };

  async function submit() {
    const minor = toMinor(amount);
    const next: Record<string, string> = {};
    if (minor === null) next.amount = "Enter an amount such as 25.00.";
    else if (minor > summary!.refundable)
      next.amount = `At most ${money(summary!.refundable, currency)}.`;
    if (!reason.trim()) next.reason = "A reason is required.";
    setErrors(next);
    setFormError("");
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await api(base, {
        method: "POST",
        body: {
          amount: minor,
          reason: reason.trim(),
          ...(kind === "request" ? { keepAccess, notifyCustomer } : {}),
        },
      });
      toast("success", "Refund recorded");
      setOpen(false);
      reset();
      onChanged();
    } catch (cause) {
      const error = cause as ApiError;
      setErrors(error.fields ?? {});
      setFormError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function reverse() {
    if (!reverseTarget) return;
    setBusy(true);
    try {
      await api(`${base}/${reverseTarget.id}/reverse`, { method: "POST" });
      toast("success", "Refund reversed");
      onChanged();
    } catch (cause) {
      toast("error", (cause as ApiError).message);
    } finally {
      setBusy(false);
      setReverseTarget(null);
    }
  }

  // Same card look as the neighbouring sections on each page (request page vs invoice page).
  const wrapper =
    kind === "request"
      ? "rounded-2xl border border-line/70 bg-surface p-4 shadow-sm sm:p-5"
      : "rounded-xl border border-line/60 bg-surface p-4 sm:p-5";
  return (
    <section className={wrapper}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            className={
              kind === "request"
                ? "font-display text-lg font-bold"
                : "font-semibold"
            }
          >
            Refunds
          </h2>
          <p className="mt-0.5 text-sm text-mute">
            Records of money already paid back to the customer. Nothing is sent
            to a payment provider.
          </p>
        </div>
        {summary.refundable > 0 && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              reset();
              setOpen(true);
            }}
          >
            Record refund
          </Button>
        )}
      </div>

      <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-mute">Paid</dt>
          <dd className="font-medium">{money(summary.paid, currency)}</dd>
        </div>
        <div>
          <dt className="text-mute">Refunded</dt>
          <dd className="font-medium">{money(summary.refunded, currency)}</dd>
        </div>
        <div>
          <dt className="text-mute">Still refundable</dt>
          <dd className="font-medium">{money(summary.refundable, currency)}</dd>
        </div>
      </dl>

      {list.length > 0 ? (
        <div className="mt-4 space-y-3">
          {list.map((refund) => {
            const reversed = !!refund.reversed_at;
            return (
              <div
                key={refund.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line/70 bg-paper/60 p-3 sm:p-4"
              >
                <div className="min-w-0 text-sm">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p
                      className={`font-bold ${reversed ? "text-mute line-through" : ""}`}
                    >
                      {money(refund.amount, refund.currency)}
                    </p>
                    {reversed && <Badge tone="gray">Reversed</Badge>}
                    {kind === "request" && !reversed && (
                      <span className="text-xs font-medium text-mute">
                        {refund.keep_access
                          ? "Customer kept access"
                          : "Access removed"}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs font-medium text-mute">
                    {fmtDateTime(refund.created_at)}
                    {refund.actor_name ? ` · ${refund.actor_name}` : ""}
                    {reversed
                      ? ` · reversed ${fmtDateTime(refund.reversed_at)}`
                      : ""}
                  </p>
                  {refund.reason && (
                    <p className="mt-1 break-words text-sm">{refund.reason}</p>
                  )}
                </div>
                {isAdmin && refund.can_reverse && !reversed && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setReverseTarget(refund)}
                  >
                    Reverse
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-4 text-sm text-mute">No refunds recorded.</p>
      )}

      {open && (
        <Modal
          title="Record refund"
          onClose={() => {
            if (!busy) setOpen(false);
          }}
        >
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            {formError && <Alert>{formError}</Alert>}
            <p className="text-sm text-mute">
              Record a refund you have already paid out. Still refundable:{" "}
              <b className="text-ink">{money(summary.refundable, currency)}</b>.
            </p>
            <div className="flex items-end gap-2">
              <Input
                label={`Amount (${currency})`}
                className="min-w-0 flex-1"
                inputMode="decimal"
                value={amount}
                error={errors.amount}
                placeholder="0.00"
                onChange={(event) => {
                  setAmount(event.target.value);
                  setErrors(({ amount: _, ...rest }) => rest);
                }}
              />
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setAmount(toMajorText(summary.refundable));
                  setErrors(({ amount: _, ...rest }) => rest);
                }}
              >
                Full amount
              </Button>
            </div>
            <Textarea
              label="Reason"
              rows={3}
              maxLength={500}
              value={reason}
              error={errors.reason}
              hint="Kept in the audit log. Customers do not see it."
              onChange={(event) => {
                setReason(event.target.value);
                setErrors(({ reason: _, ...rest }) => rest);
              }}
            />
            {kind === "request" && (
              <div>
                <Check
                  label="Customer keeps access to project updates"
                  hint="Untick to disable project updates for this request."
                  checked={keepAccess}
                  onChange={setKeepAccess}
                />
                <Check
                  label="Email the customer about this refund"
                  checked={notifyCustomer}
                  onChange={setNotifyCustomer}
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                Record refund
              </Button>
            </div>
          </form>
        </Modal>
      )}

      <ConfirmModal
        open={!!reverseTarget}
        title="Reverse this refund?"
        message={
          reverseTarget
            ? `Mark the ${money(reverseTarget.amount, reverseTarget.currency)} refund as recorded by mistake. ${
                kind === "request"
                  ? "Any status or access change it made is restored."
                  : ""
              }`
            : ""
        }
        confirmLabel="Reverse refund"
        loading={busy}
        onCancel={() => setReverseTarget(null)}
        onConfirm={reverse}
      />
    </section>
  );
}
