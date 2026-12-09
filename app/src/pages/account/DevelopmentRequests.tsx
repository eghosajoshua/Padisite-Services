import { Link, useNavigate } from "react-router-dom";
import * as I from "../../components/icons";
import { Badge, EmptyState, PageTitle, Skeleton } from "../../components/ui";
import { SourceBadge } from "../../components/OrderChips";
import { CopyReference } from "../../components/CopyReference";
import { useAuth } from "../../context/AuthContext";
import { useFetch } from "../../hooks/useFetch";
import { fmtDate, label, money } from "../../lib/format";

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

export default function DevelopmentRequests() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data, loading, error } = useFetch<{ requests: any[] }>(
    "/account/development-requests",
  );
  const requests = data?.requests ?? [];

  return (
    <div className="space-y-4">
      <PageTitle
        icon={<I.IconPen size={22} />}
        sub="Your briefs, website selections, quotes and payments."
      >
        {`Development requests${user?.name ? ` · ${user.name.split(" ")[0]}` : ""}`}
      </PageTitle>
      {loading && !data ? (
        <Skeleton className="h-40" />
      ) : error ? (
        <EmptyState title="Couldn't load your requests" body={error.message} />
      ) : !requests.length ? (
        <EmptyState
          title="No development requests yet"
          body="Choose a website or tell us what you want built."
          action={
            <Link className="font-semibold text-brand" to="/">
              Browse websites
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {requests.map((request) => (
            <div
              key={request.id}
              onClick={() =>
                navigate(
                  `/account/requests/${encodeURIComponent(request.reference)}`,
                )
              }
              className="flex cursor-pointer flex-col gap-3 rounded-xl border border-line/70 bg-surface px-4 py-4 transition hover:border-brand/30 hover:bg-paper/60 sm:flex-row sm:items-center sm:justify-between sm:px-5"
            >
              <div className="min-w-0">
                <Link
                  to={`/account/requests/${encodeURIComponent(request.reference)}`}
                  onClick={(event) => event.stopPropagation()}
                  className="truncate font-semibold text-brand"
                >
                  {request.project_name || request.reference}
                </Link>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-mute">
                  <SourceBadge
                    source={request.source === "custom" ? "custom" : "website"}
                  />
                  <CopyReference
                    reference={request.reference}
                    className="text-xs text-mute"
                  />
                  <span>· {fmtDate(request.created_at)}</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                {request.total > 0 && (
                  <span className="font-semibold">
                    {money(request.total, request.currency)}
                  </span>
                )}
                <Badge
                  tone={
                    request.status === "cancelled"
                      ? "red"
                      : request.status === "completed"
                        ? "green"
                        : "amber"
                  }
                >
                  {statusName[request.status] ?? label(request.status)}
                </Badge>
                {request.payment_confirmation_required && (
                  <Badge tone="amber">Confirm payment</Badge>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
