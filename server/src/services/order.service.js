import { db, tx } from "../db/connection.js";
import { decrypt, randomToken } from "../utils/crypto.js";
import { quote as computeQuote } from "./pricing.service.js";
import { AppError } from "../utils/errors.js";
import { createDevelopmentRequestToken } from "./accessToken.service.js";
import { notifyTelegram } from "./telegram.service.js";
import { formatMoney } from "../utils/money.js";

/**
 * Creates a website development request from cart items. Coupons are NOT handled here: they belong to
 * the cart (see checkout.service.js), which passes `couponCode: null` and applies the discount itself.
 * @param {boolean} notify send the "new request" staff alert (carts alert after they commit)
 */
export function createDevelopmentRequest({
  items,
  couponCode = null,
  email,
  phone,
  user,
  paymentType = "full",
  notify = true,
}) {
  const requestEmail = user?.email ?? email;
  const result = tx(() => {
    const quote = computeQuote({ items, couponCode, email: requestEmail });
    if (quote.total <= 0)
      throw new AppError(
        422,
        "ZERO_TOTAL",
        "The request total must be greater than zero.",
      );
    const projectName =
      quote.lines
        .map((line) => line.templateName)
        .filter(Boolean)
        .join(", ")
        .slice(0, 150) || "Website development";
    const reference = `DR-${new Date().getFullYear()}-${randomToken(8).toUpperCase()}`;
    const requestId = Number(
      db
        .prepare(
          `INSERT INTO development_requests
      (reference, source, user_id, name, email, phone, project_name, project_type,
       description, items_json, currency, subtotal, discount_total, tax_total, total,
       quoted_amount, development_amount, payment_plan, status, coupon_code)
      VALUES (?, 'website', ?, ?, ?, ?, ?, 'Website development', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_payment', ?)`,
        )
        .run(
          reference,
          user?.id ?? null,
          user?.name || requestEmail.split("@")[0],
          requestEmail,
          phone || null,
          projectName,
          quote.lines
            .map((line) => line.instructions)
            .filter(Boolean)
            .join("\n\n"),
          JSON.stringify(quote.lines),
          quote.currency,
          quote.subtotal,
          quote.discountTotal,
          quote.taxTotal,
          quote.total,
          quote.total,
          quote.total,
          paymentType === "deposit" ? "split" : "full",
          null,
        ).lastInsertRowid,
    );
    return {
      orderId: requestId,
      orderNumber: reference,
      quote,
      accessToken: createDevelopmentRequestToken(
        requestId,
        48,
        paymentType === "deposit" ? "initial" : "full",
      ),
    };
  });
  if (notify)
    void notifyTelegram(
      "new_request",
      `New website development request\nReference: ${result.orderNumber}\nCustomer: ${requestEmail}\nTotal: ${formatMoney(result.quote.total, result.quote.currency)}`,
  );
  return result;
}

export function getDevelopmentRequestDetail(
  requestId,
  { includeCustomerAccessInfo = false } = {},
) {
  const request = db
    .prepare("SELECT * FROM development_requests WHERE id = ?")
    .get(requestId);
  if (!request) return null;
  let lines = [];
  try {
    lines = JSON.parse(request.items_json || "[]");
  } catch {}
  const items = lines.map((line, index) => {
    const templateId = line.templateId ?? null;
    const template = templateId
      ? db
          .prepare(
            `SELECT t.slug, c.slug AS category_slug FROM templates t
            LEFT JOIN categories c ON c.id = t.category_id WHERE t.id = ?`,
          )
          .get(templateId)
      : null;
    const image = templateId
      ? (db
          .prepare(
            `SELECT path FROM template_images WHERE template_id = ? ORDER BY kind = 'thumbnail' DESC, sort_order LIMIT 1`,
          )
          .get(templateId)?.path ?? null)
      : null;
    const slug = template?.slug ?? line.slug ?? null;
    return {
      id: index + 1,
      template_id: templateId,
      template_name: line.templateName,
      template_slug: slug,
      template_url: slug
        ? template?.category_slug
          ? `/${template.category_slug}/${slug}`
          : `/uncathegorized/${slug}`
        : null,
      thumbnail: image,
      line_total: line.lineTotal,
      instructions: line.instructions,
      services: (line.services ?? []).map((service) => ({
        type: service.type,
        name: service.name,
        price: service.price,
      })),
      hosting: line.hosting
        ? {
            name: line.hosting.name,
            price: line.hosting.price,
          }
        : null,
      domain: line.domain
        ? {
            name: line.domain.name,
            tld: line.domain.tld,
            price: line.domain.price,
            term_days: line.domain.termDays,
          }
        : null,
      domain_name: line.domain?.name ?? null,
      domain_tld: line.domain?.tld ?? null,
      is_domain: !templateId && !!line.domain,
      is_hosting: !templateId && !!line.hosting,
    };
  });
  const payment =
    db
      .prepare(
        `SELECT id, provider, status, flag, charged_amount, charged_currency,
    pay_currency, created_at FROM payments WHERE request_id = ? ORDER BY id DESC LIMIT 1`,
      )
      .get(requestId) ?? null;
  const paidAmount = Number(
    db
      .prepare(
        `SELECT COALESCE(SUM(amount_expected), 0) AS total
    FROM payments WHERE request_id = ? AND status = 'confirmed'`,
      )
      .get(requestId).total,
  );
  const refundedTotal = Number(
    db
      .prepare(
        "SELECT COALESCE(SUM(amount), 0) AS total FROM request_refunds WHERE request_id = ? AND reversed_at IS NULL",
      )
      .get(requestId).total,
  );
  const refunds = db
    .prepare(
      `SELECT id, amount, currency, keep_access, created_at, reversed_at
    FROM request_refunds WHERE request_id = ? ORDER BY id DESC`,
    )
    .all(requestId);
  const hostingId =
    db
      .prepare(
        "SELECT id FROM hosting_subscriptions WHERE development_request_id = ? ORDER BY id LIMIT 1",
      )
      .get(requestId)?.id ?? null;
  const domainId =
    db
      .prepare(
        "SELECT id FROM domain_subscriptions WHERE development_request_id = ? ORDER BY id LIMIT 1",
      )
      .get(requestId)?.id ?? null;
  const {
    customer_access_info_encrypted: encryptedCustomerAccessInfo,
    ...requestFields
  } = request;
  const initialAmount = request.deposit_amount ?? request.total;
  const initialPaid = Boolean(
    request.initial_payment_confirmed || request.full_payment_confirmed,
  );
  const finalPaid = Boolean(
    request.final_payment_confirmed || request.full_payment_confirmed,
  );
  const customRequest =
    request.source === "custom"
      ? {
          id: request.id,
          reference: request.reference,
          project_name: request.project_name,
          project_type: request.project_type,
          project_status: request.status,
          project_description: request.description,
          currency: request.currency,
          project_total: request.quoted_amount,
          quote_revision: request.quote_revision,
          payment_plan: request.payment_plan,
          initial_payment_confirmed: request.initial_payment_confirmed,
          final_payment_confirmed: request.final_payment_confirmed,
          full_payment_confirmed: request.full_payment_confirmed,
          development_cost: request.development_amount,
          deposit_mode: request.deposit_mode,
          deposit_percent: request.deposit_percent,
          manual_initial_status: request.initial_payment_status,
          manual_final_status: request.final_payment_status,
          initial_paid_amount: request.initial_paid_amount,
          final_paid_amount: request.final_paid_amount,
          initial_amount: request.deposit_amount,
          final_amount: request.final_amount,
          hosting_name_snapshot: request.hosting_name_snapshot,
          hosting_amount: request.hosting_amount,
          domain_plan_name_snapshot: request.domain_plan_name_snapshot,
          domain_amount: request.domain_amount,
          domain_name: request.domain_name,
          deposit_url: request.deposit_url,
          final_url: request.final_url,
          actual_paid_amount: paidAmount,
          custom_refunded_amount: refundedTotal,
          initial_status: initialPaid ? "paid" : "pending",
          final_status: finalPaid ? "paid" : "pending",
          hosting_subscription_id: hostingId,
          domain_subscription_id: domainId,
        }
      : null;
  return {
    ...requestFields,
    id: request.id,
    order_number: request.reference,
    reference: request.reference,
    source: request.source,
    name: request.name,
    project_name: request.project_name,
    project_type: request.project_type,
    description: request.description,
    email: request.email,
    phone: request.phone,
    currency: request.currency,
    subtotal: request.subtotal,
    discount_total: request.discount_total,
    tax_total: request.tax_total,
    total: request.total,
    initial_payment_confirmed: Boolean(request.initial_payment_confirmed),
    final_payment_confirmed: Boolean(request.final_payment_confirmed),
    full_payment_confirmed: Boolean(request.full_payment_confirmed),
    paid_amount: paidAmount,
    balance_due: Math.max(0, request.total - paidAmount),
    payment_schedule: {
      split: request.payment_plan === "split",
      initial_amount: initialAmount,
      initial_status: initialPaid ? "confirmed" : "pending",
      final_amount: request.payment_plan === "split" ? request.final_amount : 0,
      final_status:
        request.payment_plan === "split"
          ? finalPaid
            ? "confirmed"
            : "pending"
          : null,
    },
    development_complete: request.status === "completed",
    coupon_code: request.coupon_code,
    status: request.status,
    payment_confirmation_required: Boolean(
      request.payment_confirmation_required,
    ),
    fulfilment_status: ["in_progress", "completed"].includes(request.status)
      ? "fulfilled"
      : "unfulfilled",
    customer_access: Boolean(request.customer_access),
    refunded_total: refundedTotal,
    refunds,
    created_at: request.created_at,
    paid_at: request.paid_at,
    custom_order: customRequest,
    links: {
      service_request_id: request.id,
      hosting_subscription_id: hostingId,
      domain_subscription_id: domainId,
    },
    items,
    payment,
    request: {
      ...requestFields,
      ...(includeCustomerAccessInfo
        ? {
            customer_access_info: encryptedCustomerAccessInfo
              ? decrypt(encryptedCustomerAccessInfo)
              : "",
          }
        : {}),
    },
  };
}
