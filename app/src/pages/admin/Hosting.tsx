/**
 * Admin hosting registrations: status, expiry, renewal.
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
import { IconEdit, IconPen, IconGlobe } from "../../components/icons";
import { useFetch } from "../../hooks/useFetch";
import { useToast } from "../../context/ToastContext";
import { api, ApiError } from "../../api/client";
import { fmtDate, toLocalInput } from "../../lib/format";

export default function AdminHosting() {
  const toast = useToast();
  const [sp] = useSearchParams();
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const { data, loading, error, reload } = useFetch<any>(
    `/admin/hosting?${new URLSearchParams({ ...(status && { status }), ...(q && { q }) })}`,
  );
  const [edit, setEdit] = useState<any>(null);
  const [renew, setRenew] = useState<any>(null);
  const [del, setDel] = useState<any>(null);
  const [f, setF] = useState<any>({});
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
  const open = (h: any) => {
    setErr(null);
    setEdit(h);
    setF({
      site_name: h.site_name ?? "",
      domain: h.domain ?? "",
      status: h.status,
      starts_at: toLocalInput(h.starts_at),
      expires_at: toLocalInput(h.expires_at),
      admin_notes: h.admin_notes ?? "",
    });
  };
  const soon = (h: any) =>
    h.status === "active" &&
    h.expires_at &&
    Date.parse(h.expires_at) - Date.now() < 30 * 86400000;

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api(`/admin/hosting/${edit.id}`, {
        method: "PATCH",
        body: {
          site_name: f.site_name,
          domain: f.domain,
          status: f.status,
          starts_at: f.starts_at ? new Date(f.starts_at).toISOString() : null,
          expires_at: f.expires_at
            ? new Date(f.expires_at).toISOString()
            : null,
          admin_notes: f.admin_notes,
        },
      });
      toast("success", "Hosting updated");
      setEdit(null);
      reload();
    } catch (x) {
      setErr(x as ApiError);
    } finally {
      setBusy(false);
    }
  }
  async function doRenew(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await api(`/admin/hosting/${renew.h.id}/renew`, {
        method: "POST",
        body: {
          ...(renew.days ? { days: Number(renew.days) } : {}),
          note: renew.note,
        },
      });
      toast("success", `Renewed until ${fmtDate(r.expires_at)}`);
      setRenew(null);
      reload();
    } catch (x) {
      setErr(x as ApiError);
    } finally {
      setBusy(false);
    }
  }
  async function doDelete() {
    if (!del) return;
    setBusy(true);
    try {
      await api(`/admin/hosting/${del.id}`, { method: "DELETE" });
      toast("success", "Hosting deleted");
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
            Provision each site manually, record the domain and dates, and
            record renewals here when a customer pays. There is no automatic
            billing.
          </>
        }
      >
        Hosting
      </PageTitle>
      <Input
        label="Search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Email, domain, site, or reference"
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
          title="No hosting subscriptions"
          body="They are created automatically when a customer buys a hosting plan."
        />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <Th>Site</Th>
              <Th>Customer</Th>
              <Th>Plan</Th>
              <Th>Status</Th>
              <Th>Expires</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {data.subscriptions.map((h: any) => (
              <tr
                key={h.id}
                className="cursor-pointer hover:bg-paper"
                onClick={(event) => {
                  if (
                    (event.target as HTMLElement).closest(
                      "a, button, input, select, textarea",
                    )
                  )
                    return;
                  open(h);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") open(h);
                }}
                tabIndex={0}
              >
                <Td>
                  <span className="font-semibold">
                    {h.domain || h.site_name || "—"}
                  </span>
                  <div className="text-xs text-mute">
                    <CopyReference reference={h.request_reference} />
                  </div>
                </Td>
                <Td className="max-w-[170px] truncate">{h.email}</Td>
                <Td>{h.plan_name_snapshot}</Td>
                <Td>
                  <Badge>{h.status}</Badge>
                </Td>
                <Td className={soon(h) ? "font-semibold text-red-700" : ""}>
                  {fmtDate(h.expires_at)}
                  {soon(h) && " ⚠"}
                </Td>
                <Td className="whitespace-nowrap text-right">
                  <Button
                    variant="ghost"
                    className="!min-h-9 px-3"
                    onClick={() => open(h)}
                  >
                    <IconEdit size={16} /> Edit
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setErr(null);
                      setRenew({ h, days: "", note: "" });
                    }}
                  >
                    Record renewal
                  </Button>
                  <DeleteButton record={h} onClick={() => setDel(h)} />
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      {edit && (
        <Modal title="Edit hosting" onClose={() => setEdit(null)}>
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
              {edit.domain_subscription_id && (
                <Link
                  to={`/admin/domains?subscription=${edit.domain_subscription_id}`}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-line bg-paper px-2.5 text-xs font-semibold text-brand"
                >
                  <IconGlobe size={14} /> Domain
                </Link>
              )}
            </div>
            {err && !err.fields && <Alert>{err.message}</Alert>}
            <Input
              label="Site name"
              value={f.site_name}
              onChange={(e) => setF({ ...f, site_name: e.target.value })}
            />
            <Input
              label="Domain"
              value={f.domain}
              onChange={(e) => setF({ ...f, domain: e.target.value })}
              placeholder="example.com"
              error={err?.fields?.domain}
            />
            <Select
              label="Status"
              value={f.status}
              onChange={(e) => setF({ ...f, status: e.target.value })}
            >
              {["pending", "active", "suspended", "expired", "cancelled"].map(
                (s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ),
              )}
            </Select>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Starts"
                type="datetime-local"
                value={f.starts_at}
                onChange={(e) => setF({ ...f, starts_at: e.target.value })}
              />
              <Input
                label="Expires"
                type="datetime-local"
                value={f.expires_at}
                onChange={(e) => setF({ ...f, expires_at: e.target.value })}
              />
            </div>
            <Textarea
              label="Internal notes"
              rows={3}
              value={f.admin_notes}
              onChange={(e) => setF({ ...f, admin_notes: e.target.value })}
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
        <Modal title="Record a renewal" onClose={() => setRenew(null)}>
          <form onSubmit={doRenew} className="space-y-4">
            {err && <Alert>{err.message}</Alert>}
            <p className="text-sm text-mute">
              Extends from the later of today or the current expiry (
              {fmtDate(renew.h.expires_at)}), and sets the status to active.
            </p>
            <Input
              label="Days to add"
              inputMode="numeric"
              value={renew.days}
              onChange={(e) => setRenew({ ...renew, days: e.target.value })}
              required
            />
            <Textarea
              label="Payment note (audit log)"
              rows={2}
              value={renew.note}
              onChange={(e) => setRenew({ ...renew, note: e.target.value })}
              placeholder="e.g. Paid by bank transfer, ref 12345"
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
        title="Delete hosting?"
        message={
          <>
            This permanently removes{" "}
            <b className="text-ink">
              {del?.domain || del?.site_name || del?.order_number}
            </b>{" "}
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
