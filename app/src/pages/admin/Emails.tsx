/**
 * Admin email log with search, preview and resend.
 */
import { useState } from "react";
import {
  Alert,
  Badge,
  Button,
  ConfirmModal,
  EmptyState,
  Input,
  Modal,
  PageTitle,
  Pagination,
  Skeleton,
  TableWrap,
  Td,
  Th,
  StatusStats,
  statItems,
} from "../../components/ui";
import { api, ApiError } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { useToast } from "../../context/ToastContext";
import { fmtDateTime, label } from "../../lib/format";

export default function AdminEmails() {
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [resendTarget, setResendTarget] = useState<any>(null);
  const [resendingId, setResendingId] = useState<number | null>(null);
  const params = new URLSearchParams({ page: String(page), limit: "30" });
  if (query.trim()) params.set("q", query.trim());
  if (status) params.set("status", status);
  const { data, loading, error, reload } = useFetch<any>(
    `/admin/emails?${params}`,
  );
  const detail = useFetch<any>(
    selectedId ? `/admin/emails/${selectedId}` : null,
  );

  async function resend(id: number) {
    setResendingId(id);
    try {
      const result = await api<any>(`/admin/emails/${id}/resend`, {
        method: "POST",
        body: {},
      });
      toast(
        result.sent ? "success" : "error",
        result.sent
          ? "Email resent"
          : `Resend failed: ${result.error || "Delivery failed."}`,
      );
      reload();
      if (selectedId === id) detail.reload();
    } catch (e) {
      toast("error", (e as ApiError).message);
    } finally {
      setResendingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <PageTitle>Emails</PageTitle>
          {data && (
            <p className="mt-1 text-sm text-mute">
              {data.total} recorded sends
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="inline-flex min-h-9 items-center gap-2 rounded-full border border-brand/20 bg-brand-soft px-3 text-xs">
          <span className="font-medium text-mute">Last 24 hours</span>
          {data ? (
            <span className="font-bold text-brand-dark">
              {data.sentStats.last24Hours} sent
            </span>
          ) : (
            <Skeleton className="h-4 w-12 rounded-full shrink-0" />
          )}
        </div>
        <div className="inline-flex min-h-9 items-center gap-2 rounded-full border border-brand/20 bg-brand-soft px-3 text-xs">
          <span className="font-medium text-mute">Last 7 days</span>
          {data ? (
            <span className="font-bold text-brand-dark">
              {data.sentStats.last7Days} sent
            </span>
          ) : (
            <Skeleton className="h-4 w-12 rounded-full shrink-0" />
          )}
        </div>
      </div>
      <Input
        label="Search recipient, subject, or template"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setPage(1);
        }}
      />
      <StatusStats
        loading={loading && !data}
        items={statItems(data?.counts, ["sent", "failed", "sending"])}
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
      ) : !data?.emails.length ? (
        <EmptyState
          title="No emails found"
          body="Emails sent by the site will appear here with their delivery status."
        />
      ) : (
        <>
          <TableWrap>
            <thead>
              <tr>
                <Th>Recipient</Th>
                <Th>Subject</Th>
                <Th>Status</Th>
                <Th>Failure reason</Th>
                <Th>Sent</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {data.emails.map((email: any) => (
                <tr
                  key={email.id}
                  className="cursor-pointer hover:bg-paper"
                  onClick={(event) => {
                    if (
                      (event.target as HTMLElement).closest(
                        "a, button, input, select, textarea",
                      )
                    )
                      return;
                    setSelectedId(email.id);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") setSelectedId(email.id);
                  }}
                  tabIndex={0}
                >
                  <Td className="max-w-[200px] truncate">{email.to_email}</Td>
                  <Td>
                    <div className="max-w-[260px] truncate font-medium">
                      {email.subject || label(email.template)}
                    </div>
                    <div className="text-xs text-mute">
                      {label(email.template)}
                      {email.resend_of
                        ? ` · resend of #${email.resend_of}`
                        : ""}
                    </div>
                  </Td>
                  <Td>
                    <Badge>{label(email.status)}</Badge>
                  </Td>
                  <Td className="max-w-[240px] truncate">
                    <span title={email.error ?? ""}>
                      {email.status === "failed"
                        ? email.error || "Unknown error"
                        : "—"}
                    </span>
                  </Td>
                  <Td className="whitespace-nowrap">
                    {fmtDateTime(email.created_at)}
                  </Td>
                  <Td>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        onClick={() => setSelectedId(email.id)}
                      >
                        View
                      </Button>
                      <Button
                        variant="secondary"
                        loading={resendingId === email.id}
                        disabled={
                          email.status === "sending" || resendingId !== null
                        }
                        onClick={() => setResendTarget(email)}
                      >
                        Resend
                      </Button>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Pagination
            page={data.page}
            total={data.total}
            limit={data.limit}
            onPage={setPage}
          />
        </>
      )}

      {selectedId !== null && !resendTarget && (
        <Modal title="Email details" wide onClose={() => setSelectedId(null)}>
          {detail.loading && !detail.data ? (
            <Skeleton className="h-48" />
          ) : detail.error ? (
            <Alert>{detail.error.message}</Alert>
          ) : detail.data?.email ? (
            <div className="space-y-4">
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-mute">To</dt>
                  <dd className="break-all font-medium">
                    {detail.data.email.to_email}
                  </dd>
                </div>
                <div>
                  <dt className="text-mute">Sent</dt>
                  <dd>{fmtDateTime(detail.data.email.created_at)}</dd>
                </div>
                <div>
                  <dt className="text-mute">Subject</dt>
                  <dd className="font-medium">
                    {detail.data.email.subject ||
                      label(detail.data.email.template)}
                  </dd>
                </div>
                <div>
                  <dt className="text-mute">Status</dt>
                  <dd>
                    <Badge>{label(detail.data.email.status)}</Badge>
                  </dd>
                </div>
                {detail.data.email.error && (
                  <div className="sm:col-span-2">
                    <dt className="text-mute">Failure reason</dt>
                    <dd className="break-words text-red-800">
                      {detail.data.email.error}
                    </dd>
                  </div>
                )}
                {!!detail.data.email.attachments?.length && (
                  <div className="sm:col-span-2">
                    <dt className="text-mute">Attachments</dt>
                    <dd className="break-words">
                      {detail.data.email.attachments.join(", ")}
                    </dd>
                  </div>
                )}
              </dl>
              {detail.data.email.html_body ? (
                <iframe
                  title="Email preview"
                  sandbox=""
                  srcDoc={detail.data.email.html_body}
                  className="h-[55vh] min-h-72 w-full rounded-lg border border-line bg-surface"
                />
              ) : (
                <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-paper p-4 text-sm">
                  {detail.data.email.text_body || "No message content saved."}
                </pre>
              )}
              <div className="flex justify-end">
                <Button
                  variant="secondary"
                  onClick={() => setResendTarget(detail.data.email)}
                >
                  Resend email
                </Button>
              </div>
            </div>
          ) : null}
        </Modal>
      )}
      <ConfirmModal
        open={!!resendTarget}
        title="Resend email?"
        message={
          resendTarget && (
            <>
              Send “{resendTarget.subject || label(resendTarget.template)}”
              again to{" "}
              <b className="break-all text-ink">{resendTarget.to_email}</b>?
            </>
          )
        }
        confirmLabel="Resend email"
        loading={resendingId !== null}
        onCancel={() => setResendTarget(null)}
        onConfirm={async () => {
          if (!resendTarget) return;
          await resend(resendTarget.id);
          setResendTarget(null);
        }}
      />
    </div>
  );
}
