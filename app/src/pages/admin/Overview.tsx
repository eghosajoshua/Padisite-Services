/**
 * Admin dashboard: key numbers and recent activity.
 */
import type { ReactNode } from "react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Alert,
  Badge,
  Card,
  PageTitle,
  Select,
  Skeleton,
  TableWrap,
  Td,
  Th,
} from "../../components/ui";
import * as I from "../../components/icons";
import { CopyReference } from "../../components/CopyReference";
import { StatCard } from "../../components/ui";
import { useFetch } from "../../hooks/useFetch";
import { useSettings } from "../../context/SettingsContext";
import { fmtDate, money } from "../../lib/format";

function RevenueChart({ daily, currency }: { daily: any[]; currency: string }) {
  const max = Math.max(1, ...daily.map((d) => d.revenue));
  const W = 720,
    H = 180,
    pad = 4,
    bw = (W - pad * 2) / daily.length;
  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${H + 22}`}
        className="w-full"
        role="img"
        aria-label={`Revenue per day, peak ${money(max, currency)}`}
      >
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line
            key={f}
            x1="0"
            x2={W}
            y1={H - H * f}
            y2={H - H * f}
            className="stroke-line"
            strokeDasharray="3 4"
          />
        ))}
        {daily.map((d, i) => {
          // A day with more refunds than sales is net-negative: draw it as an empty bar, keep the true figure in the tooltip.
          const bar = Math.max(d.revenue, 0);
          const h = (bar / max) * (H - 6);
          return (
            <g key={d.day}>
              <title>{`${fmtDate(d.day)}: ${money(d.revenue, currency)} · ${d.requests} request${d.requests === 1 ? "" : "s"}`}</title>
              <rect
                x={pad + i * bw + 1}
                y={H - Math.max(h, bar ? 2 : 0)}
                width={Math.max(bw - 2, 1)}
                height={Math.max(h, bar ? 2 : 0)}
                rx="2"
                className="fill-brand"
                opacity={bar ? 1 : 0.15}
              />
            </g>
          );
        })}
        <text x="0" y={H + 16} fontSize="11" className="fill-mute">
          {fmtDate(daily[0]?.day)}
        </text>
        <text
          x={W}
          y={H + 16}
          fontSize="11"
          className="fill-mute"
          textAnchor="end"
        >
          {fmtDate(daily[daily.length - 1]?.day)}
        </text>
      </svg>
    </div>
  );
}

export default function AdminOverview() {
  const navigate = useNavigate();
  const [days, setDays] = useState(30);
  const { data, loading, error } = useFetch<any>(`/admin/stats?days=${days}`);
  const { base_currency } = useSettings();
  const cur = base_currency ?? "USD";
  if (error) return <Alert>{error.message}</Alert>;
  const t = data?.totals;
  const cards: [string, string | number | undefined, string][] = [
    ["Total revenue", t && money(t.revenue, cur), "/admin/invoices"],
    ["Development requests", t?.requests, "/admin/requests"],
    ["Customers", t?.customers, "/admin/customers"],
    ["Websites", t?.templates, "/admin/websites"],
    [
      "Pending payments",
      t?.pendingPayments,
      "/admin/requests?status=awaiting_payment",
    ],
    ["Pending invoice payments", t?.pendingInvoicePayments, "/admin/invoices"],
    ["Pending setup", t?.pendingSetup, "/admin/requests"],
    ["Active hosting", t?.activeHosting, "/admin/hosting"],
    ["Active domains", t?.activeDomains, "/admin/domains"],
    [
      "Confirm payment",
      t?.needsReview,
      "/admin/requests?status=confirm_payment",
    ],
  ];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle
          icon={<I.IconLayout size={22} />}
          sub="How the store is performing"
        >
          Overview
        </PageTitle>
        <Select
          aria-label="Period"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </Select>
      </div>
      {t?.hostingExpiringSoon > 0 && (
        <Alert kind="info">
          {t.hostingExpiringSoon} hosting subscription
          {t.hostingExpiringSoon === 1 ? " expires" : "s expire"} within 30
          days.{" "}
          <Link className="font-semibold underline" to="/admin/hosting">
            Review
          </Link>
        </Alert>
      )}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5">
        {cards.map(([l, v, to]) => {
          const meta: Record<string, [ReactNode, "brand" | "amber" | "red"]> = {
            "Total revenue": [<I.IconDollar size={22} />, "brand"],
            "Development requests": [<I.IconPen size={22} />, "brand"],
            Customers: [<I.IconUsers size={22} />, "brand"],
            Websites: [<I.IconLayout size={22} />, "brand"],
            "Pending payments": [<I.IconClock size={22} />, "amber"],
            "Pending invoice payments": [<I.IconClock size={22} />, "amber"],
            "Pending setup": [<I.IconPen size={22} />, "amber"],
            "Active hosting": [<I.IconServer size={22} />, "brand"],
            "Active domains": [<I.IconGlobe size={22} />, "brand"],
            "Confirm payment": [<I.IconShield size={22} />, "red"],
          };
          const [icon, tone] = meta[l] ?? [
            <I.IconSparkle size={22} />,
            "brand",
          ];
          const card = (
            <StatCard
              label={l}
              value={v ?? 0}
              icon={icon}
              tone={tone}
              loading={loading}
            />
          );
          return (
            <Link
              key={l}
              to={to}
              className="block transition-transform hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              {card}
            </Link>
          );
        })}
      </div>
      <Card>
        <h2 className="mb-3 text-lg font-semibold">Revenue</h2>
        {loading ? (
          <Skeleton className="h-48" />
        ) : (
          <RevenueChart daily={data.daily} currency={cur} />
        )}
        {data && (
          <p className="mt-2 text-sm text-mute">
            Conversion: {(data.conversion.rate * 100).toFixed(0)}% (
            {data.conversion.paid} paid of {data.conversion.created} checkouts
            started)
          </p>
        )}
      </Card>
      {data && (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <h2 className="mb-3 font-semibold">Best sellers</h2>
              {data.bestSellers.length ? (
                data.bestSellers.map((b: any) => (
                  <div
                    key={b.name}
                    className="flex justify-between gap-2 border-b border-line/60 py-2 text-sm last:border-0"
                  >
                    <span className="truncate">{b.name}</span>
                    <span className="shrink-0 text-mute">
                      {b.sales} · {money(b.revenue, cur)}
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-mute">No sales in this period.</p>
              )}
            </Card>
            <Card>
              <h2 className="mb-3 font-semibold">Popular categories</h2>
              {data.topCategories.length ? (
                data.topCategories.map((b: any) => (
                  <div
                    key={b.name}
                    className="flex justify-between gap-2 border-b border-line/60 py-2 text-sm last:border-0"
                  >
                    <span className="truncate">{b.name}</span>
                    <span className="shrink-0 text-mute">{b.sales} sold</span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-mute">No sales in this period.</p>
              )}
            </Card>
            <Card>
              <h2 className="mb-3 font-semibold">Payment methods</h2>
              {data.paymentMethods.length ? (
                data.paymentMethods.map((b: any) => (
                  <div
                    key={b.provider}
                    className="flex justify-between gap-2 border-b border-line/60 py-2 text-sm last:border-0"
                  >
                    <span>
                      {b.provider === "flutterwave" ? "Card / bank" : "Crypto"}
                    </span>
                    <span className="text-mute">
                      {b.requests} · {money(b.revenue, cur)}
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-mute">No payments in this period.</p>
              )}
            </Card>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="min-w-0">
              <h2 className="mb-3 text-lg font-semibold">
                Recent development requests
              </h2>
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Request</Th>
                    <Th>Customer</Th>
                    <Th>Total</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentRequests.map((o: any) => (
                    <tr
                      key={o.id}
                      className="cursor-pointer hover:bg-paper"
                      onClick={(event) => {
                        if (
                          (event.target as HTMLElement).closest(
                            "a, button, input, select, textarea",
                          )
                        )
                          return;
                        navigate(`/admin/requests/${o.id}`);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter")
                          navigate(`/admin/requests/${o.id}`);
                      }}
                      tabIndex={0}
                    >
                      <Td>
                        <Link
                          className="font-semibold text-brand"
                          to={`/admin/requests/${o.id}`}
                        >
                          {o.reference}
                        </Link>
                        <CopyReference
                          reference={o.reference}
                          className="ml-2 text-xs text-mute"
                        />
                        {o.source === "invoice" && (
                          <div className="mt-1">
                            <Badge tone="brand">Invoice</Badge>
                          </div>
                        )}
                      </Td>
                      <Td className="max-w-[160px] truncate">{o.email}</Td>
                      <Td>{money(o.total, o.currency)}</Td>
                      <Td>
                        <Badge>{o.status}</Badge>
                      </Td>
                    </tr>
                  ))}
                  {!data.recentRequests.length && (
                    <tr>
                      <Td>No development requests yet.</Td>
                      <Td />
                      <Td />
                      <Td />
                    </tr>
                  )}
                </tbody>
              </TableWrap>
            </div>
            <div className="min-w-0">
              <h2 className="mb-3 text-lg font-semibold">New customers</h2>
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Customer</Th>
                    <Th>Joined</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentCustomers.map((c: any) => (
                    <tr
                      key={c.id}
                      className="cursor-pointer hover:bg-paper"
                      onClick={(event) => {
                        if (
                          (event.target as HTMLElement).closest(
                            "a, button, input, select, textarea",
                          )
                        )
                          return;
                        navigate(`/admin/customers/${c.id}`);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter")
                          navigate(`/admin/customers/${c.id}`);
                      }}
                      tabIndex={0}
                    >
                      <Td>
                        <Link
                          className="font-semibold text-brand"
                          to={`/admin/customers/${c.id}`}
                        >
                          {c.name || c.email}
                        </Link>
                      </Td>
                      <Td>{fmtDate(c.created_at)}</Td>
                    </tr>
                  ))}
                  {!data.recentCustomers.length && (
                    <tr>
                      <Td>No customers yet.</Td>
                      <Td />
                    </tr>
                  )}
                </tbody>
              </TableWrap>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
