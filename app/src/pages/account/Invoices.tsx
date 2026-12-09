import { Link } from "react-router-dom";
import * as I from "../../components/icons";
import { Badge, EmptyState, PageTitle, Skeleton } from "../../components/ui";
import { useFetch } from "../../hooks/useFetch";
import { fmtDate, label, money } from "../../lib/format";

export default function Invoices() {
  const { data, loading, error } = useFetch<{ invoices: any[] }>(
    "/account/invoices",
  );
  const invoices = data?.invoices ?? [];

  return (
    <div className="space-y-4">
      <PageTitle
        icon={<I.IconReceipt size={22} />}
        sub="Invoices issued to your account."
      >
        Invoices
      </PageTitle>
      {loading && !data ? (
        <Skeleton className="h-40" />
      ) : error ? (
        <EmptyState title="Couldn't load your invoices" body={error.message} />
      ) : invoices.length === 0 ? (
        <EmptyState
          title="No invoices yet"
          body="Invoices issued to your account will appear here."
        />
      ) : (
        <div className="space-y-3">
          {invoices.map((invoice) => (
            <Link
              key={invoice.id}
              to={`/account/invoices/${invoice.id}`}
              className="group flex flex-col gap-4 rounded-xl border border-line/70 bg-surface px-4 py-4 shadow-card transition hover:border-brand/30 hover:bg-paper/60 sm:flex-row sm:items-center sm:justify-between sm:px-5"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand transition group-hover:bg-brand group-hover:text-white">
                  <I.IconReceipt size={20} />
                </span>
                <div className="min-w-0">
                  <span className="block truncate font-semibold text-brand">
                    {invoice.description || "Payment invoice"}
                  </span>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-mute">
                    <span className="font-medium">{invoice.reference}</span>
                    <span>· {fmtDate(invoice.created_at)}</span>
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between gap-4 sm:justify-end">
                <span className="whitespace-nowrap font-display text-lg font-bold">
                  {money(invoice.amount, invoice.currency)}
                </span>
                <Badge
                  tone={
                    invoice.status === "paid"
                      ? "green"
                      : ["failed", "expired", "cancelled"].includes(
                            invoice.status,
                          )
                        ? "red"
                        : "amber"
                  }
                >
                  {label(invoice.status)}
                </Badge>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
