/**
 * Admin customers list and customer detail.
 */
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PageTitle,
  Pagination,
  Skeleton,
  TableWrap,
  Td,
  Textarea,
  Th,
  StatusStats,
  statItems,
} from "../../components/ui";
import { CopyReference } from "../../components/CopyReference";
import { useFetch } from "../../hooks/useFetch";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { api, ApiError } from "../../api/client";
import { fmtDate, money } from "../../lib/format";
import { useSettings } from "../../context/SettingsContext";

export function AdminCustomers() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const cur = useSettings().base_currency ?? "USD";
  const { user } = useAuth();
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const { data, loading, error } = useFetch<any>(
    `/admin/customers?${new URLSearchParams({ page: String(page), ...(q && { q }), ...(status && { status }) })}`,
  );
  async function exportEmails() {
    setExporting(true);
    try {
      const query = new URLSearchParams(q ? { q } : "");
      const response = await fetch(`/api/admin/customers/export?${query}`, {
        credentials: "same-origin",
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(
          body?.error?.message ?? "Could not export customer emails.",
        );
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `customer-emails-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      toast("success", "Customer email export downloaded");
    } catch (e) {
      toast(
        "error",
        e instanceof Error ? e.message : "Could not export customer emails.",
      );
    } finally {
      setExporting(false);
    }
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>Customers</PageTitle>
        {user?.role === "admin" && (
          <Button
            variant="secondary"
            loading={exporting}
            onClick={exportEmails}
          >
            Export emails
          </Button>
        )}
      </div>
      <Input
        label="Search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setPage(1);
        }}
        placeholder="Name or email"
      />
      <StatusStats
        loading={loading && !data}
        items={statItems(data?.counts, ["active", "suspended"])}
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
      />
      {loading && !data ? (
        <Skeleton className="h-56" />
      ) : error ? (
        <Alert>{error.message}</Alert>
      ) : !data?.customers.length ? (
        <EmptyState
          title="No customers found"
          body="Customers appear here after they buy or register."
        />
      ) : (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th>Customer</Th>
                <Th>Paid requests</Th>
                <Th>Spent</Th>
                <Th>Account</Th>
                <Th>Joined</Th>
              </tr>
            </thead>
            <tbody>
              {data.customers.map((c: any) => (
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
                      to={`/admin/customers/${c.id}`}
                      className="font-semibold text-brand"
                    >
                      {c.name || c.email}
                    </Link>
                    <div className="text-xs text-mute">{c.email}</div>
                    {c.previous_emails && (
                      <div
                        className="text-xs text-amber-800"
                        title="Email addresses this customer used before"
                      >
                        Previously: {c.previous_emails}
                      </div>
                    )}
                  </Td>
                  <Td>{c.paid_orders}</Td>
                  <Td>{money(c.total_spent, cur)}</Td>
                  <Td>
                    {c.status === "suspended" ? (
                      <Badge tone="red">Suspended</Badge>
                    ) : c.has_account ? (
                      <Badge tone="green">Active</Badge>
                    ) : (
                      <Badge tone="amber">Guest (unclaimed)</Badge>
                    )}
                  </Td>
                  <Td>{fmtDate(c.created_at)}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Pagination
            page={page}
            total={data.total}
            limit={20}
            onPage={setPage}
          />
        </>
      )}
    </div>
  );
}

export function AdminCustomerDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch<any>(
    `/admin/customers/${id}`,
  );
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  if (loading && !data) return <Skeleton className="h-64" />;
  if (error || !data)
    return (
      <EmptyState title="Customer not found" body={error?.message ?? ""} />
    );
  const c = data.customer;
  const suspended = c.status === "suspended";
  async function toggle() {
    try {
      await api(`/admin/users/${c.id}/status`, {
        method: "PATCH",
        body: { status: suspended ? "active" : "suspended", reason },
      });
      toast("success", suspended ? "Account reinstated" : "Account suspended");
      setOpen(false);
      setReason("");
      reload();
    } catch (e) {
      setErr((e as ApiError).message);
    }
  }
  return (
    <div className="space-y-5">
      <Link to="/admin/customers" className="text-sm font-semibold text-brand">
        ← Customers
      </Link>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold">
              {c.name || c.email}
            </h1>
            <p className="text-sm text-mute">
              {c.email}
              {c.phone && ` · ${c.phone}`} · joined {fmtDate(c.created_at)}
            </p>
            <div className="mt-2 flex gap-2">
              <Badge tone={suspended ? "red" : "green"}>{c.status}</Badge>
              {!c.hasPassword && (
                <Badge tone="amber">Has not set a password</Badge>
              )}
              {!c.emailVerified && <Badge tone="gray">Email unverified</Badge>}
            </div>
          </div>
          {user?.role === "admin" && (
            <Button
              variant={suspended ? "secondary" : "danger"}
              onClick={() => {
                setErr("");
                setOpen(true);
              }}
            >
              {suspended ? "Reinstate account" : "Suspend account"}
            </Button>
          )}
        </div>
      </Card>
      {(data.customer.emailHistory?.length > 0 ||
        data.customer.pendingEmail) && (
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold">Email history</h2>
          <p className="text-sm text-mute">
            The customer changed their email. Older orders and records still
            show the address used at the time.
          </p>
          <ul className="divide-y divide-line/60 text-sm">
            <li className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <b>{c.email}</b>
              </span>
              <Badge tone="green">Current</Badge>
            </li>
            {data.customer.pendingEmail && (
              <li className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{data.customer.pendingEmail.new_email}</span>
                <Badge tone="amber">
                  Waiting for confirmation · asked{" "}
                  {fmtDate(data.customer.pendingEmail.created_at)}
                </Badge>
              </li>
            )}
            {data.customer.emailHistory.map((h: any) => (
              <li
                key={`${h.old_email}-${h.confirmed_at}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span>{h.old_email}</span>
                <span className="text-xs text-mute">
                  changed to {h.new_email} on {fmtDate(h.confirmed_at)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <h2 className="text-lg font-semibold">Development requests</h2>
      <TableWrap>
        <thead>
          <tr>
            <Th>Project</Th>
            <Th>Total</Th>
            <Th>Status</Th>
            <Th>Date</Th>
          </tr>
        </thead>
        <tbody>
          {data.requests.map((o: any) => (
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
                if (event.key === "Enter") navigate(`/admin/requests/${o.id}`);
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
              <Td>{money(o.total, o.currency)}</Td>
              <Td>
                <Badge>{o.status}</Badge>
              </Td>
              <Td>{fmtDate(o.created_at)}</Td>
            </tr>
          ))}
          {!data.requests.length && (
            <tr>
              <Td>No development requests.</Td>
              <Td />
              <Td />
              <Td />
            </tr>
          )}
        </tbody>
      </TableWrap>
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <h2 className="mb-3 text-lg font-semibold">Hosting</h2>
          <Card>
            {data.hosting.length ? (
              data.hosting.map((h: any) => (
                <div
                  key={h.id}
                  className="flex justify-between gap-2 border-b border-line/60 py-2 text-sm last:border-0"
                >
                  <span>
                    {h.domain || h.site_name}{" "}
                    <span className="text-mute">
                      · expires {fmtDate(h.expires_at)}
                    </span>
                  </span>
                  <Badge>{h.status}</Badge>
                </div>
              ))
            ) : (
              <p className="text-sm text-mute">None.</p>
            )}
          </Card>
        </div>
      </div>
      {open && (
        <Modal
          title={suspended ? "Reinstate account?" : "Suspend account?"}
          onClose={() => setOpen(false)}
        >
          <p className="mb-3 text-sm">
            {suspended
              ? "They will be able to sign in again."
              : "They are signed out immediately and cannot sign in. Order history is kept."}
          </p>
          {err && <Alert>{err}</Alert>}
          <Textarea
            label="Reason (audit log)"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={toggle}>Confirm</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
