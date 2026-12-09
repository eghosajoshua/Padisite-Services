/**
 * /account/hosting — hosting plans and domain registrations in one compact list
 * (previously two separate pages). Both are managed for the customer by the
 * team, so this page is read-only: status, start date and renewal date.
 */
import * as I from "../../components/icons";
import { CopyReference } from "../../components/CopyReference";
import { Badge, EmptyState, PageTitle, Skeleton } from "../../components/ui";
import { useFetch } from "../../hooks/useFetch";
import { fmtDate, label } from "../../lib/format";

const SOON_MS = 30 * 86_400_000;

interface Row {
  key: string;
  kind: "hosting" | "domain";
  title: string;
  subtitle: string;
  reference?: string;
  status: string;
  startsAt?: string | null;
  expiresAt?: string | null;
}

export default function HostingDomains() {
  const { data, loading, error } = useFetch<{
    hosting: any[];
    domains: any[];
  }>("/account/services");

  const rows: Row[] = [
    ...(data?.hosting ?? []).map((h) => ({
      key: `h${h.id}`,
      kind: "hosting" as const,
      title: h.site_name || "Your website",
      subtitle: `Hosting · ${h.plan}`,
      reference: h.request_reference,
      status: h.status,
      startsAt: h.starts_at,
      expiresAt: h.expires_at,
    })),
    ...(data?.domains ?? []).map((d) => ({
      key: `d${d.id}`,
      kind: "domain" as const,
      title: d.domain_name || "Awaiting name confirmation",
      subtitle: `Domain · ${d.tld_snapshot}`,
      reference: d.request_reference,
      status: d.status,
      startsAt: d.starts_at,
      expiresAt: d.expires_at,
    })),
  ];

  return (
    <div className="space-y-4">
      <PageTitle
        icon={<I.IconServer size={22} />}
        sub="Hosting and domains we set up and manage for you. Contact us for any change or renewal."
      >
        Hosting & domains
      </PageTitle>
      {loading ? (
        <Skeleton className="h-40" />
      ) : error ? (
        <EmptyState title="Couldn't load this page" body={error.message} />
      ) : !rows.length ? (
        <EmptyState
          title="Nothing here yet"
          body="Hosting and domains you buy will show their status and renewal date here."
        />
      ) : (
        <div className="divide-y divide-line/60 overflow-hidden rounded-xl border border-line/70 bg-surface shadow-card">
          {rows.map((row) => {
            const soon =
              row.status === "active" &&
              row.expiresAt &&
              Date.parse(row.expiresAt) - Date.now() < SOON_MS;
            return (
              <div
                key={row.key}
                className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
                    {row.kind === "hosting" ? (
                      <I.IconServer size={18} />
                    ) : (
                      <I.IconGlobe size={18} />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{row.title}</p>
                    <p className="text-xs text-mute">{row.subtitle}</p>
                    {row.reference && (
                      <p className="text-xs text-mute">
                        Reference:{" "}
                        <CopyReference reference={row.reference} />
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mute">
                  <span>Started {fmtDate(row.startsAt)}</span>
                  <span className={soon ? "font-semibold text-red-700" : ""}>
                    {soon ? "Expires soon · " : "Renews · "}
                    {fmtDate(row.expiresAt)}
                  </span>
                  <Badge>{label(row.status)}</Badge>
                </div>
                {row.status === "pending" && (
                  <p className="text-xs text-mute sm:basis-full">
                    Our team is setting this up. We'll email you when it's live.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
