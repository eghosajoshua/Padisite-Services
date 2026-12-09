/**
 * Admin domain registrations: status, expiry, renewal.
 */
import { FormEvent, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  ConfirmModal,
  EmptyState,
  Input,
  Modal,
  PageTitle,
  Select,
  Skeleton,
  TableWrap,
  Td,
  Textarea,
  Th,
  StatusStats,
  statItems,
} from "../../components/ui";
import { DeleteButton } from "../../components/DeleteButton";
import { CopyReference } from "../../components/CopyReference";
import { api, ApiError } from "../../api/client";
import { IconEdit, IconPen, IconServer } from "../../components/icons";
import { useFetch } from "../../hooks/useFetch";
import { useToast } from "../../context/ToastContext";
import { fmtDate, toLocalInput } from "../../lib/format";

const statuses = ["pending", "active", "suspended", "expired", "cancelled"];

export default function AdminDomains() {
  const toast = useToast();
  const [sp] = useSearchParams();
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const { data, loading, error, reload } = useFetch<any>(
    `/admin/domains?${new URLSearchParams({ ...(status && { status }), ...(q && { q }) })}`,
  );
  const [edit, setEdit] = useState<any>(null);
  const [renew, setRenew] = useState<any>(null);
  const [del, setDel] = useState<any>(null);
  const [form, setForm] = useState<any>({});
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const subscriptionId = sp.get("subscription");
    if (!subscriptionId || !data?.subscriptions) return;
    const record = data.subscriptions.find(
      (item: any) => String(item.id) === subscriptionId,
    );
    if (record) open(record);
  }, [sp, data]);

  const open = (domain: any) => {
    setErr(null);
    setEdit(domain);
    setForm({
      domain_name: domain.domain_name ?? "",
      status: domain.status,
      starts_at: toLocalInput(domain.starts_at),
      expires_at: toLocalInput(domain.expires_at),
      admin_notes: domain.admin_notes ?? "",
    });
  };
  const soon = (domain: any) =>
    domain.status === "active" &&
    domain.expires_at &&
    Date.parse(domain.expires_at) - Date.now() < 30 * 86_400_000;

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api(`/admin/domains/${edit.id}`, {
        method: "PATCH",
        body: {
          domain_name: form.domain_name || null,
          status: form.status,
          starts_at: form.starts_at
            ? new Date(form.starts_at).toISOString()
            : null,
          expires_at: form.expires_at
            ? new Date(form.expires_at).toISOString()
            : null,
          admin_notes: form.admin_notes,
        },
      });
      toast("success", "Domain registration updated");
      setEdit(null);
      reload();
    } catch (cause) {
      setErr(cause as ApiError);
    } finally {
      setBusy(false);
    }
  }

  async function recordRenewal(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const result = await api(`/admin/domains/${renew.domain.id}/renew`, {
        method: "POST",
        body: {
          ...(renew.days ? { days: Number(renew.days) } : {}),
          note: renew.note,
        },
      });
      toast("success", `Renewed until ${fmtDate(result.expires_at)}`);
      setRenew(null);
      reload();
    } catch (cause) {
      setErr(cause as ApiError);
    } finally {
      setBusy(false);
    }
  }

  async function doDelete() {
    if (!del) return;
    setBusy(true);
    try {
      await api(`/admin/domains/${del.id}`, { method: "DELETE" });
      toast("success", "Domain registration deleted");
      setDel(null);
      reload();
    } catch (x) {
      toast("error", (x as ApiError).message);
      setDel(null);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-5">
      <PageTitle
        sub={
          <>
            Confirm domain names with customers, record registration dates, and
            track one-year renewals here.
          </>
        }
      >
        Domain registrations
      </PageTitle>
      <Input
        label="Search"
        value={q}
        onChange={(event) => setQ(event.target.value)}
        placeholder="Email, domain, extension, or reference"
      />
      <StatusStats
        loading={loading && !data}
        items={statItems(data?.counts, [
          "pending",
          "active",
          "suspended",
          "expired",
          "cancelled",
        ])}
        value={status}
        onChange={setStatus}
      />
      {loading && !data ? (
        <Skeleton className="h-56" />
      ) : error ? (
        <Alert>{error.message}</Alert>
      ) : !data?.subscriptions.length ? (
        <EmptyState
          title="No domain registrations"
          body="Paid domain orders will appear here for confirmation and provisioning."
        />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <Th>Domain</Th>
              <Th>Customer</Th>
              <Th>Extension</Th>
              <Th>Status</Th>
              <Th>Expires</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {data.subscriptions.map((domain: any) => (
              <tr
                key={domain.id}
                className="cursor-pointer hover:bg-paper"
                onClick={(event) => {
                  if (
                    (event.target as HTMLElement).closest(
                      "a, button, input, select, textarea",
                    )
                  )
                    return;
                  open(domain);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") open(domain);
                }}
                tabIndex={0}
              >
                <Td>
                  <span className="font-semibold">
                    {domain.domain_name || "Awaiting name confirmation"}
                  </span>
                  <div className="text-xs text-mute">
                    <CopyReference reference={domain.request_reference} />
                  </div>
                </Td>
                <Td className="max-w-[170px] truncate">{domain.email}</Td>
                <Td>{domain.tld_snapshot}</Td>
                <Td>
                  <Badge>{domain.status}</Badge>
                </Td>
                <Td
                  className={soon(domain) ? "font-semibold text-red-700" : ""}
                >
                  {fmtDate(domain.expires_at)}
                  {soon(domain) && " · Soon"}
                </Td>
                <Td className="whitespace-nowrap text-right">
                  <Button
                    variant="ghost"
                    className="!min-h-9 px-3"
                    onClick={() => open(domain)}
                  >
                    <IconEdit size={16} /> Edit
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setErr(null);
                      setRenew({ domain, days: "", note: "" });
                    }}
                  >
                    Record renewal
                  </Button>
                  <DeleteButton
                    record={domain}
                    onClick={() => setDel(domain)}
                  />
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}

      {edit && (
        <Modal title="Edit domain registration" onClose={() => setEdit(null)}>
          <form onSubmit={save} className="space-y-4" noValidate>
            <p className="text-xs text-mute">
              ID: <CopyReference reference={edit.request_reference} />
            </p>
            <div className="flex flex-wrap gap-2">
              {edit.request_id && (
                <Link
                  to={`/admin/requests/${edit.request_id}`}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-line bg-paper px-2.5 text-xs font-semibold text-brand"
                >
                  <IconPen size={14} /> Development request
                </Link>
              )}
              {edit.hosting_subscription_id && (
                <Link
                  to={`/admin/hosting?subscription=${edit.hosting_subscription_id}`}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-line bg-paper px-2.5 text-xs font-semibold text-brand"
                >
                  <IconServer size={14} /> Hosting
                </Link>
              )}
            </div>
            {err && !err.fields && <Alert>{err.message}</Alert>}
            <p className="text-sm text-mute">
              {edit.email} · {edit.tld_snapshot}
            </p>
            <Input
              label="Confirmed domain name"
              value={form.domain_name}
              onChange={(event) =>
                setForm({ ...form, domain_name: event.target.value })
              }
              placeholder={`example${edit.tld_snapshot}`}
              error={err?.fields?.domain_name}
              hint="Add this after confirming the name with the customer."
            />
            <Select
              label="Status"
              value={form.status}
              onChange={(event) =>
                setForm({ ...form, status: event.target.value })
              }
            >
              {statuses.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </Select>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Registration starts"
                type="datetime-local"
                value={form.starts_at}
                onChange={(event) =>
                  setForm({ ...form, starts_at: event.target.value })
                }
              />
              <Input
                label="Expires"
                type="datetime-local"
                value={form.expires_at}
                onChange={(event) =>
                  setForm({ ...form, expires_at: event.target.value })
                }
              />
            </div>
            <Textarea
              label="Internal notes"
              rows={3}
              value={form.admin_notes}
              onChange={(event) =>
                setForm({ ...form, admin_notes: event.target.value })
              }
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEdit(null)}
              >
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                Save
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {renew && (
        <Modal title="Record a domain renewal" onClose={() => setRenew(null)}>
          <form onSubmit={recordRenewal} className="space-y-4">
            {err && <Alert>{err.message}</Alert>}
            <p className="text-sm text-mute">
              Extends from the later of today or the current expiry. By default,
              a domain renewal adds one year (365 days).
            </p>
            <Input
              label="Days to add"
              inputMode="numeric"
              value={renew.days}
              onChange={(event) =>
                setRenew({ ...renew, days: event.target.value })
              }
              hint="Leave blank to add 365 days."
            />
            <Textarea
              label="Payment note (audit log)"
              rows={2}
              value={renew.note}
              onChange={(event) =>
                setRenew({ ...renew, note: event.target.value })
              }
              placeholder="e.g. Paid by bank transfer, ref 12345"
              required
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setRenew(null)}
              >
                Cancel
              </Button>
              <Button type="submit" loading={busy}>
                Record renewal
              </Button>
            </div>
          </form>
        </Modal>
      )}
      <ConfirmModal
        open={!!del}
        title="Delete domain registration?"
        message={
          <>
            This permanently removes{" "}
            <b className="text-ink">{del?.domain_name || del?.order_number}</b>{" "}
            and cannot be undone.
          </>
        }
        confirmLabel="Delete"
        variant="danger"
        loading={busy}
        onCancel={() => setDel(null)}
        onConfirm={doDelete}
      />
    </div>
  );
}
