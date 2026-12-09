import { useState } from "react";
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
import { SourceBadge } from "../../components/OrderChips";
import { CopyReference } from "../../components/CopyReference";
import { Thumb } from "../../components/WebsiteCard";
import { useToast } from "../../context/ToastContext";
import { useFetch } from "../../hooks/useFetch";
import { api } from "../../api/client";
import { fmtDateTime, label, money, paymentStatusTone } from "../../lib/format";

const statusName: Record<string, string> = {
  submitted: "Received",
  reviewing: "Under review",
  quoted: "Quote ready",
  awaiting_payment: "Awaiting payment",
  confirm_payment: "Payment review",
  in_progress: "Building",
  completed: "Completed",
  cancelled: "Cancelled",
};

export function DevelopmentRequestDetail() {
  const { reference = "" } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { data, loading, error } = useFetch<any>(
    reference
      ? `/account/development-requests/${encodeURIComponent(reference)}`
      : null,
  );
  if (loading && !data) return <Skeleton className="h-64" />;
  if (error || !data?.request)
    return (
      <EmptyState
        title="Request not found"
        body={error?.message ?? "This request is unavailable."}
      />
    );

  const request = data.request;
  const record = request.request;
  const description =
    request.source === "website"
      ? String(request.description ?? "")
          .replace(
            /^## Project brief\s*\r?\nMixed cart: \d+ website request\(s\), \d+ service invoice\(s\)\s*(?:\r?\n|$)/i,
            "",
          )
          .trim()
      : request.description;
  const quote = request.custom_order;
  const payments = data.payments ?? [];
  const items = request.items ?? [];
  const depositUrl =
    record.deposit_url || quote?.deposit_url || data.paymentLinks?.depositUrl;
  const finalUrl =
    record.final_url || quote?.final_url || data.paymentLinks?.finalUrl;
  const fullUrl = data.paymentLinks?.fullUrl || finalUrl || depositUrl;
  const isPayable = [
    "awaiting_payment",
    "confirm_payment",
    "in_progress",
  ].includes(request.status);

  async function deleteRequest() {
    setDeleting(true);
    try {
      await api(`/account/development-requests/${record.id}`, {
        method: "DELETE",
      });
      toast("success", "Request deleted");
      navigate("/account", { replace: true });
    } catch (cause) {
      toast("error", (cause as Error).message);
    } finally {
      setDeleting(false);
      setDeleteOpen(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link to="/account" className="text-sm font-semibold text-brand">
        ← Development requests
      </Link>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <SourceBadge
                source={request.source === "custom" ? "custom" : "website"}
              />
              <CopyReference
                reference={request.reference}
                className="text-xs font-semibold text-mute"
              />
            </div>
            <h1 className="break-words font-display text-2xl font-bold">
              {request.project_name}
            </h1>
            <p className="mt-1 text-sm text-mute">
              {request.project_type} · Updated {fmtDateTime(record.updated_at)}
            </p>
          </div>
          <Badge
            tone={
              request.status === "completed"
                ? "green"
                : request.status === "cancelled"
                  ? "red"
                  : "amber"
            }
          >
            {statusName[request.status] ?? label(request.status)}
          </Badge>
          {request.payment_confirmation_required && (
            <Badge tone="amber">Confirm payment</Badge>
          )}
          {request.can_delete && (
            <Button
              type="button"
              variant="dangerSoft"
              onClick={() => setDeleteOpen(true)}
            >
              Delete request
            </Button>
          )}
        </div>
      </Card>

      {record.customer_access_info && (
        <Card>
          <h2 className="font-semibold">Account access details</h2>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">
            {record.customer_access_info}
          </p>
        </Card>
      )}

      {(description ||
        request.reference_urls ||
        request.budget ||
        request.timeline) && (
        <Card>
          <h2 className="font-semibold">Project brief</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6">
            {description}
          </p>
          {request.reference_urls && (
            <p className="mt-3 break-all border-t border-line pt-3 text-sm text-mute">
              References: {request.reference_urls}
            </p>
          )}
          {(request.budget || request.timeline) && (
            <p className="mt-3 text-sm text-mute">
              {request.budget ? `Budget: ${request.budget}` : ""}
              {request.budget && request.timeline ? " · " : ""}
              {request.timeline ? `Timeline: ${request.timeline}` : ""}
            </p>
          )}
        </Card>
      )}

      {(items.length > 0 ||
        (request.source === "custom" && quote && request.total > 0)) && (
        <Card>
          <h2 className="font-semibold">Project breakdown</h2>
          <div className="mt-3 divide-y divide-line">
            {request.source === "custom" && quote && (
              <div className="space-y-2 py-3 first:pt-0">
                <div className="flex justify-between gap-3 text-sm">
                  <dt className="text-mute">Website development</dt>
                  <dd>{money(quote.development_cost, request.currency)}</dd>
                </div>
                {quote.hosting_amount > 0 && (
                  <div className="flex justify-between gap-3 text-sm">
                    <dt className="text-mute">
                      Hosting
                      {quote.hosting_name_snapshot
                        ? ` · ${quote.hosting_name_snapshot}`
                        : ""}
                    </dt>
                    <dd>{money(quote.hosting_amount, request.currency)}</dd>
                  </div>
                )}
                {quote.domain_amount > 0 && (
                  <div className="flex justify-between gap-3 text-sm">
                    <dt className="text-mute">
                      Domain
                      {quote.domain_name ? ` · ${quote.domain_name}` : ""}
                      {quote.domain_plan_name_snapshot
                        ? ` (${quote.domain_plan_name_snapshot})`
                        : ""}
                    </dt>
                    <dd>{money(quote.domain_amount, request.currency)}</dd>
                  </div>
                )}
              </div>
            )}
            {items.map((item: any) => (
              <div
                key={item.id}
                className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row"
              >
                {item.template_url ? (
                  <Link
                    to={item.template_url}
                    aria-label={`View ${item.template_name} in the store`}
                    className="h-24 w-full overflow-hidden rounded-lg bg-paper sm:w-40 sm:shrink-0"
                  >
                    <Thumb
                      src={item.thumbnail}
                      name={item.template_name ?? "Website"}
                    />
                  </Link>
                ) : (
                  <div className="h-24 w-full overflow-hidden rounded-lg bg-paper sm:w-40 sm:shrink-0">
                    <Thumb
                      src={item.thumbnail}
                      name={item.template_name ?? "Website"}
                    />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap justify-between gap-2 text-sm">
                    {item.template_url ? (
                      <Link
                        to={item.template_url}
                        className="font-semibold text-brand hover:underline"
                      >
                        {item.template_name}
                      </Link>
                    ) : (
                      <span className="font-semibold">
                        {item.template_name}
                      </span>
                    )}
                    <span className="font-semibold">
                      {money(item.line_total, request.currency)}
                    </span>
                  </div>
                  {item.instructions && (
                    <p className="mt-1 whitespace-pre-wrap text-xs text-mute">
                      {item.instructions}
                    </p>
                  )}
                  {(item.services?.length > 0 ||
                    item.hosting ||
                    item.domain) && (
                    <dl className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
                      {item.services?.map((service: any) => (
                        <div
                          key={`${item.id}-${service.type}-${service.name}`}
                          className="flex justify-between gap-3"
                        >
                          <dt className="text-mute">{service.name}</dt>
                          <dd>{money(service.price, request.currency)}</dd>
                        </div>
                      ))}
                      {item.hosting && (
                        <div className="flex justify-between gap-3">
                          <dt className="text-mute">
                            Hosting · {item.hosting.name}
                          </dt>
                          <dd>{money(item.hosting.price, request.currency)}</dd>
                        </div>
                      )}
                      {item.domain && (
                        <div className="flex justify-between gap-3">
                          <dt className="text-mute">
                            Domain · {item.domain.tld}
                          </dt>
                          <dd>{money(item.domain.price, request.currency)}</dd>
                        </div>
                      )}
                    </dl>
                  )}
                </div>
              </div>
            ))}
          </div>
          <dl className="mt-3 space-y-1 text-sm">
            {request.discount_total > 0 && (
              <div className="flex justify-between gap-3">
                <dt className="text-mute">
                  Discount
                  {request.coupon_code ? ` · ${request.coupon_code}` : ""}
                </dt>
                <dd>−{money(request.discount_total, request.currency)}</dd>
              </div>
            )}
            {request.tax_total > 0 && (
              <div className="flex justify-between gap-3">
                <dt className="text-mute">Tax</dt>
                <dd>{money(request.tax_total, request.currency)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3 border-t border-line pt-2 font-semibold">
              <dt>Total</dt>
              <dd>{money(request.total, request.currency)}</dd>
            </div>
          </dl>
        </Card>
      )}

      {request.total > 0 && (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Quote and payments</h2>
              <p className="mt-1 text-sm text-mute">
                Total {money(request.total, request.currency)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {isPayable &&
                request.payment_schedule.split &&
                depositUrl &&
                !request.initial_payment_confirmed &&
                !request.full_payment_confirmed &&
                request.payment_schedule.initial_amount > 0 && (
                  <a
                    className="inline-flex min-h-10 items-center rounded-md bg-signal px-4 text-sm font-semibold text-[#12201F]"
                    href={depositUrl}
                  >
                    Pay initial ·{" "}
                    {money(
                      request.payment_schedule.initial_amount,
                      request.currency,
                    )}
                  </a>
                )}
              {isPayable &&
                request.payment_schedule.split &&
                finalUrl &&
                !request.final_payment_confirmed &&
                !request.full_payment_confirmed &&
                request.payment_schedule.final_amount > 0 && (
                  <a
                    className="inline-flex min-h-10 items-center rounded-md bg-signal px-4 text-sm font-semibold text-[#12201F]"
                    href={finalUrl}
                  >
                    Pay final ·{" "}
                    {money(
                      request.payment_schedule.final_amount,
                      request.currency,
                    )}
                  </a>
                )}
              {isPayable &&
                !request.payment_schedule.split &&
                fullUrl &&
                !request.full_payment_confirmed && (
                  <a
                    className="inline-flex min-h-10 items-center rounded-md bg-signal px-4 text-sm font-semibold text-[#12201F]"
                    href={fullUrl}
                  >
                    Pay in full · {money(request.total, request.currency)}
                  </a>
                )}
            </div>
          </div>
          {!depositUrl &&
            !finalUrl &&
            !fullUrl &&
            request.status === "awaiting_payment" && (
              <div className="mt-3">
                <Alert kind="info">
                  Your payment instructions will be sent with the quote.
                </Alert>
              </div>
            )}
          {payments.length > 0 && (
            <div className="mt-4 divide-y divide-line border-t border-line">
              {payments.map((payment: any) => (
                <div
                  key={payment.id}
                  className="flex flex-wrap justify-between gap-2 py-3 text-sm"
                >
                  <span>
                    {label(payment.payment_stage ?? "payment")} ·{" "}
                    {payment.provider === "manual_crypto"
                      ? "Cryptocurrency"
                      : "Card / bank transfer"}
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-mute">
                    {money(payment.amount_expected, payment.currency)}
                    <Badge tone={paymentStatusTone(payment.status)}>
                      {label(payment.status)}
                    </Badge>
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
      <ConfirmModal
        open={deleteOpen}
        title="Delete this request?"
        message="This permanently deletes the request and its unpaid payment attempts. Requests with received payments cannot be deleted."
        confirmLabel="Delete request"
        variant="dangerSoft"
        loading={deleting}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={deleteRequest}
      />
    </div>
  );
}
