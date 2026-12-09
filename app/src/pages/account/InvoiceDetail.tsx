import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  Skeleton,
} from "../../components/ui";
import { CopyReference } from "../../components/CopyReference";
import { RefundsPanel } from "../../components/RefundsPanel";
import { api, ApiError } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { useToast } from "../../context/ToastContext";
import { fmtDateTime, label, money, paymentStatusTone } from "../../lib/format";
import {
  downloadElementAsPdf,
  downloadElementAsPng,
} from "../../lib/screenshot";

export default function InvoiceDetail({ admin = false }: { admin?: boolean }) {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const basePath = admin ? "/admin/invoices" : "/account/invoices";
  const { data, loading, error, reload } = useFetch<any>(
    id ? `${basePath}/${encodeURIComponent(id)}` : null,
  );
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [review, setReview] = useState<any>(null);
  const [reverseReview, setReverseReview] = useState<any>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [paymentBusy, setPaymentBusy] = useState<number | null>(null);
  const [documentBusy, setDocumentBusy] = useState(false);
  const invoiceDocumentRef = useRef<HTMLDivElement>(null);
  const invoice = data?.invoice;
  const payments = invoice?.payments ?? [];

  async function deleteInvoice() {
    setDeleteBusy(true);
    try {
      await api(`${basePath}/${id}`, { method: "DELETE" });
      toast("success", "Invoice deleted");
      navigate(basePath, { replace: true });
    } catch (cause) {
      toast("error", (cause as Error).message);
    } finally {
      setDeleteBusy(false);
      setDeleteOpen(false);
    }
  }

  async function copyPaymentLink() {
    if (!data?.paymentUrl) return;
    try {
      await navigator.clipboard.writeText(data.paymentUrl);
      toast("success", "Payment link copied");
    } catch {
      toast("error", "Could not copy the payment link");
    }
  }

  async function downloadDocument(format: "pdf" | "png") {
    if (!invoiceDocumentRef.current) return;
    setDocumentBusy(true);
    try {
      const base = `invoice-${invoice.reference.toLowerCase()}`;
      if (format === "pdf")
        await downloadElementAsPdf(invoiceDocumentRef.current, `${base}.pdf`);
      else
        await downloadElementAsPng(invoiceDocumentRef.current, `${base}.png`);
      toast(
        "success",
        `Invoice ${format === "png" ? "image" : "PDF"} downloaded`,
      );
    } catch (cause) {
      toast("error", (cause as Error).message);
    } finally {
      setDocumentBusy(false);
    }
  }

  async function decidePayment() {
    if (!review) return;
    setReviewBusy(true);
    setPaymentBusy(review.payment.id);
    try {
      await api(
        `/admin/invoices/${id}/payments/${review.payment.id}/decision`,
        {
          method: "POST",
          body: {
            status: review.status,
            reason: review.reason,
          },
        },
      );
      toast("success", "Invoice payment updated");
      setReview(null);
      setReverseReview(null);
      reload();
    } catch (cause) {
      toast("error", (cause as ApiError).message);
    } finally {
      setReviewBusy(false);
      setPaymentBusy(null);
    }
  }

  if (loading && !data) return <Skeleton className="h-64" />;
  if (error || !invoice)
    return (
      <EmptyState
        title="Invoice not found"
        body={error?.message ?? "This invoice is unavailable."}
      />
    );

  const statusTone =
    invoice.status === "paid"
      ? "green"
      : ["failed", "expired", "cancelled"].includes(invoice.status)
        ? "red"
        : "amber";

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link to={basePath} className="text-sm font-semibold text-brand">
        ← {admin ? "Invoices" : "My invoices"}
      </Link>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <CopyReference reference={invoice.reference} />
              <span className="text-xs text-mute">
                Issued {fmtDateTime(invoice.created_at)}
              </span>
            </div>
            <h1 className="break-words font-display text-2xl font-bold">
              {invoice.description || "Payment invoice"}
            </h1>
            <p className="mt-1 text-sm text-mute">
              Billed to {invoice.name} · {invoice.email}
            </p>
          </div>
          <Badge tone={statusTone}>{label(invoice.status)}</Badge>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          {!admin &&
            !["paid", "confirm_payment", "cancelled"].includes(
              invoice.status,
            ) &&
            data.paymentUrl && (
              <a
                href={data.paymentUrl}
                className="inline-flex min-h-10 items-center rounded-md bg-signal px-4 text-sm font-semibold text-[#12201F]"
              >
                Pay invoice · {money(invoice.amount, invoice.currency)}
              </a>
            )}
          {admin && data.paymentUrl && (
            <>
              <Button
                type="button"
                variant="secondary"
                onClick={copyPaymentLink}
              >
                Copy payment link
              </Button>
              <Button
                type="button"
                variant="secondary"
                loading={documentBusy}
                onClick={() => downloadDocument("pdf")}
              >
                Download PDF
              </Button>
              <Button
                type="button"
                variant="ghost"
                loading={documentBusy}
                onClick={() => downloadDocument("png")}
              >
                Download image
              </Button>
            </>
          )}
          {invoice.canDelete && (
            <Button
              variant="dangerSoft"
              type="button"
              onClick={() => setDeleteOpen(true)}
            >
              Delete invoice
            </Button>
          )}
        </div>
      </Card>

      <Card>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-semibold">Invoice breakdown</h2>
          <span className="text-sm text-mute">{invoice.reference}</span>
        </div>
        <div className="mt-3 divide-y divide-line">
          {(invoice.lines ?? []).map((line: any, index: number) => (
            <div
              key={`${line.description}-${index}`}
              className="flex justify-between gap-4 py-3 text-sm"
            >
              <span>{line.description}</span>
              <span className="whitespace-nowrap font-medium">
                {money(line.amount, invoice.currency)}
              </span>
            </div>
          ))}
        </div>
        {invoice.attachments?.length > 0 && (
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            {invoice.attachments.map((item: any) => (
              <div key={`${item.type}-${item.name}`}>
                <dt className="text-mute">{label(item.type)}</dt>
                <dd className="font-medium">{item.name}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="mt-4 flex justify-between gap-3 border-t border-line pt-3 font-semibold">
          <span>Total</span>
          <span>{money(invoice.amount, invoice.currency)}</span>
        </div>
        {!admin && invoice.refunded_total > 0 && (
          <div className="mt-2 flex justify-between gap-3 text-sm">
            <span className="text-mute">Refunded</span>
            <span>{money(invoice.refunded_total, invoice.currency)}</span>
          </div>
        )}
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">Payment history</h2>
          <span className="text-sm text-mute">
            {payments.length} attempt{payments.length === 1 ? "" : "s"}
          </span>
        </div>
        {payments.length ? (
          <div className="mt-4 space-y-3">
            {payments.map((payment: any) => {
              const reviewable =
                admin &&
                payment.provider === "manual_crypto" &&
                payment.status === "pending" &&
                payment.submitted_at;
              const reversible =
                admin &&
                payment.provider === "manual_crypto" &&
                ["confirmed", "failed"].includes(payment.status) &&
                ["manual_override", "manual_rejected"].includes(payment.flag);
              return (
                <div
                  key={payment.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line/70 bg-paper/60 p-3 sm:p-4"
                >
                  <div className="min-w-0 text-sm">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="font-bold">
                        {payment.provider === "manual_crypto"
                          ? "Cryptocurrency"
                          : "Card / bank transfer"}
                      </p>
                      <span className="font-semibold text-brand-dark">
                        {money(payment.amount_expected, payment.currency)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-medium text-mute">
                      Attempt #{payment.id} · {fmtDateTime(payment.created_at)}
                      {payment.submitted_at ? " · Submitted for review" : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={paymentStatusTone(payment.status)}>
                      {label(payment.status)}
                    </Badge>
                    {reviewable && (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          loading={paymentBusy === payment.id}
                          disabled={paymentBusy !== null}
                          onClick={() =>
                            setReview({
                              payment,
                              status: "failed",
                              reason: "Rejected by admin",
                            })
                          }
                        >
                          Reject
                        </Button>
                        <Button
                          type="button"
                          loading={paymentBusy === payment.id}
                          disabled={paymentBusy !== null}
                          onClick={() =>
                            setReview({
                              payment,
                              status: "confirmed",
                              reason: "Approved by admin",
                            })
                          }
                        >
                          Approve
                        </Button>
                      </>
                    )}
                    {reversible && (
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={paymentBusy !== null}
                        onClick={() =>
                          setReverseReview({
                            payment,
                            status:
                              payment.status === "confirmed"
                                ? "failed"
                                : "confirmed",
                          })
                        }
                      >
                        Reverse decision
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="mt-3 text-sm text-mute">No payment attempts yet.</p>
        )}
        {invoice.status === "paid" && (
          <div className="mt-4">
            <Alert kind="success">
              Paid{" "}
              {invoice.paid_at
                ? `on ${fmtDateTime(invoice.paid_at)}`
                : "in full"}
              .
            </Alert>
          </div>
        )}
      </Card>

      {admin && (
        <RefundsPanel
          kind="invoice"
          itemId={invoice.id}
          currency={invoice.currency}
          refunds={data.refunds}
          summary={data.refundSummary}
          onChanged={reload}
        />
      )}

      <ConfirmModal
        open={deleteOpen}
        title="Delete this invoice?"
        message="This permanently deletes the unpaid invoice and its payment attempts. Invoices with confirmed payments cannot be deleted."
        confirmLabel="Delete invoice"
        variant="dangerSoft"
        loading={deleteBusy}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={deleteInvoice}
      />
      <ConfirmModal
        open={!!review}
        title={
          review?.status === "confirmed"
            ? "Approve invoice payment?"
            : "Reject invoice payment?"
        }
        message={
          review?.status === "confirmed"
            ? `Confirm payment attempt #${review?.payment.id} and mark the invoice paid.`
            : `Reject payment attempt #${review?.payment.id}. The invoice will remain payable.`
        }
        confirmLabel={
          review?.status === "confirmed" ? "Approve payment" : "Reject payment"
        }
        loading={reviewBusy}
        onCancel={() => setReview(null)}
        onConfirm={decidePayment}
      />
      <ConfirmModal
        open={!!reverseReview}
        title="Reverse payment decision?"
        message="This reverses the manually reviewed payment attempt to its opposite state."
        confirmLabel="Reverse decision"
        loading={reviewBusy}
        onCancel={() => setReverseReview(null)}
        onConfirm={() => {
          if (!reverseReview) return;
          setReview({
            payment: reverseReview.payment,
            status: reverseReview.status,
            reason:
              reverseReview.status === "failed"
                ? "Approval reversed by admin"
                : "Rejection restored by admin",
          });
          setReverseReview(null);
        }}
      />
    </div>
  );
}
