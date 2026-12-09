/**
 * Admin invoices: create payment links and send them to customers.
 */
import { FormEvent, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmModal,
  Input,
  PageTitle,
  Select,
  Skeleton,
  StatusStats,
  statItems,
  TableWrap,
  Td,
  Th,
} from "../../components/ui";
import { IconReceipt } from "../../components/icons";
import { api, ApiError } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { useToast } from "../../context/ToastContext";
import { fmtDateTime, money } from "../../lib/format";
import { useSettings } from "../../context/SettingsContext";
import {
  downloadElementAsPdf,
  downloadElementAsPng,
} from "../../lib/screenshot";

function InvoiceDocument({
  data,
  elementRef,
}: {
  data: any;
  elementRef: React.Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={elementRef}
      style={{
        width: 584,
        boxSizing: "border-box",
        padding: 32,
        background: "#F4F6F5",
        color: "#12201F",
        fontFamily: "Helvetica, Arial, sans-serif",
      }}
    >
      <article
        style={{
          position: "relative",
          overflow: "hidden",
          width: "100%",
          boxSizing: "border-box",
          padding: 32,
          border: "1px solid #DDE3E1",
          borderRadius: 12,
          background: "#fff",
        }}
      >
        {data.logoPath && (
          <img
            src={data.logoPath}
            alt=""
            aria-hidden="true"
            style={{
              position: "absolute",
              zIndex: 0,
              top: "50%",
              left: "50%",
              width: 260,
              height: 180,
              objectFit: "contain",
              opacity: 0.1,
              filter: "grayscale(1) invert(0.25)",
              transform: "translate(-50%, -50%)",
              pointerEvents: "none",
            }}
          />
        )}
        <div style={{ position: "relative", zIndex: 1 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 20,
              marginBottom: 28,
            }}
          >
            <div>
              <div style={{ marginBottom: 20, fontSize: 18, fontWeight: 700 }}>
                {data.siteName || "Padisite"}
              </div>
              <div style={{ fontSize: 13, color: "#687774" }}>BILL TO</div>
              <div style={{ marginTop: 4, fontSize: 15, fontWeight: 600 }}>
                {data.customerName || data.email}
              </div>
              {data.customerName && (
                <div style={{ marginTop: 3, fontSize: 13, color: "#687774" }}>
                  {data.email}
                </div>
              )}
            </div>
            <div style={{ textAlign: "right" }}>
              <h1 style={{ margin: "0 0 8px", fontSize: 24 }}>INVOICE</h1>
              <div style={{ fontSize: 13, color: "#687774" }}>
                {data.orderNumber}
              </div>
              <div style={{ marginTop: 4, fontSize: 13, color: "#687774" }}>
                {data.date}
              </div>
            </div>
          </div>

          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: 14,
            }}
          >
            <thead>
              <tr>
                <th
                  style={{
                    padding: "10px 0",
                    borderBottom: "1px solid #DDE3E1",
                    color: "#687774",
                    fontSize: 11,
                    textAlign: "left",
                    textTransform: "uppercase",
                  }}
                >
                  Description
                </th>
                <th
                  style={{
                    padding: "10px 0",
                    borderBottom: "1px solid #DDE3E1",
                    color: "#687774",
                    fontSize: 11,
                    textAlign: "right",
                    textTransform: "uppercase",
                  }}
                >
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td
                  style={{
                    padding: "16px 0",
                    borderBottom: "1px solid #E7ECEA",
                    verticalAlign: "top",
                  }}
                >
                  <div style={{ fontWeight: 600 }}>{data.description}</div>
                  {data.items.map((item: string) => (
                    <div
                      key={item}
                      style={{ marginTop: 5, fontSize: 12, color: "#687774" }}
                    >
                      {item}
                    </div>
                  ))}
                </td>
                <td
                  style={{
                    padding: "16px 0",
                    borderBottom: "1px solid #E7ECEA",
                    textAlign: "right",
                    verticalAlign: "top",
                    whiteSpace: "nowrap",
                  }}
                >
                  {money(data.amount, data.currency)}
                </td>
              </tr>
            </tbody>
          </table>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              padding: "16px 0",
              borderBottom: "1px solid #DDE3E1",
              fontSize: 16,
              fontWeight: 700,
            }}
          >
            <span>Total due</span>
            <span>{money(data.amount, data.currency)}</span>
          </div>
          {data.invoiceUrl && (
            <>
              <p
                style={{ margin: "22px 0 6px", fontSize: 13, color: "#687774" }}
              >
                Pay securely using this invoice link:
              </p>
              <a
                href={data.invoiceUrl}
                style={{
                  display: "inline-block",
                  marginBottom: 10,
                  padding: "10px 16px",
                  borderRadius: 8,
                  background: "#176B5B",
                  color: "#FFFFFF",
                  fontSize: 14,
                  fontWeight: 700,
                  textDecoration: "none",
                }}
              >
                Pay invoice
              </a>
              <div>
                <a
                  href={data.invoiceUrl}
                  style={{
                    fontSize: 12,
                    color: "#176B5B",
                    wordBreak: "break-all",
                  }}
                >
                  {data.invoiceUrl}
                </a>
              </div>
            </>
          )}
        </div>
      </article>
    </div>
  );
}

export default function AdminInvoices({
  mode = "list",
}: {
  mode?: "list" | "create";
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const settings = useSettings();
  const invoiceDocumentRef = useRef<HTMLDivElement>(null);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customer, setCustomer] = useState<any>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [hostingPlanId, setHostingPlanId] = useState("");
  const [domainPlanId, setDomainPlanId] = useState("");
  const [created, setCreated] = useState<any>(null);
  const [confirmCreate, setConfirmCreate] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [documentBusy, setDocumentBusy] = useState("");
  const customerPath = `/admin/invoices/recipients?q=${encodeURIComponent(customerSearch.trim())}`;
  const customers = useFetch<any>(customerPath);
  const templates = useFetch<any>("/admin/templates?status=published");
  const hostingPlans = useFetch<any>("/admin/hosting-plans");
  const domainPlans = useFetch<any>("/admin/domain-plans");
  const checkout = useFetch<any>("/checkout/options");
  const invoices = useFetch<any>("/admin/invoices");
  const providers = checkout.data?.providers ?? [];
  function submit(event: FormEvent) {
    event.preventDefault();
    setErr("");
    if (!customer && !email.trim())
      return setErr("Enter the customer's email address.");
    const amountMinor = Math.round(Number(amount) * 100);
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 1)
      return setErr("Enter an invoice amount greater than zero.");
    setConfirmCreate(true);
  }

  async function createInvoice() {
    const amountMinor = Math.round(Number(amount) * 100);
    setBusy(true);
    try {
      const result = await api<any>("/admin/invoices", {
        method: "POST",
        body: {
          customerId: customer?.id ?? null,
          email: customer?.email ?? email.trim(),
          name: customer ? undefined : name.trim() || undefined,
          amount: amountMinor,
          description,
          templateId: templateId ? Number(templateId) : null,
          hostingPlanId: hostingPlanId ? Number(hostingPlanId) : null,
          domainPlanId: domainPlanId ? Number(domainPlanId) : null,
          sendQuoteEmail: false,
        },
      });
      setCreated({
        ...result,
        emailSent: null,
        document: {
          orderNumber: result.orderNumber,
          invoiceUrl: result.invoiceUrl,
          customerName: customer?.name || name.trim(),
          email: customer?.email ?? email.trim(),
          amount: amountMinor,
          currency: cur || checkout.data?.currency || "USD",
          description: description.trim() || "Payment invoice",
          items: [
            selectedSite?.name && `Website: ${selectedSite.name}`,
            selectedHosting?.name && `Hosting: ${selectedHosting.name}`,
            selectedDomain?.tld && `Domain: ${selectedDomain.tld}`,
          ].filter(Boolean),
          date: new Date().toLocaleDateString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric",
          }),
          siteName: settings.site_name || "Padisite",
          logoPath: settings.logo_path || settings.logo_dark_path || "",
        },
      });
      setAmount("");
      setDescription("");
      setDomainPlanId("");
      setCustomer(null);
      setCustomerSearch("");
      setEmail("");
      setName("");
      invoices.reload();
      setConfirmCreate(false);
    } catch (error) {
      setErr((error as ApiError).message);
      setConfirmCreate(false);
    } finally {
      setBusy(false);
    }
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast("success", "Payment link copied");
    } catch {
      toast("error", "Could not copy the payment link");
    }
  }

  async function downloadInvoice(format: "pdf" | "png") {
    if (!invoiceDocumentRef.current || !created?.document) return;
    setDocumentBusy(format);
    try {
      const base = `invoice-${String(created.orderNumber || "payment").toLowerCase()}`;
      if (format === "pdf")
        await downloadElementAsPdf(invoiceDocumentRef.current, `${base}.pdf`);
      else
        await downloadElementAsPng(invoiceDocumentRef.current, `${base}.png`);
      toast(
        "success",
        `Invoice ${format === "png" ? "image" : "PDF"} downloaded`,
      );
    } catch (error) {
      toast(
        "error",
        error instanceof Error ? error.message : "Could not export the invoice",
      );
    } finally {
      setDocumentBusy("");
    }
  }

  const allInvoices: any[] = invoices.data?.invoices ?? [];
  const [invStatus, setInvStatus] = useState("");
  const list: any[] = allInvoices.filter(
    (i) => !invStatus || i.order_status === invStatus,
  );
  const cur = checkout.data?.currency ?? "";
  const selectedHosting = (hostingPlans.data?.items ?? []).find(
    (i: any) => String(i.id) === hostingPlanId,
  );
  const selectedDomain = (domainPlans.data?.items ?? []).find(
    (i: any) => String(i.id) === domainPlanId,
  );
  const selectedSite = (templates.data?.templates ?? []).find(
    (i: any) => String(i.id) === templateId,
  );

  return (
    <div className="space-y-6">
      <PageTitle
        icon={<IconReceipt size={22} />}
        sub={
          mode === "create"
            ? "Create a payment invoice for a customer or email address."
            : "Review, resend, copy and download customer invoices."
        }
      >
        {mode === "create" ? "Create invoice" : "Invoices"}
      </PageTitle>

      {mode === "create" && (
        <>
          <form
            onSubmit={submit}
            className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]"
          >
            <div className="space-y-5">
              {err && <Alert>{err}</Alert>}

              <Card className="space-y-4">
                <div>
                  <h2 className="text-base font-bold">1. Customer</h2>
                  <p className="text-xs text-mute">
                    Search any customer, staff or admin account, or type an
                    email below.
                  </p>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Input
                      label="Find customer, staff or admin"
                      value={customerSearch}
                      onChange={(event) => {
                        setCustomerSearch(event.target.value);
                        if (customer) {
                          setEmail("");
                          setName("");
                        }
                        setCustomer(null);
                      }}
                      placeholder="Name or email"
                    />
                    {customer && (
                      <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-mute">
                        Selected:{" "}
                        <b className="text-ink">
                          {customer.name || customer.email}
                        </b>{" "}
                        · {customer.email}
                        {customer.role && customer.role !== "customer"
                          ? ` · ${customer.role}`
                          : ""}
                      </p>
                    )}
                    {customerSearch.trim().length >= 2 && !customer && (
                      <div className="max-h-40 overflow-auto rounded-lg border border-line bg-surface">
                        {(customers.data?.recipients ?? []).map((item: any) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setCustomer(item);
                              setCustomerSearch(item.email);
                              setEmail(item.email);
                              setName(item.name ?? "");
                            }}
                            className="block min-h-11 w-full border-b border-line px-3 py-2 text-left text-sm last:border-0 hover:bg-paper"
                          >
                            <span className="block font-medium">
                              {item.name || item.email}
                              {item.role !== "customer" && (
                                <span className="ml-2 rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-bold uppercase text-brand-dark">
                                  {item.role}
                                </span>
                              )}
                            </span>
                            <span className="text-mute">{item.email}</span>
                          </button>
                        ))}
                        {!customers.loading &&
                          !customers.data?.recipients?.length && (
                            <p className="p-3 text-sm text-mute">
                              No accounts found.
                            </p>
                          )}
                      </div>
                    )}
                  </div>
                  <div className="space-y-3">
                    <Input
                      label="Customer email"
                      type="email"
                      value={customer?.email ?? email}
                      onChange={(event) => setEmail(event.target.value)}
                      disabled={!!customer}
                      required={!customer}
                      hint={
                        customer
                          ? "Linked to this customer account."
                          : "New addresses are saved as customer accounts."
                      }
                    />
                    {!customer && (
                      <Input
                        label="Customer name (optional)"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                      />
                    )}
                  </div>
                </div>
              </Card>

              <Card className="space-y-4">
                <div>
                  <h2 className="text-base font-bold">2. Invoice details</h2>
                  <p className="text-xs text-mute">
                    Amount is what the customer will be charged.
                  </p>
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <Input
                    label={`Amount (${checkout.data?.currency ?? "currency"})`}
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    required
                  />
                  <Input
                    label="Description (optional)"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="Payment invoice"
                    maxLength={200}
                  />
                </div>
              </Card>

              <Card className="space-y-4">
                <div>
                  <h2 className="text-base font-bold">
                    3. Attach items{" "}
                    <span className="font-medium text-mute">(optional)</span>
                  </h2>
                  <p className="text-xs text-mute">
                    Link a website, hosting plan or domain extension to this
                    invoice.
                  </p>
                </div>
                <div className="grid gap-4 md:grid-cols-3">
                  <Select
                    label="Website"
                    value={templateId}
                    onChange={(event) => setTemplateId(event.target.value)}
                  >
                    <option value="">None</option>
                    {(templates.data?.templates ?? []).map((item: any) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                  <Select
                    label="Hosting plan"
                    value={hostingPlanId}
                    onChange={(event) => setHostingPlanId(event.target.value)}
                  >
                    <option value="">None</option>
                    {(hostingPlans.data?.items ?? [])
                      .filter((item: any) => Boolean(item.is_active))
                      .map((item: any) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                  </Select>
                  <Select
                    label="Domain extension"
                    value={domainPlanId}
                    onChange={(event) => setDomainPlanId(event.target.value)}
                  >
                    <option value="">None</option>
                    {(domainPlans.data?.items ?? [])
                      .filter((item: any) => Boolean(item.is_active))
                      .map((item: any) => (
                        <option key={item.id} value={item.id}>
                          {item.tld}
                        </option>
                      ))}
                  </Select>
                </div>
              </Card>
            </div>

            <aside className="lg:sticky lg:top-20">
              <Card className="space-y-4">
                <h2 className="text-base font-bold">Invoice summary</h2>
                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-mute">Bill to</dt>
                    <dd className="max-w-[170px] truncate text-right font-semibold">
                      {customer?.email ?? (email.trim() || "—")}
                    </dd>
                  </div>
                  {selectedSite && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-mute">Website</dt>
                      <dd className="font-semibold">{selectedSite.name}</dd>
                    </div>
                  )}
                  {selectedHosting && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-mute">Hosting</dt>
                      <dd className="font-semibold">{selectedHosting.name}</dd>
                    </div>
                  )}
                  {selectedDomain && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-mute">Domain</dt>
                      <dd className="font-semibold">{selectedDomain.tld}</dd>
                    </div>
                  )}
                </dl>
                <div className="flex items-baseline justify-between border-t border-line pt-3">
                  <span className="text-sm text-mute">Total</span>
                  <span className="font-display text-2xl font-extrabold">
                    {amount ? `${cur} ${Number(amount).toLocaleString()}` : "—"}
                  </span>
                </div>
                {checkout.data && providers.length === 0 && (
                  <Alert kind="info">
                    Enable a payment method in Settings before creating invoice
                    links.
                  </Alert>
                )}
                <Button
                  type="submit"
                  className="w-full"
                  loading={busy}
                  disabled={
                    (!customer && !email.trim()) ||
                    (checkout.data != null && providers.length === 0)
                  }
                >
                  <IconReceipt size={16} /> Create invoice
                </Button>
              </Card>
            </aside>
          </form>
          <ConfirmModal
            open={confirmCreate}
            title="Create invoice?"
            message={
              <>
                {err && <Alert>{err}</Alert>}
                <span>
                  Create an invoice for{" "}
                  <b className="text-ink">{customer?.email ?? email.trim()}</b>
                  {amount && (
                    <>
                      {" "}
                      for {checkout.data?.currency ?? ""} {amount}
                    </>
                  )}
                  ?
                </span>
              </>
            }
            confirmLabel="Create invoice"
            loading={busy}
            onCancel={() => setConfirmCreate(false)}
            onConfirm={createInvoice}
          />

          {created && (
            <Card className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">
                  Invoice {created.orderNumber} created
                </h2>
                <Badge>
                  {created.emailSent == null
                    ? "Link ready"
                    : created.emailSent
                      ? "Link emailed"
                      : "Email failed"}
                </Badge>
              </div>
              <p className="text-sm text-mute">
                {created.emailSent == null
                  ? "Copy and share this link with the customer."
                  : created.emailSent
                    ? "The customer received the payment link."
                    : "Email could not be sent. Copy and share the link manually."}
              </p>
              <div className="flex flex-wrap gap-2">
                <Input
                  label="Payment link"
                  className="min-w-0 flex-1"
                  value={created.invoiceUrl}
                  readOnly
                />
                <Button
                  type="button"
                  variant="secondary"
                  className="self-end"
                  onClick={() => copyLink(created.invoiceUrl)}
                >
                  Copy link
                </Button>
              </div>
              {created.document && (
                <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                  <Button
                    type="button"
                    variant="secondary"
                    loading={documentBusy === "pdf"}
                    disabled={!!documentBusy}
                    onClick={() => void downloadInvoice("pdf")}
                  >
                    Download PDF
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    loading={documentBusy === "png"}
                    disabled={!!documentBusy}
                    onClick={() => void downloadInvoice("png")}
                  >
                    Download image
                  </Button>
                </div>
              )}
            </Card>
          )}
        </>
      )}

      {mode === "list" && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">Recent invoices</h2>
            {allInvoices.length > 0 && (
              <span className="text-sm text-mute">{list.length} shown</span>
            )}
          </div>
          <StatusStats
            loading={invoices.loading && !invoices.data}
            items={statItems(
              allInvoices.reduce((acc: Record<string, number>, i: any) => {
                acc[i.order_status] = (acc[i.order_status] ?? 0) + 1;
                return acc;
              }, {}),
              ["paid", "pending", "failed", "expired", "cancelled"],
            )}
            value={invStatus}
            onChange={setInvStatus}
          />
          {invoices.loading && !invoices.data ? (
            <Skeleton className="h-48" />
          ) : invoices.error ? (
            <Alert>{invoices.error.message}</Alert>
          ) : !list.length ? (
            <Card className="py-10 text-center text-sm text-mute">
              {invStatus
                ? "No invoices with this status."
                : "No invoices created yet."}
            </Card>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <Th>Invoice</Th>
                  <Th>Customer</Th>
                  <Th>Details</Th>
                  <Th>Amount</Th>
                  <Th>Status</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {list.map((item: any) => {
                  const method =
                    item.provider === "flutterwave"
                      ? "Card / bank"
                      : ["legacy_crypto", "manual_crypto"].includes(
                            item.provider,
                          )
                        ? item.payment_currency
                          ? `Crypto (${item.payment_currency.toUpperCase()})`
                          : "Crypto"
                        : null;
                  const extras = [
                    item.template_name && `Website: ${item.template_name}`,
                    item.hosting_name && `Hosting: ${item.hosting_name}`,
                    item.domain_name && `Domain: ${item.domain_name}`,
                    item.domain_tld &&
                      `Domain registration: ${item.domain_tld} · 1 year`,
                  ].filter(Boolean) as string[];
                  return (
                    <tr
                      key={item.id}
                      className="cursor-pointer hover:bg-paper"
                      onClick={(event) => {
                        if (
                          (event.target as HTMLElement).closest(
                            "button, a, input, select, textarea",
                          )
                        )
                          return;
                        navigate(`/admin/invoices/${item.id}`);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter")
                          navigate(`/admin/invoices/${item.id}`);
                      }}
                      tabIndex={0}
                    >
                      <Td>
                        <Link
                          to={`/admin/invoices/${item.id}`}
                          className="font-semibold text-brand hover:underline"
                        >
                          {item.order_number}
                        </Link>
                        <div className="whitespace-nowrap text-xs text-mute">
                          {fmtDateTime(item.created_at)}
                        </div>
                      </Td>
                      <Td className="max-w-[200px] truncate">{item.email}</Td>
                      <Td className="max-w-[260px]">
                        <span className="block truncate">
                          {item.description}
                        </span>
                        {extras.map((x) => (
                          <span
                            key={x}
                            className="block truncate text-xs text-mute"
                          >
                            {x}
                          </span>
                        ))}
                      </Td>
                      <Td className="whitespace-nowrap">
                        <span className="font-display font-bold">
                          {money(item.total, item.currency)}
                        </span>
                        {method && (
                          <div className="text-xs text-mute">{method}</div>
                        )}
                      </Td>
                      <Td>
                        <Badge>{item.order_status}</Badge>
                      </Td>
                      <Td className="text-right">
                        <Link
                          to={`/admin/invoices/${item.id}`}
                          className="text-sm font-semibold text-brand"
                        >
                          View
                        </Link>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          )}
        </section>
      )}
      {created?.document && (
        <div
          aria-hidden="true"
          style={{
            position: "fixed",
            left: -10000,
            top: 0,
            pointerEvents: "none",
          }}
        >
          <InvoiceDocument
            data={created.document}
            elementRef={invoiceDocumentRef}
          />
        </div>
      )}
    </div>
  );
}
