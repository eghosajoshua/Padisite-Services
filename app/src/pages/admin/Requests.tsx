/**
 * Admin development requests: custom requests (quote builder, PDF, payment links) and marketplace
 * development requests.
 */
import * as I from "../../components/icons";
import { flushSync } from "react-dom";
import { Fragment, useEffect, useRef, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  ConfirmModal,
  EmptyState,
  Input,
  PageTitle,
  Select,
  Skeleton,
  Textarea,
  TableWrap,
  Td,
  Th,
  StatusStats,
} from "../../components/ui";
import { useFetch } from "../../hooks/useFetch";
import { useToast } from "../../context/ToastContext";
import { useSettings } from "../../context/SettingsContext";
import { api, ApiError } from "../../api/client";
import {
  fmtDateTime,
  label,
  money,
  paymentStatusLabel,
  paymentStatusTone,
} from "../../lib/format";
import {
  downloadElementAsPdf,
  downloadElementAsPng,
  elementToPdfBlob,
} from "../../lib/screenshot";
import { SourceBadge } from "../../components/OrderChips";
import { CopyLinkRow } from "../../components/CopyLinkRow";
import { CopyReference } from "../../components/CopyReference";
import { RefundsPanel } from "../../components/RefundsPanel";
import { Thumb } from "../../components/WebsiteCard";

const CUSTOM_REQUEST_STATUSES = [
  "submitted",
  "reviewing",
  "quoted",
  "awaiting_payment",
  "in_progress",
  "completed",
];

const customRequestStatusLabel = (status: string) =>
  status === "in_progress" ? "Building" : label(status);

/** Status chips on the list page. Each chip covers several raw statuses. */
const STATUS_GROUPS: Record<
  string,
  {
    label: string;
    tone: "amber" | "brand" | "green" | "red";
    statuses: string[];
  }
> = {
  new: {
    label: "New / pending",
    tone: "amber",
    statuses: ["submitted", "pending", "awaiting_information", "reviewing"],
  },
  progress: {
    label: "In progress",
    tone: "brand",
    statuses: [
      "in_progress",
      "quoted",
      "awaiting_payment",
      "awaiting_customer_feedback",
    ],
  },
  completed: { label: "Completed", tone: "green", statuses: ["completed"] },
  cancelled: { label: "Cancelled", tone: "red", statuses: ["cancelled"] },
  confirm_payment: {
    label: "Confirm payment",
    tone: "amber",
    statuses: ["confirm_payment"],
  },
};

function QuoteEmailDocument({
  data,
  elementRef,
}: {
  data: any;
  elementRef: React.Ref<HTMLDivElement>;
}) {
  const fullPayment = data.paymentPlan === "full";
  const fullyPaid = fullPayment
    ? data.finalPaymentPaid
    : data.initialPaymentPaid && data.finalPaymentPaid;
  const projectRows = [
    ["Website development", "", money(data.developmentAmount, data.currency)],
    ...(data.hostingName
      ? [
          [
            "Hosting add-on",
            data.hostingName,
            money(data.hostingAmount, data.currency),
          ],
        ]
      : []),
    ...(data.domainName
      ? [
          [
            "Domain add-on",
            `${data.domainName}${data.domainPlanName ? ` (${data.domainPlanName})` : ""}`,
            money(data.domainAmount, data.currency),
          ],
        ]
      : []),
  ];
  const intro = fullyPaid
    ? `Hi ${data.name}, payment for ${data.projectName} (${data.reference}) has been received in full. Thank you.`
    : fullPayment
      ? `Hi ${data.name}, here is the price breakdown for ${data.projectName} (${data.reference}). This quote is payable in one full payment.`
      : data.finalOnly
        ? `Hi ${data.name}, your initial payment for ${data.projectName} (${data.reference}) has been received. The breakdown below shows the remaining balance due before handover.`
        : `Hi ${data.name}, here is the price breakdown for ${data.projectName} (${data.reference}). The initial payment is due now to start the project. The final balance is due before handover.`;
  const buttons = fullPayment
    ? data.finalPaymentPaid
      ? []
      : [{ label: "Pay in full", url: data.finalUrl }]
    : [
        ...(!data.initialPaymentPaid
          ? [{ label: "Pay initial payment", url: data.depositUrl }]
          : []),
        ...(!data.finalPaymentPaid
          ? [{ label: "Pay final balance", url: data.finalUrl }]
          : []),
      ];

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
              opacity: 0.12,
              filter: "grayscale(1) invert(0.25)",
              transform: "translate(-50%, -50%)",
              pointerEvents: "none",
            }}
          />
        )}
        <div style={{ position: "relative", zIndex: 1 }}>
          <div style={{ marginBottom: 20, fontSize: 18, fontWeight: 700 }}>
            {data.siteName || "Padisite"}
          </div>
          <h1 style={{ margin: "0 0 12px", fontSize: 20, lineHeight: 1.3 }}>
            {data.priceChanged
              ? "Your payment quote has been updated"
              : "Your custom website quote"}
          </h1>
          <p style={{ margin: "0 0 24px", fontSize: 14, lineHeight: 1.6 }}>
            {intro}
          </p>
          <section style={{ marginTop: 20 }}>
            <h2
              style={{
                margin: "0 0 10px",
                fontSize: 12,
                letterSpacing: 0,
                textTransform: "uppercase",
                color: "#687774",
              }}
            >
              Project breakdown
            </h2>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: 14,
              }}
            >
              <tbody>
                {projectRows.map(([label, detail, amount], index) => (
                  <tr key={`${label}-${index}`}>
                    <td
                      style={{
                        width: "36%",
                        padding: "9px 0",
                        borderBottom: "1px solid #E7ECEA",
                        color: "#687774",
                        verticalAlign: "top",
                      }}
                    >
                      {label}
                    </td>
                    <td
                      style={{
                        padding: "9px 12px",
                        borderBottom: "1px solid #E7ECEA",
                        color: "#12201F",
                        fontWeight: 600,
                        verticalAlign: "top",
                      }}
                    >
                      {detail}
                    </td>
                    <td
                      style={{
                        padding: "9px 0",
                        borderBottom: "1px solid #E7ECEA",
                        color: "#12201F",
                        fontWeight: 700,
                        textAlign: "right",
                        whiteSpace: "nowrap",
                        verticalAlign: "top",
                      }}
                    >
                      {amount}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td
                    style={{
                      padding: "14px 10px",
                      background: "#E8F4F2",
                      color: "#0A524C",
                      fontWeight: 700,
                    }}
                  >
                    Project total
                  </td>
                  <td style={{ padding: "14px 10px", background: "#E8F4F2" }} />
                  <td
                    style={{
                      padding: "14px 10px",
                      background: "#E8F4F2",
                      color: "#0A524C",
                      fontWeight: 800,
                      textAlign: "right",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {money(data.quoteTotal, data.currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </section>

          <section style={{ marginTop: 24 }}>
            <h2
              style={{
                margin: "0 0 10px",
                fontSize: 12,
                letterSpacing: 0,
                textTransform: "uppercase",
                color: "#687774",
              }}
            >
              Payment schedule
            </h2>
            <table
              style={{
                width: "100%",
                borderCollapse: "separate",
                borderSpacing: "8px 0",
                marginLeft: -8,
                marginRight: -8,
                tableLayout: "fixed",
                fontSize: 14,
              }}
            >
              <tbody>
                <tr>
                  {!fullPayment && (
                    <td
                      style={{
                        width: "50%",
                        padding: 14,
                        border: "1px solid #DDE3E1",
                        borderRadius: 8,
                        verticalAlign: "top",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                          color: "#687774",
                          fontSize: 13,
                        }}
                      >
                        <span>Initial payment</span>
                        <span
                          style={{
                            padding: "3px 7px",
                            borderRadius: 999,
                            background: data.initialPaymentPaid
                              ? "#DCF1E6"
                              : "#FFF1CF",
                            color: data.initialPaymentPaid
                              ? "#167451"
                              : "#8A5A12",
                            fontSize: 12,
                            fontWeight: 700,
                          }}
                        >
                          {data.initialPaymentPaid ? "Paid" : "Due"}
                        </span>
                      </div>
                      <div
                        style={{
                          marginTop: 7,
                          color: "#12201F",
                          fontWeight: 800,
                          fontSize: 16,
                        }}
                      >
                        {money(data.depositAmount, data.currency)}
                      </div>
                      {data.depositMode === "percent" && (
                        <div
                          style={{
                            marginTop: 5,
                            color: "#687774",
                            fontSize: 12,
                          }}
                        >
                          {data.depositPercent}% of project total
                        </div>
                      )}
                    </td>
                  )}
                  <td
                    style={{
                      width: fullPayment ? "100%" : "50%",
                      padding: 14,
                      border: "1px solid #DDE3E1",
                      borderRadius: 8,
                      verticalAlign: "top",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        color: "#687774",
                        fontSize: 13,
                      }}
                    >
                      <span>
                        {fullPayment ? "Full payment" : "Final payment"}
                      </span>
                      <span
                        style={{
                          padding: "3px 7px",
                          borderRadius: 999,
                          background: data.finalPaymentPaid
                            ? "#DCF1E6"
                            : "#FFF1CF",
                          color: data.finalPaymentPaid ? "#167451" : "#8A5A12",
                          fontSize: 12,
                          fontWeight: 700,
                        }}
                      >
                        {data.finalPaymentPaid ? "Paid" : "Due"}
                      </span>
                    </div>
                    <div
                      style={{
                        marginTop: 7,
                        color: "#12201F",
                        fontWeight: 800,
                        fontSize: 16,
                      }}
                    >
                      {money(
                        fullPayment ? data.quoteTotal : data.finalAmount,
                        data.currency,
                      )}
                    </div>
                    {!fullPayment && (
                      <div
                        style={{ marginTop: 5, color: "#687774", fontSize: 12 }}
                      >
                        Balance plus add-ons
                      </div>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
          <div style={{ marginTop: 16 }}>
            {buttons.map((button, index) => (
              <a
                key={button.label}
                href={button.url || undefined}
                style={{
                  display: "inline-block",
                  marginRight: index === 0 && buttons.length > 1 ? 8 : 0,
                  marginBottom: 8,
                  padding: "12px 20px",
                  border: index > 0 ? "1px solid #0E6B63" : "1px solid #0E6B63",
                  borderRadius: 8,
                  background:
                    index > 0 && buttons.length > 1 ? "#fff" : "#0E6B63",
                  color: index > 0 && buttons.length > 1 ? "#0E6B63" : "#fff",
                  fontSize: 14,
                  fontWeight: 600,
                  textDecoration: "none",
                }}
              >
                {button.label}
              </a>
            ))}
          </div>
          <div
            style={{
              marginTop: 24,
              paddingTop: 12,
              borderTop: buttons.length > 0 ? "1px solid #E7ECEA" : "none",
              color: "#687774",
              fontSize: 12,
              textAlign: "center",
            }}
          >
            {data.siteAddress}
          </div>
        </div>
      </article>
    </div>
  );
}

function MarketplacePurchaseDocument({
  data,
  elementRef,
}: {
  data: any;
  elementRef: React.Ref<HTMLDivElement>;
}) {
  const fullPayment = !data.split;
  const buttons = data.links;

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
              opacity: 0.12,
              filter: "grayscale(1) invert(0.25)",
              transform: "translate(-50%, -50%)",
              pointerEvents: "none",
            }}
          />
        )}
        <div style={{ position: "relative", zIndex: 1 }}>
          <div style={{ marginBottom: 20, fontSize: 18, fontWeight: 700 }}>
            {data.siteName || "Padisite"}
          </div>
          <h1 style={{ margin: "0 0 12px", fontSize: 20, lineHeight: 1.3 }}>
            Marketplace purchase
          </h1>
          <p style={{ margin: "0 0 24px", fontSize: 14, lineHeight: 1.6 }}>
            Hi {data.customerName}, here is the price breakdown for{" "}
            {data.projectName} ({data.reference}).
          </p>
          <div style={{ marginBottom: 20, color: "#687774", fontSize: 13 }}>
            {data.email}
          </div>
          <section style={{ marginTop: 20 }}>
            <h2
              style={{
                margin: "0 0 10px",
                fontSize: 12,
                letterSpacing: 0,
                textTransform: "uppercase",
                color: "#687774",
              }}
            >
              Project breakdown
            </h2>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: 14,
              }}
            >
              <tbody>
                {data.items.map((item: any) => (
                  <Fragment key={`item-fragment-${item.id}`}>
                    <tr>
                      <td
                        style={{
                          width: "70%",
                          padding: "9px 0",
                          borderBottom: "1px solid #E7ECEA",
                          color: "#12201F",
                          fontWeight: 700,
                          verticalAlign: "top",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                          }}
                        >
                          {item.thumbnail && (
                            <img
                              src={item.thumbnail}
                              alt=""
                              style={{
                                width: 52,
                                height: 36,
                                borderRadius: 5,
                                objectFit: "cover",
                                flexShrink: 0,
                              }}
                            />
                          )}
                          {item.template_url ? (
                            <a
                              href={`${window.location.origin}${item.template_url}`}
                              style={{
                                color: "#0E6B63",
                                textDecoration: "none",
                              }}
                            >
                              {item.template_name}
                            </a>
                          ) : (
                            item.template_name
                          )}
                        </div>
                      </td>
                      <td
                        style={{
                          padding: "9px 0",
                          borderBottom: "1px solid #E7ECEA",
                          color: "#12201F",
                          fontWeight: 700,
                          textAlign: "right",
                          whiteSpace: "nowrap",
                          verticalAlign: "top",
                        }}
                      >
                        {money(item.line_total, data.currency)}
                      </td>
                    </tr>
                    {[...(item.services ?? []), item.hosting, item.domain]
                      .filter(Boolean)
                      .map((part: any, index: number) => (
                        <tr key={`part-${item.id}-${index}`}>
                          <td
                            style={{
                              padding: "5px 0",
                              color: "#687774",
                              fontSize: 12,
                            }}
                          >
                            {part.type === "development"
                              ? part.name
                              : item.hosting === part
                                ? `Hosting · ${part.name}`
                                : item.domain === part
                                  ? `Domain · ${part.tld}`
                                  : part.name}
                          </td>
                          <td
                            style={{
                              padding: "5px 0",
                              color: "#687774",
                              fontSize: 12,
                              textAlign: "right",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {money(part.price, data.currency)}
                          </td>
                        </tr>
                      ))}
                    {item.instructions && (
                      <tr>
                        <td
                          colSpan={2}
                          style={{
                            padding: "5px 0 9px",
                            color: "#687774",
                            fontSize: 12,
                            whiteSpace: "pre-wrap",
                          }}
                        >
                          {item.instructions}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
                {data.discount > 0 && (
                  <tr>
                    <td style={{ padding: "7px 0", color: "#687774" }}>
                      Discount{data.coupon ? ` · ${data.coupon}` : ""}
                    </td>
                    <td
                      style={{
                        padding: "7px 0",
                        textAlign: "right",
                        whiteSpace: "nowrap",
                      }}
                    >
                      −{money(data.discount, data.currency)}
                    </td>
                  </tr>
                )}
                {data.tax > 0 && (
                  <tr>
                    <td style={{ padding: "7px 0", color: "#687774" }}>Tax</td>
                    <td
                      style={{
                        padding: "7px 0",
                        textAlign: "right",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {money(data.tax, data.currency)}
                    </td>
                  </tr>
                )}
                <tr>
                  <td
                    style={{
                      padding: "14px 10px",
                      background: "#E8F4F2",
                      color: "#0A524C",
                      fontWeight: 700,
                    }}
                  >
                    Project total
                  </td>
                  <td
                    style={{
                      padding: "14px 10px",
                      background: "#E8F4F2",
                      color: "#0A524C",
                      fontWeight: 800,
                      textAlign: "right",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {money(data.total, data.currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
          <section style={{ marginTop: 24 }}>
            <h2
              style={{
                margin: "0 0 10px",
                fontSize: 12,
                textTransform: "uppercase",
                color: "#687774",
              }}
            >
              Payment schedule
            </h2>
            <table
              style={{
                width: "100%",
                borderCollapse: "separate",
                borderSpacing: "8px 0",
                marginLeft: -8,
                marginRight: -8,
                tableLayout: "fixed",
                fontSize: 14,
              }}
            >
              <tbody>
                <tr>
                  {data.split && (
                    <td
                      style={{
                        width: "50%",
                        padding: 14,
                        border: "1px solid #DDE3E1",
                        borderRadius: 8,
                        verticalAlign: "top",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                          color: "#687774",
                          fontSize: 13,
                        }}
                      >
                        <span>Initial payment</span>
                        <span
                          style={{
                            padding: "3px 7px",
                            borderRadius: 999,
                            background: data.initialPaid
                              ? "#DCF1E6"
                              : "#FFF1CF",
                            color: data.initialPaid ? "#167451" : "#8A5A12",
                            fontSize: 12,
                            fontWeight: 700,
                          }}
                        >
                          {data.initialPaid ? "Paid" : "Due"}
                        </span>
                      </div>
                      <div
                        style={{
                          marginTop: 7,
                          color: "#12201F",
                          fontWeight: 800,
                          fontSize: 16,
                        }}
                      >
                        {money(data.initialAmount, data.currency)}
                      </div>
                    </td>
                  )}
                  <td
                    style={{
                      width: data.split ? "50%" : "100%",
                      padding: 14,
                      border: "1px solid #DDE3E1",
                      borderRadius: 8,
                      verticalAlign: "top",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        color: "#687774",
                        fontSize: 13,
                      }}
                    >
                      <span>
                        {data.split ? "Final payment" : "Full payment"}
                      </span>
                      <span
                        style={{
                          padding: "3px 7px",
                          borderRadius: 999,
                          background: data.finalPaid ? "#DCF1E6" : "#FFF1CF",
                          color: data.finalPaid ? "#167451" : "#8A5A12",
                          fontSize: 12,
                          fontWeight: 700,
                        }}
                      >
                        {data.finalPaid ? "Paid" : "Due"}
                      </span>
                    </div>
                    <div
                      style={{
                        marginTop: 7,
                        color: "#12201F",
                        fontWeight: 800,
                        fontSize: 16,
                      }}
                    >
                      {money(
                        fullPayment ? data.total : data.finalAmount,
                        data.currency,
                      )}
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
            <div style={{ marginTop: 12, color: "#687774", fontSize: 12 }}>
              Paid: {money(data.paid, data.currency)} · Balance due:{" "}
              {money(data.balance, data.currency)}
            </div>
          </section>
          {buttons.length > 0 && (
            <div style={{ marginTop: 16 }}>
              {buttons.map((button: any, index: number) => (
                <a
                  key={button.label}
                  href={button.url}
                  style={{
                    display: "inline-block",
                    marginRight: index === 0 && buttons.length > 1 ? 8 : 0,
                    marginBottom: 8,
                    padding: "12px 20px",
                    border: "1px solid #0E6B63",
                    borderRadius: 8,
                    background:
                      index > 0 && buttons.length > 1 ? "#fff" : "#0E6B63",
                    color: index > 0 && buttons.length > 1 ? "#0E6B63" : "#fff",
                    fontSize: 14,
                    fontWeight: 600,
                    textDecoration: "none",
                  }}
                >
                  {button.label}
                </a>
              ))}
            </div>
          )}
          <div
            style={{
              marginTop: 24,
              paddingTop: 12,
              borderTop: "1px solid #E7ECEA",
              color: "#687774",
              fontSize: 12,
              textAlign: "center",
            }}
          >
            {data.siteAddress}
          </div>
        </div>
      </article>
    </div>
  );
}

function blobToBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function CustomRequestPage({
  request: r,
  payments = [],
  items = [],
  refunds,
  refundSummary,
  reload,
}: {
  request: any;
  payments?: any[];
  items?: any[];
  refunds?: any[];
  refundSummary?: { paid: number; refunded: number; refundable: number };
  reload: () => void;
}) {
  const toast = useToast();
  const settings = useSettings();
  const quoteEmailRef = useRef<HTMLDivElement>(null);
  const marketplaceDocumentRef = useRef<HTMLDivElement>(null);
  const [sentQuoteDocument, setSentQuoteDocument] = useState<any>(null);
  const [documentBusy, setDocumentBusy] = useState("");
  const [marketplaceLinks, setMarketplaceLinks] = useState<{
    depositUrl: string;
    finalUrl: string;
  } | null>(null);
  const [marketplaceLinksBusy, setMarketplaceLinksBusy] = useState(false);
  const marketplacePaid = payments
    .filter((payment: any) => payment.status === "confirmed")
    .reduce(
      (total: number, payment: any) =>
        total + Number(payment.amount_expected ?? 0),
      0,
    );
  const marketplaceBalance = Math.max(0, Number(r.total) - marketplacePaid);
  const marketplaceInitialAmount = Number(
    r.deposit_amount ??
      payments.find((payment: any) => payment.payment_stage === "initial")
        ?.amount_expected ??
      0,
  );
  const marketplaceFinalAmount = Number(
    r.final_amount ??
      (r.payment_plan === "split"
        ? Math.max(0, Number(r.total) - marketplaceInitialAmount)
        : r.total),
  );
  const marketplacePayable =
    marketplaceBalance > 0 &&
    !["cancelled", "completed", "refunded"].includes(r.status);
  const legacyDevelopmentAmount =
    Number(r.deposit_amount ?? 0) + Number(r.final_amount ?? 0);
  const [developmentCost, setDevelopmentCost] = useState(
    String((r.development_amount ?? legacyDevelopmentAmount) / 100),
  );
  const [paymentPlan, setPaymentPlan] = useState<"split" | "full">(
    r.payment_plan === "full" ? "full" : "split",
  );
  const [depositMode, setDepositMode] = useState<"fixed" | "percent">(
    r.deposit_mode === "percent" ? "percent" : "fixed",
  );
  const [initialPaymentValue, setInitialPaymentValue] = useState(
    r.deposit_mode === "percent" && r.deposit_percent != null
      ? String(r.deposit_percent)
      : String((r.deposit_amount ?? 0) / 100),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [paymentBusy, setPaymentBusy] = useState<number | null>(null);
  const [paymentDecisionConfirm, setPaymentDecisionConfirm] = useState<{
    paymentId: number;
    status: "confirmed" | "failed";
  } | null>(null);
  const hostingPlans = useFetch<any>("/admin/hosting-plans");
  const domainPlans = useFetch<any>("/admin/domain-plans");
  const [hostingPlanId, setHostingPlanId] = useState(
    r.hosting_plan_id ? String(r.hosting_plan_id) : "",
  );
  const [domainPlanId, setDomainPlanId] = useState(
    r.domain_plan_id ? String(r.domain_plan_id) : "",
  );
  const [domainName, setDomainName] = useState(r.domain_name ?? "");
  const savedHostingPlanId = r.hosting_plan_id ? String(r.hosting_plan_id) : "";
  const savedDomainPlanId = r.domain_plan_id ? String(r.domain_plan_id) : "";
  const [draftProjectName, setDraftProjectName] = useState(
    r.project_name ?? "",
  );
  const [customerAccessInfo, setCustomerAccessInfo] = useState(
    r.customer_access_info ?? "",
  );
  const [projectNameConfirm, setProjectNameConfirm] = useState(false);
  const [pendingProjectStatus, setPendingProjectStatus] = useState("");
  const [reopenConfirm, setReopenConfirm] = useState(false);
  const [quoteNeedsNewLinks, setQuoteNeedsNewLinks] = useState(false);
  const [quoteConfirm, setQuoteConfirm] = useState(false);
  const [saveQuoteConfirm, setSaveQuoteConfirm] = useState(false);
  const [depositPaymentUrl, setDepositPaymentUrl] = useState(
    r.deposit_url ?? "",
  );
  const [finalPaymentUrl, setFinalPaymentUrl] = useState(
    r.final_url ?? r.payment_url ?? "",
  );
  const updatePayment = async (
    paymentId: number,
    decision: "confirmed" | "failed",
  ) => {
    setPaymentBusy(paymentId);
    try {
      await api(
        `/admin/development-requests/${r.id}/payments/${paymentId}/decision`,
        {
          method: "POST",
          body: { status: decision },
        },
      );
      toast(
        "success",
        decision === "confirmed" ? "Payment approved" : "Payment rejected",
      );
      reload();
    } catch (cause) {
      toast("error", (cause as ApiError).message);
    } finally {
      setPaymentBusy(null);
    }
  };
  const createMarketplaceLinks = async () => {
    setMarketplaceLinksBusy(true);
    try {
      const links = await api<{ depositUrl: string; finalUrl: string }>(
        `/admin/development-requests/${r.id}/payment-links`,
        {
          method: "POST",
          body: {
            quoteRevision: Number(r.quote_revision ?? 0),
            paymentPlan: r.payment_plan === "split" ? "split" : "full",
            finalOnly: Boolean(
              r.initial_payment_confirmed || r.full_payment_confirmed,
            ),
          },
        },
      );
      setMarketplaceLinks(links);
      toast("success", "Payment links created");
    } catch (cause) {
      toast("error", (cause as ApiError).message);
    } finally {
      setMarketplaceLinksBusy(false);
    }
  };
  const downloadMarketplaceDocument = async () => {
    if (!marketplaceDocumentRef.current) return;
    setDocumentBusy("marketplace-pdf");
    try {
      await downloadElementAsPdf(
        marketplaceDocumentRef.current,
        `purchase-${String(r.reference).toLowerCase()}.pdf`,
      );
      toast("success", "Purchase PDF downloaded");
    } catch (cause) {
      toast(
        "error",
        cause instanceof Error ? cause.message : "Could not download the PDF",
      );
    } finally {
      setDocumentBusy("");
    }
  };
  const downloadMarketplaceImage = async () => {
    if (!marketplaceDocumentRef.current) return;
    setDocumentBusy("marketplace-image");
    try {
      await downloadElementAsPng(
        marketplaceDocumentRef.current,
        `purchase-${String(r.reference).toLowerCase()}.png`,
      );
      toast("success", "Purchase image downloaded");
    } catch (cause) {
      toast(
        "error",
        cause instanceof Error ? cause.message : "Could not download the image",
      );
    } finally {
      setDocumentBusy("");
    }
  };
  useEffect(() => {
    const legacyAmount =
      Number(r.deposit_amount ?? 0) + Number(r.final_amount ?? 0);
    setDevelopmentCost(String((r.development_amount ?? legacyAmount) / 100));
    setPaymentPlan(r.payment_plan === "full" ? "full" : "split");
    setDepositMode(r.deposit_mode === "percent" ? "percent" : "fixed");
    setInitialPaymentValue(
      r.deposit_mode === "percent" && r.deposit_percent != null
        ? String(r.deposit_percent)
        : String((r.deposit_amount ?? 0) / 100),
    );
    setHostingPlanId(r.hosting_plan_id ? String(r.hosting_plan_id) : "");
    setDomainPlanId(r.domain_plan_id ? String(r.domain_plan_id) : "");
    setDomainName(r.domain_name ?? "");
    setDraftProjectName(r.project_name ?? "");
    setDepositPaymentUrl(r.deposit_url ?? "");
    setFinalPaymentUrl(r.final_url ?? r.payment_url ?? "");
    setSentQuoteDocument(null);
    setMarketplaceLinks(null);
  }, [r.updated_at]);
  const checkout = useFetch<any>("/checkout/options");
  const selectedHosting = hostingPlans.data?.items?.find(
    (plan: any) => String(plan.id) === hostingPlanId,
  );
  const selectedDomain = domainPlans.data?.items?.find(
    (plan: any) => String(plan.id) === domainPlanId,
  );
  const hostingMinor = Number(
    hostingPlanId === savedHostingPlanId && r.hosting_amount != null
      ? r.hosting_amount
      : (selectedHosting?.price ?? 0),
  );
  const domainMinor = Number(
    domainPlanId === savedDomainPlanId && r.domain_amount != null
      ? r.domain_amount
      : (selectedDomain?.price ?? 0),
  );
  const developmentMinorPreview =
    Math.round(Number(developmentCost) * 100) || 0;
  const quoteTotalMinor = developmentMinorPreview + hostingMinor + domainMinor;
  const depositMinorPreview =
    paymentPlan === "full"
      ? 0
      : depositMode === "percent"
        ? Math.round((quoteTotalMinor * Number(initialPaymentValue)) / 100) || 0
        : Math.round(Number(initialPaymentValue) * 100) || 0;
  const finalMinorPreview =
    paymentPlan === "full"
      ? quoteTotalMinor
      : Math.max(0, quoteTotalMinor - depositMinorPreview);
  const currency = checkout.data?.currency ?? "USD";
  const finalOnly = r.deposit_payment_status === "paid";
  const initialPaymentPaid = r.deposit_payment_status === "paid";
  const finalPaymentPaid = Boolean(
    r.final_payment_confirmed || r.full_payment_confirmed,
  );
  const allPaymentsMade =
    paymentPlan === "full"
      ? finalPaymentPaid
      : initialPaymentPaid && finalPaymentPaid;
  const canCompleteProject =
    paymentPlan === "full"
      ? Boolean(r.full_payment_confirmed)
      : Boolean(r.final_payment_confirmed);
  const quoteHostingName =
    (hostingPlanId === savedHostingPlanId && r.hosting_name_snapshot) ||
    selectedHosting?.name ||
    "";
  const quoteDomainPlanName =
    (domainPlanId === savedDomainPlanId && r.domain_plan_name_snapshot) ||
    selectedDomain?.tld ||
    "";
  const quoteChanged =
    Number(r.development_amount ?? legacyDevelopmentAmount) !==
      developmentMinorPreview ||
    Number(r.quoted_amount ?? 0) !== quoteTotalMinor ||
    Number(r.deposit_amount ?? 0) !==
      (finalOnly ? Number(r.deposit_amount ?? 0) : depositMinorPreview) ||
    Number(r.final_amount ?? 0) !== finalMinorPreview ||
    String(r.payment_plan ?? "split") !== paymentPlan ||
    String(r.deposit_mode ?? "fixed") !== depositMode ||
    Number(r.deposit_percent ?? 0) !==
      (paymentPlan === "split" && depositMode === "percent"
        ? Number(initialPaymentValue)
        : 0) ||
    String(r.currency ?? "") !== String(currency) ||
    String(r.hosting_plan_id ?? "") !== hostingPlanId ||
    String(r.hosting_name_snapshot ?? "") !== quoteHostingName ||
    Number(r.hosting_amount ?? 0) !== hostingMinor ||
    String(r.domain_plan_id ?? "") !== domainPlanId ||
    String(r.domain_plan_name_snapshot ?? "") !== quoteDomainPlanName ||
    String(r.domain_name ?? "") !== domainName.trim() ||
    Number(r.domain_amount ?? 0) !== domainMinor;
  const quoteLocked =
    r.status === "completed" ||
    r.deposit_payment_status === "paid" ||
    r.final_payment_status === "paid";
  const hasRequiredLinks =
    !!finalPaymentUrl &&
    (paymentPlan === "full" || finalOnly || !!depositPaymentUrl);
  const needsNewLinks =
    quoteChanged ||
    quoteNeedsNewLinks ||
    (paymentPlan === "full"
      ? !finalPaymentUrl
      : !finalPaymentUrl || !depositPaymentUrl);
  const quoteDocument = sentQuoteDocument ?? {
    siteName: settings.site_name || "Padisite",
    logoPath: settings.logo_path || settings.logo_dark_path || "",
    siteAddress: window.location.origin,
    name: r.name,
    reference: r.reference,
    projectName: r.project_name,
    currency,
    paymentPlan,
    depositMode,
    depositPercent:
      depositMode === "percent" ? Number(initialPaymentValue) : null,
    developmentAmount: developmentMinorPreview,
    depositAmount:
      paymentPlan === "full"
        ? 0
        : finalOnly
          ? Number(r.deposit_amount ?? depositMinorPreview)
          : depositMinorPreview,
    finalAmount: finalMinorPreview,
    hostingName:
      (hostingPlanId === savedHostingPlanId && r.hosting_name_snapshot) ||
      selectedHosting?.name ||
      "",
    domainName: domainName.trim(),
    domainPlanName:
      (domainPlanId === savedDomainPlanId && r.domain_plan_name_snapshot) ||
      selectedDomain?.tld ||
      "",
    hostingAmount: hostingMinor,
    domainAmount: domainMinor,
    finalOnly,
    initialPaymentPaid,
    finalPaymentPaid,
    quoteTotal: quoteTotalMinor,
    priceChanged: false,
    depositUrl: depositPaymentUrl,
    finalUrl: finalPaymentUrl,
  };
  const marketplaceDocument = {
    siteName: settings.site_name || "Padisite",
    logoPath: settings.logo_path || settings.logo_dark_path || "",
    siteAddress: window.location.origin,
    reference: r.reference,
    projectName: r.project_name,
    customerName: r.name,
    email: r.email,
    currency: r.currency,
    items,
    subtotal: r.subtotal,
    discount: r.discount_total,
    coupon: r.coupon_code,
    tax: r.tax_total,
    total: r.total,
    split: r.payment_plan === "split",
    initialAmount: marketplaceInitialAmount,
    finalAmount: marketplaceFinalAmount,
    initialPaid: Boolean(r.initial_payment_confirmed),
    finalPaid: Boolean(r.final_payment_confirmed || r.full_payment_confirmed),
    paid: marketplacePaid,
    balance: marketplaceBalance,
    links: [
      marketplaceLinks?.depositUrl &&
      !r.initial_payment_confirmed &&
      r.payment_plan === "split"
        ? {
            label: "Pay initial payment",
            url: marketplaceLinks.depositUrl,
          }
        : null,
      marketplaceLinks?.finalUrl &&
      (r.payment_plan !== "split" || !r.final_payment_confirmed)
        ? {
            label:
              r.payment_plan === "split" ? "Pay final payment" : "Pay in full",
            url: marketplaceLinks.finalUrl,
          }
        : null,
    ].filter(Boolean),
  };
  const patch = async (body: any) => {
    if (r.status === "completed" && body.action !== "reopen") {
      setError("Completed projects cannot be edited.");
      return false;
    }
    setBusy(true);
    setError("");
    try {
      await api(`/admin/development-requests/${r.id}`, {
        method: "PATCH",
        body,
      });
      if (body.action) {
        setDepositPaymentUrl("");
        setFinalPaymentUrl("");
      }
      toast(
        "success",
        body.action === "reopen" ? "Project reopened" : "Request updated",
      );
      reload();
      return true;
    } catch (error) {
      setError((error as ApiError).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveQuote = async (sendToCustomer = true) => {
    const developmentMinor = Math.round(Number(developmentCost) * 100);
    const fullPayment = paymentPlan === "full";
    const depositMinor = fullPayment
      ? 0
      : finalOnly
        ? Number(r.deposit_amount ?? depositMinorPreview)
        : depositMinorPreview;
    const finalMinor = finalMinorPreview;
    const depositPercent =
      !fullPayment && depositMode === "percent"
        ? Number(initialPaymentValue)
        : null;
    const priceChanged = quoteChanged;
    const quoteRevision =
      Number(r.quote_revision ?? 0) + (priceChanged ? 1 : 0);
    if (!Number.isSafeInteger(developmentMinor) || developmentMinor < 1) {
      setError("Enter a website development cost greater than zero.");
      return;
    }
    if (
      !fullPayment &&
      !finalOnly &&
      depositMode === "percent" &&
      (!Number.isInteger(Number(initialPaymentValue)) ||
        Number(initialPaymentValue) < 1 ||
        Number(initialPaymentValue) > 99)
    ) {
      setError("Enter an initial payment percentage from 1 to 99.");
      return;
    }
    if (
      !fullPayment &&
      !finalOnly &&
      (!Number.isSafeInteger(depositMinor) ||
        depositMinor < 1 ||
        depositMinor >= quoteTotalMinor)
    ) {
      setError(
        "The initial payment must be greater than zero and less than the project total.",
      );
      return;
    }
    if (!Number.isSafeInteger(finalMinor) || finalMinor < 1) {
      setError("Enter a final payment greater than zero.");
      return;
    }
    if (!quoteChanged && !needsNewLinks && !hasRequiredLinks) {
      setError(
        "No quote details have changed and no existing payment links are available. Change the quote before creating links.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const hostingName = quoteHostingName;
      const domainPlanName = quoteDomainPlanName;
      let depositUrl = depositPaymentUrl;
      let finalUrl = finalPaymentUrl;
      let quotePdfBase64: string | undefined;
      if (needsNewLinks) {
        setQuoteNeedsNewLinks(false);
        const links = await api<{ depositUrl: string; finalUrl: string }>(
          `/admin/development-requests/${r.id}/payment-links`,
          { method: "POST", body: { quoteRevision, paymentPlan, finalOnly } },
        );
        depositUrl = links.depositUrl;
        finalUrl = links.finalUrl;
      }
      const quoteDocumentData = {
        siteName: settings.site_name || "Padisite",
        logoPath: settings.logo_path || settings.logo_dark_path || "",
        siteAddress: window.location.origin,
        name: r.name,
        reference: r.reference,
        projectName: r.project_name,
        currency,
        developmentAmount: developmentMinor,
        paymentPlan,
        depositMode,
        depositPercent,
        depositAmount: finalOnly
          ? Number(r.deposit_amount ?? depositMinor)
          : depositMinor,
        finalAmount: finalMinor,
        hostingName,
        domainName: domainName.trim(),
        domainPlanName,
        hostingAmount: hostingMinor,
        domainAmount: domainMinor,
        finalOnly,
        initialPaymentPaid,
        finalPaymentPaid,
        quoteTotal: quoteTotalMinor,
        priceChanged,
        depositUrl,
        finalUrl,
      };
      flushSync(() => {
        setDepositPaymentUrl(depositUrl);
        setFinalPaymentUrl(finalUrl);
        setSentQuoteDocument(quoteDocumentData);
      });
      if (!quoteEmailRef.current)
        throw new Error("Could not prepare the quote email document.");
      quotePdfBase64 = await blobToBase64(
        await elementToPdfBlob(quoteEmailRef.current),
      );
      const result = await api<any>(
        `/admin/development-requests/${r.id}/quote`,
        {
          method: "POST",
          body: {
            depositAmount: finalOnly
              ? Number(r.deposit_amount ?? 0)
              : depositMinor,
            finalAmount: finalMinor,
            developmentAmount: developmentMinor,
            quoteRevision,
            paymentPlan,
            depositMode,
            depositPercent,
            currency,
            depositUrl,
            finalUrl,
            hostingName,
            domainName: domainName.trim(),
            hostingPlanId: hostingPlanId ? Number(hostingPlanId) : null,
            domainPlanId: domainPlanId ? Number(domainPlanId) : null,
            domainPlanName,
            hostingAmount: hostingMinor,
            domainAmount: domainMinor,
            finalOnly,
            quoteTotal: quoteTotalMinor,
            priceChanged,
            sendEmail: sendToCustomer,
            ...(quotePdfBase64 ? { quotePdfBase64 } : {}),
          },
        },
      );
      toast(
        "success",
        sendToCustomer
          ? result.emailSent
            ? "Quote emailed and payment link sent"
            : "Quote created; copy the payment link"
          : "Quote saved with fresh payment links. Download the PDF to send it manually.",
      );
      reload();
    } catch (error) {
      setError((error as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  const downloadQuoteDocument = async (format: "pdf" | "png") => {
    if (!quoteEmailRef.current) return;
    setDocumentBusy(format);
    try {
      const base = `custom-quote-${r.reference.toLowerCase()}`;
      if (format === "pdf")
        await downloadElementAsPdf(quoteEmailRef.current, `${base}.pdf`);
      else await downloadElementAsPng(quoteEmailRef.current, `${base}.png`);
      toast("success", `Quote ${format.toUpperCase()} downloaded`);
    } catch (error) {
      toast(
        "error",
        error instanceof Error ? error.message : "Could not export the quote",
      );
    } finally {
      setDocumentBusy("");
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 py-5 sm:py-7">
      <Link
        to="/admin/requests"
        className="inline-flex min-h-10 items-center gap-2 rounded-full border border-line bg-surface px-4 text-sm font-semibold text-mute transition hover:border-brand/30 hover:text-brand"
      >
        <I.IconArrowLeft size={16} /> All requests
      </Link>
      <div className="space-y-6">
        <header className="overflow-hidden rounded-2xl border border-line/70 bg-surface shadow-card">
          <div className="p-5 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <SourceBadge
                    source={r.source === "custom" ? "custom" : "website"}
                  />
                  <CopyReference
                    reference={r.reference}
                    className="rounded-full bg-paper px-3 py-1 text-xs font-bold tracking-wide text-brand"
                  />
                </div>
                <h1 className="mt-3 break-words font-display text-2xl font-extrabold leading-tight sm:text-3xl">
                  {r.project_name}
                </h1>
                <p className="mt-2 text-sm text-mute">
                  {r.project_type}
                  {r.updated_at
                    ? ` · Updated ${fmtDateTime(r.updated_at)}`
                    : ""}
                </p>
              </div>
              <Badge>{customRequestStatusLabel(r.status)}</Badge>
            </div>

            <div className="mt-6 grid gap-3 border-t border-line/70 pt-5 sm:grid-cols-2 xl:grid-cols-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-mute">
                  Customer
                </p>
                <p className="mt-1 truncate text-sm font-bold">{r.name}</p>
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-mute">
                  Email
                </p>
                <a
                  href={`mailto:${r.email}`}
                  className="mt-1 block truncate text-sm font-semibold text-brand hover:underline"
                >
                  {r.email}
                </a>
              </div>
              {r.phone && (
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-mute">
                    Phone
                  </p>
                  <a
                    href={`tel:${r.phone}`}
                    className="mt-1 block truncate text-sm font-semibold text-brand hover:underline"
                  >
                    {r.phone}
                  </a>
                </div>
              )}
            </div>

            {(r.hosting_subscription_id || r.domain_subscription_id) && (
              <div className="mt-5 flex flex-wrap gap-2">
                {r.hosting_subscription_id && (
                  <Link
                    to={`/admin/hosting?subscription=${r.hosting_subscription_id}`}
                    className="inline-flex min-h-9 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-xs font-semibold text-brand transition hover:border-brand/30 hover:bg-brand-soft"
                  >
                    <I.IconServer size={14} /> View hosting
                  </Link>
                )}
                {r.domain_subscription_id && (
                  <Link
                    to={`/admin/domains?subscription=${r.domain_subscription_id}`}
                    className="inline-flex min-h-9 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-xs font-semibold text-brand transition hover:border-brand/30 hover:bg-brand-soft"
                  >
                    <I.IconGlobe size={14} /> View domain
                  </Link>
                )}
              </div>
            )}
          </div>
        </header>
        {error && <Alert>{error}</Alert>}

        {items.length > 0 && (
          <section className="rounded-2xl border border-line/70 bg-surface p-4 shadow-sm sm:p-5">
            <div>
              <h2 className="font-display text-lg font-bold">
                Purchased websites and add-ons
              </h2>
              <p className="mt-0.5 text-sm text-mute">
                Marketplace selections and their original prices
              </p>
            </div>
            <div className="mt-4 divide-y divide-line">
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
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        {item.template_url ? (
                          <Link
                            to={item.template_url}
                            className="font-semibold text-brand hover:underline"
                          >
                            {item.template_name}
                          </Link>
                        ) : (
                          <h3 className="font-semibold">
                            {item.template_name}
                          </h3>
                        )}
                        {item.instructions && (
                          <p className="mt-1 whitespace-pre-wrap text-xs text-mute">
                            {item.instructions}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 font-semibold">
                        {money(item.line_total, r.currency)}
                      </span>
                    </div>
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
                            <dd>{money(service.price, r.currency)}</dd>
                          </div>
                        ))}
                        {item.hosting && (
                          <div className="flex justify-between gap-3">
                            <dt className="text-mute">
                              Hosting · {item.hosting.name}
                            </dt>
                            <dd>{money(item.hosting.price, r.currency)}</dd>
                          </div>
                        )}
                        {item.domain && (
                          <div className="flex justify-between gap-3">
                            <dt className="text-mute">
                              Domain · {item.domain.tld}
                            </dt>
                            <dd>{money(item.domain.price, r.currency)}</dd>
                          </div>
                        )}
                      </dl>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          {/* LEFT: the brief */}
          <div className="space-y-4">
            <section className="rounded-2xl border border-line/70 bg-surface p-4 shadow-sm sm:p-5">
              <div>
                <h2 className="font-display text-lg font-bold">
                  Project brief
                </h2>
                <p className="mt-0.5 text-sm text-mute">
                  Request scope and customer requirements
                </p>
              </div>
              <dl className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {[
                  ["Type", r.project_type],
                  ["Budget", r.budget || "Not provided"],
                  ["Timeline", r.timeline || "Not provided"],
                ].map(([title, value]) => (
                  <div
                    key={title}
                    className="min-w-0 rounded-xl bg-paper/70 p-3"
                  >
                    <dt className="text-xs font-semibold text-mute">{title}</dt>
                    <dd className="mt-1 break-words text-sm font-semibold">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="mt-4 rounded-xl border border-line/70 bg-paper/40 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-mute">
                  Description
                </p>
                <p className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap text-sm leading-6">
                  {r.description || "No project description provided."}
                </p>
              </div>
              {r.reference_urls && (
                <div className="mt-3 rounded-xl border border-line/70 p-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-mute">
                    Reference links
                  </p>
                  <p className="mt-1 break-all text-sm text-brand">
                    {r.reference_urls}
                  </p>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-line/70 bg-surface p-4 shadow-sm sm:p-5">
              <div>
                <h2 className="font-display text-lg font-bold">
                  Project details
                </h2>
                <p className="mt-0.5 text-sm text-mute">
                  Update the project name and workflow status
                </p>
              </div>
              <div className="mt-3 flex items-end gap-2">
                <Input
                  label="Project name"
                  className="min-w-0 flex-1"
                  value={draftProjectName}
                  maxLength={150}
                  disabled={r.status === "completed"}
                  onChange={(event) => setDraftProjectName(event.target.value)}
                />
                <Button
                  type="button"
                  variant="secondary"
                  loading={busy}
                  disabled={
                    r.status === "completed" ||
                    !draftProjectName.trim() ||
                    draftProjectName.trim() === r.project_name
                  }
                  onClick={() => setProjectNameConfirm(true)}
                >
                  Save
                </Button>
              </div>
              <div className="mt-5 flex flex-wrap items-end justify-between gap-4 border-t border-line pt-4">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-mute">
                    Project status
                  </p>
                  <Badge>{customRequestStatusLabel(r.status)}</Badge>
                </div>
                {r.status !== "cancelled" && (
                  <Select
                    label="Set project status"
                    value={r.status}
                    disabled={busy || r.status === "completed"}
                    onChange={(event) =>
                      setPendingProjectStatus(event.target.value)
                    }
                  >
                    {CUSTOM_REQUEST_STATUSES.map((status) => (
                      <option
                        key={status}
                        value={status}
                        disabled={status === "completed" && !canCompleteProject}
                      >
                        {status === "completed" && !canCompleteProject
                          ? "Completed (full payment required)"
                          : customRequestStatusLabel(status)}
                      </option>
                    ))}
                  </Select>
                )}
                {["cancelled", "completed"].includes(r.status) && (
                  <Button
                    type="button"
                    variant="secondary"
                    loading={busy}
                    onClick={() => setReopenConfirm(true)}
                  >
                    Reopen project
                  </Button>
                )}
              </div>
              <div className="mt-5 border-t border-line pt-4">
                <Textarea
                  label="Customer access details"
                  value={customerAccessInfo}
                  maxLength={6000}
                  rows={5}
                  disabled={busy || r.status === "completed"}
                  onChange={(event) =>
                    setCustomerAccessInfo(event.target.value)
                  }
                />
                <div className="mt-2 flex justify-end">
                  <Button
                    type="button"
                    variant="secondary"
                    loading={busy}
                    disabled={
                      r.status === "completed" ||
                      customerAccessInfo === (r.customer_access_info ?? "")
                    }
                    onClick={() =>
                      patch({ customer_access_info: customerAccessInfo })
                    }
                  >
                    Save
                  </Button>
                </div>
              </div>
            </section>
          </div>

          {/* RIGHT: marketplace purchase summary or custom quote builder */}
          <div className="space-y-4">
            {r.source === "website" ? (
              <section className="space-y-4 rounded-2xl border border-line/70 bg-surface p-4 shadow-sm sm:p-5">
                <div>
                  <h2 className="font-display text-lg font-bold text-brand-dark">
                    Marketplace checkout
                  </h2>
                  <p className="mt-0.5 text-sm text-mute">
                    Website styles, add-ons, and payment schedule
                  </p>
                </div>
                {items.length > 0 && (
                  <div className="divide-y divide-line rounded-lg border border-line">
                    {items.map((item: any) => (
                      <div key={item.id} className="p-3">
                        <div className="flex justify-between gap-3 text-sm font-semibold">
                          <span>{item.template_name}</span>
                          <span>{money(item.line_total, r.currency)}</span>
                        </div>
                        <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                          {item.services?.map((service: any) => (
                            <div
                              key={`${item.id}-${service.type}-${service.name}`}
                              className="flex justify-between gap-2"
                            >
                              <dt className="text-mute">{service.name}</dt>
                              <dd>{money(service.price, r.currency)}</dd>
                            </div>
                          ))}
                          {item.hosting && (
                            <div className="flex justify-between gap-2">
                              <dt className="text-mute">
                                Hosting · {item.hosting.name}
                              </dt>
                              <dd>{money(item.hosting.price, r.currency)}</dd>
                            </div>
                          )}
                          {item.domain && (
                            <div className="flex justify-between gap-2">
                              <dt className="text-mute">
                                Domain · {item.domain.tld}
                              </dt>
                              <dd>{money(item.domain.price, r.currency)}</dd>
                            </div>
                          )}
                        </dl>
                      </div>
                    ))}
                  </div>
                )}
                <dl className="space-y-2 text-sm">
                  {r.discount_total > 0 && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-mute">
                        Discount
                        {r.coupon_code ? ` · ${r.coupon_code}` : ""}
                      </dt>
                      <dd>−{money(r.discount_total, r.currency)}</dd>
                    </div>
                  )}
                  {r.tax_total > 0 && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-mute">Tax</dt>
                      <dd>{money(r.tax_total, r.currency)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3  pt-3 font-semibold">
                    <dt>Checkout total</dt>
                    <dd>{money(r.total, r.currency)}</dd>
                  </div>
                </dl>
                <div className="rounded-lg border border-line bg-paper/60 p-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-mute">
                    Payment schedule
                  </p>
                  {r.payment_plan === "split" ? (
                    <>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span>Initial payment</span>
                        <span className="flex items-center gap-2 font-semibold">
                          {money(marketplaceInitialAmount, r.currency)}
                          <Badge
                            tone={
                              r.initial_payment_confirmed ? "green" : "amber"
                            }
                          >
                            {r.initial_payment_confirmed ? "Paid" : "Due"}
                          </Badge>
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span>Final payment</span>
                        <span className="flex items-center gap-2 font-semibold">
                          {money(marketplaceFinalAmount, r.currency)}
                          <Badge
                            tone={r.final_payment_confirmed ? "green" : "amber"}
                          >
                            {r.final_payment_confirmed ? "Paid" : "Due"}
                          </Badge>
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span>Full payment</span>
                      <span className="flex items-center gap-2 font-semibold">
                        {money(r.total, r.currency)}
                        <Badge
                          tone={r.full_payment_confirmed ? "green" : "amber"}
                        >
                          {r.full_payment_confirmed ? "Paid" : "Due"}
                        </Badge>
                      </span>
                    </div>
                  )}
                  <div className="mt-3 flex justify-between gap-3 border-t border-line pt-2 text-sm font-semibold">
                    <span>Balance due</span>
                    <span>{money(marketplaceBalance, r.currency)}</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {marketplacePayable && (
                    <Button
                      type="button"
                      variant="secondary"
                      loading={marketplaceLinksBusy}
                      onClick={() => void createMarketplaceLinks()}
                    >
                      {marketplaceLinks
                        ? "Refresh payment links"
                        : "Create payment links"}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    loading={documentBusy === "marketplace-pdf"}
                    disabled={!!documentBusy}
                    onClick={() => void downloadMarketplaceDocument()}
                  >
                    Download PDF
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    loading={documentBusy === "marketplace-image"}
                    disabled={!!documentBusy}
                    onClick={() => void downloadMarketplaceImage()}
                  >
                    Download image
                  </Button>
                </div>
                {marketplaceLinks && (
                  <div className="space-y-3 rounded-lg border border-line p-3">
                    {marketplaceLinks.depositUrl &&
                      !r.initial_payment_confirmed && (
                        <>
                          <CopyLinkRow
                            label="Initial payment link"
                            toastLabel="Initial payment"
                            url={marketplaceLinks.depositUrl}
                          />
                          <a
                            href={marketplaceLinks.depositUrl}
                            className="inline-flex min-h-10 items-center rounded-full bg-signal px-5 text-sm font-semibold text-[#12201F]"
                          >
                            Pay initial payment
                          </a>
                        </>
                      )}
                    {marketplaceLinks.finalUrl &&
                      (r.payment_plan !== "split" ||
                        !r.final_payment_confirmed) && (
                        <>
                          <CopyLinkRow
                            label={
                              r.payment_plan === "split"
                                ? "Final payment link"
                                : "Full payment link"
                            }
                            toastLabel={
                              r.payment_plan === "split"
                                ? "Final payment"
                                : "Full payment"
                            }
                            url={marketplaceLinks.finalUrl}
                          />
                          <a
                            href={marketplaceLinks.finalUrl}
                            className="inline-flex min-h-10 items-center rounded-full bg-signal px-5 text-sm font-semibold text-[#12201F]"
                          >
                            {r.payment_plan === "split"
                              ? "Pay final payment"
                              : "Pay in full"}
                          </a>
                        </>
                      )}
                  </div>
                )}
              </section>
            ) : (
              <section className="space-y-4 rounded-2xl border border-line/70 bg-surface p-4 shadow-sm sm:p-5">
                <div>
                  <h2 className="font-display text-lg font-bold text-brand-dark">
                    Payment quote
                  </h2>
                  <p className="mt-0.5 text-sm text-mute">
                    Build the project price and payment schedule
                  </p>
                </div>
                {quoteLocked && (
                  <Alert>
                    A payment has been received. This quote can no longer be
                    edited.
                  </Alert>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    label="Website development cost"
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={developmentCost}
                    disabled={quoteLocked}
                    onChange={(event) => setDevelopmentCost(event.target.value)}
                  />
                  <Select
                    label="Payment plan"
                    value={paymentPlan}
                    disabled={quoteLocked}
                    onChange={(event) =>
                      setPaymentPlan(event.target.value as "split" | "full")
                    }
                  >
                    <option value="split">Two payments</option>
                    <option value="full">One full payment</option>
                  </Select>
                  {paymentPlan === "split" && (
                    <>
                      <Select
                        label="Initial payment type"
                        value={depositMode}
                        disabled={quoteLocked}
                        onChange={(event) =>
                          setDepositMode(
                            event.target.value as "fixed" | "percent",
                          )
                        }
                      >
                        <option value="fixed">Fixed amount</option>
                        <option value="percent">
                          Percentage of project total
                        </option>
                      </Select>
                      <Input
                        label={
                          depositMode === "percent"
                            ? "Initial payment percentage"
                            : "Initial payment amount"
                        }
                        type="number"
                        min={depositMode === "percent" ? "1" : "0.01"}
                        max={depositMode === "percent" ? "99" : undefined}
                        step={depositMode === "percent" ? "1" : "0.01"}
                        value={initialPaymentValue}
                        disabled={quoteLocked}
                        onChange={(event) =>
                          setInitialPaymentValue(event.target.value)
                        }
                      />
                    </>
                  )}
                  <Select
                    label="Hosting plan"
                    value={hostingPlanId}
                    disabled={quoteLocked}
                    onChange={(event) => setHostingPlanId(event.target.value)}
                  >
                    <option value="">No hosting</option>
                    {hostingPlanId && !selectedHosting && (
                      <option value={hostingPlanId}>
                        {r.hosting_name_snapshot || "Previously selected plan"}
                      </option>
                    )}
                    {hostingPlans.data?.items?.map((plan: any) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.name}
                      </option>
                    ))}
                  </Select>
                  <Select
                    label="Domain extension"
                    value={domainPlanId}
                    disabled={quoteLocked}
                    onChange={(event) => setDomainPlanId(event.target.value)}
                  >
                    <option value="">No domain</option>
                    {domainPlanId && !selectedDomain && (
                      <option value={domainPlanId}>
                        {r.domain_plan_name_snapshot ||
                          "Previously selected domain"}
                      </option>
                    )}
                    {domainPlans.data?.items?.map((plan: any) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.tld}
                      </option>
                    ))}
                  </Select>
                  <div className="sm:col-span-2">
                    <Input
                      label="Domain name"
                      value={domainName}
                      maxLength={253}
                      placeholder="example.com"
                      disabled={quoteLocked}
                      onChange={(event) => setDomainName(event.target.value)}
                    />
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-line bg-surface text-sm">
                  <div className="border-b border-line px-4 py-3">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-mute">
                      Project breakdown
                    </h4>
                    <dl className="mt-3 grid gap-2">
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-mute">Website development</dt>
                        <dd className="font-semibold">
                          {(developmentMinorPreview / 100).toLocaleString()}{" "}
                          {currency}
                        </dd>
                      </div>
                      {hostingPlanId && (
                        <div className="flex items-baseline justify-between gap-3">
                          <dt className="text-mute">
                            Hosting{" "}
                            {selectedHosting?.name ?? r.hosting_name_snapshot}
                          </dt>
                          <dd className="font-semibold">
                            {(hostingMinor / 100).toLocaleString()} {currency}
                          </dd>
                        </div>
                      )}
                      {domainPlanId && (
                        <div className="flex items-baseline justify-between gap-3">
                          <dt className="text-mute">
                            Domain {domainName || ""} (
                            {selectedDomain?.tld ?? r.domain_plan_name_snapshot}
                            )
                          </dt>
                          <dd className="font-semibold">
                            {(domainMinor / 100).toLocaleString()} {currency}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>

                  <div className="px-4 py-3">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-mute">
                      Payment schedule
                    </h4>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {paymentPlan === "split" && (
                        <div className="rounded-md border border-line p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-mute">Initial payment</span>
                            <Badge
                              tone={paymentStatusTone(r.deposit_payment_status)}
                            >
                              {paymentStatusLabel(r.deposit_payment_status)}
                            </Badge>
                          </div>
                          <p className="mt-1 font-semibold">
                            {(depositMinorPreview / 100).toLocaleString()}{" "}
                            {currency}
                          </p>
                          {depositMode === "percent" && (
                            <p className="mt-1 text-xs text-mute">
                              {initialPaymentValue || 0}% of project total
                            </p>
                          )}
                        </div>
                      )}
                      <div className="rounded-md border border-line p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-mute">
                            {paymentPlan === "full"
                              ? "Full payment"
                              : "Final payment"}
                          </span>
                          <Badge
                            tone={paymentStatusTone(r.final_payment_status)}
                          >
                            {paymentStatusLabel(r.final_payment_status)}
                          </Badge>
                        </div>
                        <p className="mt-1 font-semibold">
                          {(finalMinorPreview / 100).toLocaleString()}{" "}
                          {currency}
                        </p>
                        {paymentPlan === "split" && (
                          <p className="mt-1 text-xs text-mute">
                            Balance plus add-ons
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-baseline justify-between gap-3 border-t border-line bg-paper px-4 py-3">
                    <span className="font-semibold">Estimated total</span>
                    <b className="font-display text-xl">
                      {(quoteTotalMinor / 100).toLocaleString()} {currency}
                    </b>
                  </div>
                </div>

                {(depositPaymentUrl || finalPaymentUrl) && (
                  <div className="space-y-2 rounded-xl border border-line bg-surface p-3">
                    {depositPaymentUrl &&
                      !finalOnly &&
                      paymentPlan === "split" && (
                        <CopyLinkRow
                          label="Initial deposit payment link"
                          toastLabel="Deposit payment"
                          url={depositPaymentUrl}
                        />
                      )}
                    {finalPaymentUrl && r.final_payment_status !== "paid" && (
                      <CopyLinkRow
                        label={
                          paymentPlan === "full"
                            ? "Full payment link"
                            : "Final payment link"
                        }
                        toastLabel={
                          paymentPlan === "full"
                            ? "Full payment"
                            : "Final payment"
                        }
                        url={finalPaymentUrl}
                      />
                    )}
                    <div
                      className={`flex flex-wrap gap-2 ${
                        allPaymentsMade ? "" : "border-t border-line pt-3"
                      }`}
                    >
                      <Button
                        type="button"
                        variant="secondary"
                        loading={documentBusy === "pdf"}
                        disabled={busy || !!documentBusy}
                        onClick={() => void downloadQuoteDocument("pdf")}
                      >
                        Download PDF
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        loading={documentBusy === "png"}
                        disabled={busy || !!documentBusy}
                        onClick={() => void downloadQuoteDocument("png")}
                      >
                        Download image
                      </Button>
                    </div>
                  </div>
                )}

                <div className="grid gap-2 sm:grid-cols-2">
                  <Button
                    type="button"
                    variant="secondary"
                    loading={busy}
                    disabled={
                      quoteLocked ||
                      r.status === "cancelled" ||
                      r.status === "completed"
                    }
                    onClick={() => setSaveQuoteConfirm(true)}
                  >
                    Save quote
                  </Button>
                  <Button
                    type="button"
                    className="w-full"
                    loading={busy}
                    disabled={
                      quoteLocked ||
                      r.status === "cancelled" ||
                      r.status === "completed"
                    }
                    onClick={() => setQuoteConfirm(true)}
                  >
                    {finalOnly
                      ? "Send final payment only"
                      : paymentPlan === "full"
                        ? "Send full payment quote"
                        : "Send split payment quote"}
                  </Button>
                </div>
              </section>
            )}
            {payments.length > 0 && (
              <section className="rounded-2xl border border-line/70 bg-surface p-4 shadow-sm sm:p-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold">Payments</h2>
                    <p className="mt-0.5 text-sm text-mute">
                      Payment activity and review actions
                    </p>
                  </div>
                  <span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-bold text-brand-dark">
                    {payments.length}{" "}
                    {payments.length === 1 ? "payment" : "payments"}
                  </span>
                </div>
                <div className="mt-4 space-y-3">
                  {payments.map((payment) => {
                    let response: any = {};
                    try {
                      response = JSON.parse(payment.raw_response ?? "{}");
                    } catch {}
                    const reviewable =
                      payment.provider === "manual_crypto" &&
                      payment.status === "pending" &&
                      response.submittedAt;
                    const reversible =
                      payment.provider === "manual_crypto" &&
                      ["confirmed", "failed"].includes(payment.status) &&
                      ["manual_override", "manual_rejected"].includes(
                        payment.flag,
                      ) &&
                      r.status !== "completed" &&
                      !["cancelled", "refunded"].includes(r.status);
                    return (
                      <div
                        key={payment.id}
                        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line/70 bg-paper/60 p-3 sm:p-4"
                      >
                        <div className="min-w-0 text-sm">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <p className="font-bold">
                              {payment.provider === "manual_crypto"
                                ? "Cryptocurrency"
                                : "Card / bank transfer"}
                            </p>
                            <span className="text-sm font-semibold text-brand-dark">
                              {money(payment.amount_expected, payment.currency)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs font-medium text-mute">
                            {label(payment.payment_stage ?? "payment")}
                            {payment.created_at
                              ? ` · ${fmtDateTime(payment.created_at)}`
                              : ""}
                          </p>
                          <p className="mt-1 break-all font-mono text-[11px] text-mute">
                            {payment.tx_ref}
                            {payment.provider_reference
                              ? ` · ${payment.provider_reference}`
                              : ""}
                            {response.network ? ` · ${response.network}` : ""}
                            {payment.pay_currency
                              ? ` · ${payment.pay_amount} ${payment.pay_currency}`
                              : ""}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={paymentStatusTone(payment.status)}>
                            {paymentStatusLabel(payment.status)}
                          </Badge>
                          {reviewable && (
                            <>
                              <Button
                                type="button"
                                variant="secondary"
                                loading={paymentBusy === payment.id}
                                disabled={paymentBusy !== null}
                                onClick={() =>
                                  updatePayment(payment.id, "failed")
                                }
                              >
                                Reject
                              </Button>
                              <Button
                                type="button"
                                loading={paymentBusy === payment.id}
                                disabled={paymentBusy !== null}
                                onClick={() =>
                                  updatePayment(payment.id, "confirmed")
                                }
                              >
                                Approve
                              </Button>
                            </>
                          )}
                          {reversible && (
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={paymentBusy !== null}
                              onClick={() =>
                                setPaymentDecisionConfirm({
                                  paymentId: payment.id,
                                  status:
                                    payment.status === "confirmed"
                                      ? "failed"
                                      : "confirmed",
                                })
                              }
                            >
                              Reverse decision
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
            <RefundsPanel
              kind="request"
              itemId={r.id}
              currency={r.currency}
              refunds={refunds}
              summary={refundSummary}
              onChanged={reload}
            />
          </div>
        </div>
      </div>
      <div
        aria-hidden="true"
        style={{
          position: "fixed",
          left: -10000,
          top: 0,
          pointerEvents: "none",
        }}
      >
        <QuoteEmailDocument data={quoteDocument} elementRef={quoteEmailRef} />
      </div>
      {r.source === "website" && (
        <div
          aria-hidden="true"
          style={{
            position: "fixed",
            left: -10000,
            top: 0,
            pointerEvents: "none",
          }}
        >
          <MarketplacePurchaseDocument
            data={marketplaceDocument}
            elementRef={marketplaceDocumentRef}
          />
        </div>
      )}
      <ConfirmModal
        open={paymentDecisionConfirm !== null}
        title="Reverse payment decision?"
        message="This changes the manually reviewed payment back to not paid or paid."
        confirmLabel="Reverse decision"
        loading={paymentBusy !== null}
        onCancel={() => setPaymentDecisionConfirm(null)}
        onConfirm={async () => {
          if (paymentDecisionConfirm) {
            await updatePayment(
              paymentDecisionConfirm.paymentId,
              paymentDecisionConfirm.status,
            );
          }
          setPaymentDecisionConfirm(null);
        }}
      />
      <ConfirmModal
        open={projectNameConfirm}
        title="Save project name?"
        message={`Change this project's name to "${draftProjectName.trim()}"?`}
        confirmLabel="Save project name"
        loading={busy}
        onCancel={() => setProjectNameConfirm(false)}
        onConfirm={async () => {
          await patch({ project_name: draftProjectName.trim() });
          setProjectNameConfirm(false);
        }}
      />
      <ConfirmModal
        open={!!pendingProjectStatus}
        title="Change project status?"
        message={`Change the project status from ${customRequestStatusLabel(r.status)} to ${customRequestStatusLabel(pendingProjectStatus)}?`}
        confirmLabel="Update status"
        loading={busy}
        onCancel={() => setPendingProjectStatus("")}
        onConfirm={async () => {
          const updated = await patch({ status: pendingProjectStatus });
          if (updated) setPendingProjectStatus("");
        }}
      />
      <ConfirmModal
        open={reopenConfirm}
        title="Reopen this project?"
        message={
          r.status === "completed"
            ? "The completed project will return to in progress and can be edited again."
            : "The project will return to its previous status. Any unpaid payment links were cancelled, so send a new quote if payment is still due."
        }
        confirmLabel="Reopen project"
        loading={busy}
        onCancel={() => setReopenConfirm(false)}
        onConfirm={async () => {
          await patch({ action: "reopen" });
          setQuoteNeedsNewLinks(true);
          setReopenConfirm(false);
        }}
      />
      <ConfirmModal
        open={saveQuoteConfirm}
        title="Save quote for manual sending?"
        message={
          needsNewLinks
            ? "Save the quote and create or refresh its payment links? No email will be sent."
            : hasRequiredLinks
              ? "No quote details have changed. The existing payment links will be kept, and no new links will be generated."
              : "No quote details have changed and no existing payment links are available. Change the quote before creating links."
        }
        confirmLabel={
          needsNewLinks
            ? "Save and create links"
            : hasRequiredLinks
              ? "Save quote"
              : "Close"
        }
        loading={busy}
        onCancel={() => setSaveQuoteConfirm(false)}
        onConfirm={async () => {
          await saveQuote(false);
          setSaveQuoteConfirm(false);
        }}
      />
      <ConfirmModal
        open={quoteConfirm}
        title={
          finalOnly
            ? "Send final payment only?"
            : paymentPlan === "full"
              ? "Send full payment quote?"
              : "Send split payment quote?"
        }
        message={
          !needsNewLinks && hasRequiredLinks
            ? "No quote details have changed. The customer will receive an email using the existing payment links; no new links will be generated."
            : !needsNewLinks
              ? "No quote details have changed and no existing payment links are available. Change the quote before creating links."
              : finalOnly
                ? `Send the final payment of ${(finalMinorPreview / 100).toLocaleString()} ${currency} for ${r.project_name}?`
                : paymentPlan === "full"
                  ? `Send a single full payment of ${(quoteTotalMinor / 100).toLocaleString()} ${currency} for ${r.project_name}?`
                  : `Send the ${depositMode === "percent" ? `${initialPaymentValue}% initial payment` : `initial payment of ${(depositMinorPreview / 100).toLocaleString()} ${currency}`} and final balance of ${(finalMinorPreview / 100).toLocaleString()} ${currency} for ${r.project_name}?`
        }
        confirmLabel={
          !needsNewLinks && !hasRequiredLinks
            ? "Close"
            : finalOnly
              ? "Send final payment"
              : paymentPlan === "full"
                ? "Send full payment"
                : "Send split quote"
        }
        loading={busy}
        onCancel={() => setQuoteConfirm(false)}
        onConfirm={async () => {
          await saveQuote(true);
          setQuoteConfirm(false);
        }}
      />
    </div>
  );
}

export function AdminRequests() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const [status, setStatus] = useState(() => searchParams.get("status") ?? "");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState({ key: "created_at", direction: "desc" });
  const { data, loading, error, reload } = useFetch<any>(
    "/admin/development-requests",
  );
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const query = q.trim().toLowerCase();
  const inGroup = (r: any) =>
    !status ||
    (status === "confirm_payment"
      ? Boolean(r.payment_confirmation_required)
      : (STATUS_GROUPS[status]?.statuses ?? [status]).includes(r.status));
  const filteredRequests = (data?.requests ?? []).filter(
    (r: any) =>
      inGroup(r) &&
      (!query ||
        [
          r.project_name,
          r.project_type,
          r.email,
          r.reference,
          r.assignee_name,
          r.assignee_email,
          r.status,
        ]
          .filter(Boolean)
          .some((value: string) =>
            String(value).toLowerCase().includes(query),
          )),
  );
  const sortedRequests = [...filteredRequests].sort((a: any, b: any) => {
    const valueFor = (request: any) => {
      switch (sort.key) {
        case "project":
          return request.project_name;
        case "type":
          return request.project_type;
        case "price":
          return request.total;
        case "customer":
          return request.email;
        case "assigned":
          return request.assignee_name || request.assignee_email;
        case "status":
          return request.status;
        case "created_at":
        case "updated_at":
          if (!request[sort.key]) return null;
          const timestamp = new Date(request[sort.key]).getTime();
          return Number.isNaN(timestamp) ? null : timestamp;
        default:
          return "";
      }
    };
    const left = valueFor(a);
    const right = valueFor(b);
    const leftMissing = left == null || left === "";
    const rightMissing = right == null || right === "";
    if (leftMissing || rightMissing)
      return leftMissing === rightMissing ? 0 : leftMissing ? 1 : -1;
    let comparison = 0;
    if (typeof left === "number" && typeof right === "number")
      comparison = left - right;
    else
      comparison = String(left).localeCompare(String(right), undefined, {
        numeric: true,
        sensitivity: "base",
      });
    return comparison * (sort.direction === "asc" ? 1 : -1);
  });
  const sortableHeader = (title: string, key: string) => (
    <Th>
      <button
        type="button"
        className="inline-flex items-center gap-1.5 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        aria-label={`${title}${sort.key === key ? `, sorted ${sort.direction === "asc" ? "ascending" : "descending"}` : ", sort"}`}
        onClick={() =>
          setSort((current) => ({
            key,
            direction:
              current.key === key && current.direction === "asc"
                ? "desc"
                : "asc",
          }))
        }
      >
        {title}
        {sort.key === key &&
          (sort.direction === "asc" ? (
            <I.IconArrowUp size={13} />
          ) : (
            <I.IconArrowDown size={13} />
          ))}
      </button>
    </Th>
  );
  const deleteCustomRequest = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await api(`/admin/development-requests/${deleteTarget.id}`, {
        method: "DELETE",
      });
      toast("success", "Development request deleted");
      setDeleteTarget(null);
      reload();
    } catch (cause) {
      toast("error", (cause as ApiError).message);
    } finally {
      setDeleteBusy(false);
    }
  };
  return (
    <div className="space-y-5">
      <PageTitle icon={<I.IconPen size={22} />}>
        Website development requests
      </PageTitle>
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
        <Input
          label="Search"
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Project, customer, email or reference"
        />
      </div>
      <StatusStats
        loading={loading && !data}
        items={Object.entries(STATUS_GROUPS).map(([key, g]) => ({
          key,
          label: g.label,
          tone: g.tone,
          count: g.statuses.reduce((n, k) => n + (data?.counts?.[k] ?? 0), 0),
        }))}
        value={status}
        onChange={setStatus}
      />
      {loading && !data ? (
        <Skeleton className="h-56" />
      ) : error ? (
        <Alert>{error.message}</Alert>
      ) : !filteredRequests.length ? (
        <EmptyState
          title={query ? "No matching requests" : "No requests"}
          body="Website and custom development requests appear here."
        />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              {sortableHeader("Project", "project")}
              {sortableHeader("Request type", "type")}
              {sortableHeader("Website price", "price")}
              {sortableHeader("Customer", "customer")}
              {sortableHeader("Assigned", "assigned")}
              {sortableHeader("Status", "status")}
              {sortableHeader("Created", "created_at")}
              {sortableHeader("Updated", "updated_at")}
              <Th>Actions</Th>
            </tr>
          </thead>
          <tbody>
            {sortedRequests.map((r: any) => (
              <tr
                key={r.id}
                className="cursor-pointer hover:bg-paper"
                onClick={() => navigate(`/admin/requests/${r.id}`)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    event.target === event.currentTarget
                  )
                    navigate(`/admin/requests/${r.id}`);
                }}
                tabIndex={0}
              >
                <Td>
                  <button
                    type="button"
                    className="text-left font-semibold text-brand"
                    onClick={() => navigate(`/admin/requests/${r.id}`)}
                  >
                    {r.project_name}
                  </button>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <SourceBadge
                      source={r.source === "custom" ? "custom" : "website"}
                    />
                    <CopyReference
                      reference={r.reference}
                      className="text-xs text-mute"
                    />
                  </div>
                </Td>
                <Td>{r.project_type}</Td>
                <Td>{money(r.total, r.currency)}</Td>
                <Td className="max-w-[160px] truncate">{r.email}</Td>
                <Td>
                  {r.assignee_name || r.assignee_email || (
                    <span className="text-mute">Unassigned</span>
                  )}
                </Td>
                <Td>
                  <div className="flex flex-wrap gap-1">
                    <Badge>{customRequestStatusLabel(r.status)}</Badge>
                    {r.payment_confirmation_required ? (
                      <Badge tone="amber">Confirm payment</Badge>
                    ) : null}
                    {r.status !== "completed" && r.deposit_amount > 0 ? (
                      <Badge tone={paymentStatusTone(r.deposit_payment_status)}>
                        Initial{" "}
                        {paymentStatusLabel(
                          r.deposit_payment_status,
                        ).toLowerCase()}
                      </Badge>
                    ) : null}
                    {r.status !== "completed" && r.final_amount > 0 ? (
                      <Badge tone={paymentStatusTone(r.final_payment_status)}>
                        Final{" "}
                        {paymentStatusLabel(
                          r.final_payment_status,
                        ).toLowerCase()}
                      </Badge>
                    ) : null}
                  </div>
                </Td>
                <Td>{fmtDateTime(r.created_at)}</Td>
                <Td>{fmtDateTime(r.updated_at)}</Td>
                <Td>
                  {r.can_delete ? (
                    <Button
                      type="button"
                      variant="dangerSoft"
                      onClick={(event) => {
                        event.stopPropagation();
                        setDeleteTarget(r);
                      }}
                    >
                      Delete
                    </Button>
                  ) : (
                    ""
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <ConfirmModal
        open={!!deleteTarget}
        title="Delete development request?"
        message={`Delete ${deleteTarget?.project_name ?? "this request"}? Any unpaid payment links will stop working. This cannot be undone.`}
        confirmLabel="Delete request"
        variant="danger"
        loading={deleteBusy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={deleteCustomRequest}
      />
    </div>
  );
}

export function AdminCustomRequestDetail() {
  const { id } = useParams();
  const { data, loading, error, reload } = useFetch<any>(
    id ? `/admin/development-requests/${id}` : null,
  );
  if (loading && !data) return <Skeleton className="h-64" />;
  if (error || !data?.request)
    return <EmptyState title="Request not found" body={error?.message ?? ""} />;
  return (
    <CustomRequestPage
      request={data.request}
      payments={data.payments}
      items={data.items}
      refunds={data.refunds}
      refundSummary={data.refundSummary}
      reload={reload}
    />
  );
}
