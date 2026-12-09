import { db, tx } from "../db/connection.js";
import { usersRepo } from "../repositories/users.repo.js";
import { nowIso } from "../utils/time.js";

/** Expiry for a hosting subscription starting at `fromIso`, using the plan's own billing period. */
function hostingExpiry(planId, fromIso) {
  const days =
    db.prepare("SELECT period_days FROM hosting_plans WHERE id = ?").get(planId)?.period_days ?? 365;
  return new Date(Date.parse(fromIso) + days * 86_400_000).toISOString();
}

/** Domains are registered for one year. */
const domainExpiry = (fromIso) =>
  new Date(Date.parse(fromIso) + 365 * 86_400_000).toISOString();

function ensureCustomer(request) {
  let user = request.user_id
    ? usersRepo.findById(request.user_id)
    : usersRepo.findByEmail(request.email);
  if (!user)
    user = usersRepo.create({
      email: request.email,
      name: request.name,
      phone: request.phone,
    });
  if (!request.user_id)
    db.prepare("UPDATE development_requests SET user_id = ? WHERE id = ?").run(
      user.id,
      request.id,
    );
  return user;
}

function provisionRequestAddons(request, user) {
  const now = nowIso();
  const invoiceId = null;
  if (
    request.hosting_plan_id &&
    !db
      .prepare(
        "SELECT 1 FROM hosting_subscriptions WHERE development_request_id = ? AND hosting_plan_id = ? LIMIT 1",
      )
      .get(request.id, request.hosting_plan_id)
  ) {
    db.prepare(
      `INSERT INTO hosting_subscriptions
      (development_request_id, invoice_id, user_id, email, hosting_plan_id, plan_name_snapshot, site_name, domain, status, starts_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    ).run(
      request.id,
      invoiceId,
      user.id,
      request.email,
      request.hosting_plan_id,
      request.hosting_name_snapshot || "Hosting",
      request.project_name,
      request.domain_name || null,
      now,
      hostingExpiry(request.hosting_plan_id, now),
    );
  }
  if (
    request.domain_plan_id &&
    request.domain_name &&
    !db
      .prepare(
        "SELECT 1 FROM domain_subscriptions WHERE development_request_id = ? LIMIT 1",
      )
      .get(request.id)
  ) {
    db.prepare(
      `INSERT INTO domain_subscriptions
      (development_request_id, invoice_id, user_id, email, domain_plan_id, tld_snapshot, domain_name, status, starts_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    ).run(
      request.id,
      invoiceId,
      user.id,
      request.email,
      request.domain_plan_id,
      request.domain_plan_name_snapshot || "",
      request.domain_name,
      now,
      domainExpiry(now),
    );
  }
}

export function unprovisionCustomAddons(requestId) {
  const paid = db
    .prepare(
      "SELECT 1 FROM payments WHERE request_id = ? AND is_confirmed = 1 LIMIT 1",
    )
    .get(requestId);
  if (paid) return false;
  db.prepare(
    "DELETE FROM hosting_subscriptions WHERE development_request_id = ?",
  ).run(requestId);
  db.prepare(
    "DELETE FROM domain_subscriptions WHERE development_request_id = ?",
  ).run(requestId);
  return true;
}

export function fulfil(
  requestId,
  paymentId,
  {
    providerReference = null,
    payCurrency = null,
    amountReceived = null,
    raw = null,
    flag = null,
  } = {},
) {
  return tx(() => {
    const request = db
      .prepare("SELECT * FROM development_requests WHERE id = ?")
      .get(requestId);
    if (!request) return { fulfilled: false, reason: "missing" };
    if (["cancelled", "refunded"].includes(request.status))
      return { fulfilled: false, reason: `request_${request.status}` };
    const payment = db
      .prepare("SELECT * FROM payments WHERE id = ? AND request_id = ?")
      .get(paymentId, requestId);
    if (!payment) return { fulfilled: false, reason: "payment_missing" };
    if (payment.status === "confirmed")
      return { fulfilled: false, reason: "already_confirmed" };

    const now = nowIso();
    db.prepare(
      `UPDATE payments SET status = 'confirmed', verified_at = ?,
      provider_reference = COALESCE(?, provider_reference), pay_currency = COALESCE(?, pay_currency),
      amount_received = COALESCE(?, amount_received), raw_response = COALESCE(?, raw_response),
      flag = COALESCE(?, flag), updated_at = ? WHERE id = ?`,
    ).run(
      now,
      providerReference,
      payCurrency,
      amountReceived,
      raw ? JSON.stringify(raw) : null,
      flag,
      now,
      paymentId,
    );

    const user = ensureCustomer(request);
    const firstPaidStage = !request.customer_access;
    db.prepare(
      `UPDATE development_requests SET customer_access = 1,
      payment_confirmation_required = 0,
      status = CASE WHEN status IN ('completed','cancelled') THEN status ELSE 'in_progress' END,
      paid_at = COALESCE(paid_at, ?), updated_at = ? WHERE id = ?`,
    ).run(now, now, requestId);

    if (firstPaidStage) {
      let items = [];
      try {
        items = JSON.parse(request.items_json || "[]");
      } catch {}
      for (const item of items) {
        if (item.templateId)
          db.prepare(
            "UPDATE templates SET sales_count = sales_count + 1 WHERE id = ?",
          ).run(item.templateId);
        const hostingPlanId = item.hosting?.id ?? item.hostingPlanId;
        const siteName =
          item.hosting?.siteNames?.find(Boolean) ??
          (item.templateId ? item.templateName : null);
        if (
          hostingPlanId &&
          !db
            .prepare(
              `SELECT 1 FROM hosting_subscriptions
              WHERE development_request_id = ? AND hosting_plan_id = ? AND site_name IS ? LIMIT 1`,
            )
            .get(requestId, hostingPlanId, siteName)
        ) {
          db.prepare(
            `INSERT INTO hosting_subscriptions
            (development_request_id, invoice_id, user_id, email, hosting_plan_id, plan_name_snapshot, site_name, domain, status, starts_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
          ).run(
            requestId,
            null,
            user.id,
            request.email,
            hostingPlanId,
            item.hosting?.name ?? "Hosting",
            siteName,
            request.domain_name || null,
            now,
            hostingExpiry(hostingPlanId, now),
          );
        }
        if (
          item.domain?.id &&
          item.domain?.tld &&
          !db
            .prepare(
              "SELECT 1 FROM domain_subscriptions WHERE development_request_id = ? LIMIT 1",
            )
            .get(requestId)
        ) {
          db.prepare(
            `INSERT INTO domain_subscriptions
            (development_request_id, invoice_id, user_id, email, domain_plan_id, tld_snapshot, domain_name, status, starts_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
          ).run(
            requestId,
            null,
            user.id,
            request.email,
            item.domain.id,
            item.domain.tld,
            item.domainName ?? null,
            now,
            domainExpiry(now),
          );
        }
      }
      provisionRequestAddons(request, user);
    }
    return { fulfilled: true, userId: user.id };
  });
}

/**
 * Undoes a manually approved request payment. The payment returns to "pending"; when it was the only
 * confirmed payment, the customer's access, sales count and add-ons are revoked as well.
 */
export function reverseRequestApproval(requestId, paymentId, raw = null) {
  return tx(() => {
    const request = db.prepare("SELECT * FROM development_requests WHERE id = ?").get(requestId);
    const payment = db
      .prepare("SELECT * FROM payments WHERE id = ? AND request_id = ?")
      .get(paymentId, requestId);
    if (!request || !payment) return { reversed: false };
    if (payment.status !== "confirmed" || payment.flag !== "manual_override")
      return { reversed: false };

    const now = nowIso();
    db.prepare(
      `UPDATE payments SET status = 'pending', amount_received = NULL, verified_at = NULL,
         flag = NULL, raw_response = ?, updated_at = ? WHERE id = ?`,
    ).run(raw ? JSON.stringify(raw) : payment.raw_response, now, paymentId);

    const stillPaid = db
      .prepare("SELECT 1 FROM payments WHERE request_id = ? AND status = 'confirmed' LIMIT 1")
      .get(requestId);
    if (!stillPaid) {
      let items = [];
      try {
        items = JSON.parse(request.items_json || "[]");
      } catch {}
      for (const item of items)
        if (item.templateId)
          db.prepare("UPDATE templates SET sales_count = MAX(0, sales_count - 1) WHERE id = ?").run(item.templateId);
      unprovisionCustomAddons(requestId);
      db.prepare(
        `UPDATE development_requests SET customer_access = 0, paid_at = NULL,
           status = CASE WHEN status = 'in_progress' THEN 'awaiting_payment' ELSE status END,
           updated_at = ? WHERE id = ?`,
      ).run(now, requestId);
    }
    return { reversed: true };
  });
}

export function reverseInvoiceApproval(invoiceId, paymentId, raw = null) {
  return tx(() => {
    const invoice = db
      .prepare("SELECT * FROM invoices WHERE id = ?")
      .get(invoiceId);
    const payment = db
      .prepare("SELECT * FROM invoice_payments WHERE id = ? AND invoice_id = ?")
      .get(paymentId, invoiceId);
    if (!invoice || !payment) return { reversed: false };
    if (payment.status !== "confirmed" || payment.flag !== "manual_override")
      return { reversed: false };

    const now = nowIso();
    db.prepare(
      `UPDATE invoice_payments SET status = 'pending', is_confirmed = 0,
       amount_received = NULL, verified_at = NULL, flag = NULL,
       raw_response = ?, updated_at = ? WHERE id = ?`,
    ).run(raw ? JSON.stringify(raw) : payment.raw_response, now, paymentId);

    const remainingConfirmed = db
      .prepare(
        "SELECT 1 FROM invoice_payments WHERE invoice_id = ? AND status = 'confirmed' LIMIT 1",
      )
      .get(invoiceId);
    if (!remainingConfirmed) {
      if (invoice.template_id)
        db.prepare(
          "UPDATE templates SET sales_count = MAX(0, sales_count - 1) WHERE id = ?",
        ).run(invoice.template_id);
      db.prepare("DELETE FROM hosting_subscriptions WHERE invoice_id = ?").run(
        invoiceId,
      );
      db.prepare("DELETE FROM domain_subscriptions WHERE invoice_id = ?").run(
        invoiceId,
      );
      db.prepare(
        `UPDATE invoices SET status = 'awaiting_payment', paid_at = NULL,
         updated_at = ? WHERE id = ?`,
      ).run(now, invoiceId);
    }
    return { reversed: true };
  });
}

export function restoreInvoiceRejection(invoiceId, paymentId, raw = null) {
  return fulfilInvoice(invoiceId, paymentId, {
    amountReceived: db
      .prepare(
        "SELECT amount_expected FROM invoice_payments WHERE id = ? AND invoice_id = ?",
      )
      .get(paymentId, invoiceId)?.amount_expected,
    raw,
    flag: "manual_override",
  });
}

export function fulfilInvoice(
  invoiceId,
  paymentId,
  {
    providerReference = null,
    payCurrency = null,
    amountReceived = null,
    raw = null,
    flag = null,
  } = {},
) {
  return tx(() => {
    const invoice = db
      .prepare("SELECT * FROM invoices WHERE id = ?")
      .get(invoiceId);
    const payment = db
      .prepare("SELECT * FROM invoice_payments WHERE id = ? AND invoice_id = ?")
      .get(paymentId, invoiceId);
    if (!invoice) return { fulfilled: false, reason: "invoice_missing" };
    if (!payment) return { fulfilled: false, reason: "payment_missing" };
    if (payment.status === "confirmed")
      return { fulfilled: false, reason: "already_confirmed" };

    const now = nowIso();
    const paymentValues = {
      status: "confirmed",
      is_confirmed: 1,
      verified_at: now,
      provider_reference: providerReference ?? payment.provider_reference,
      pay_currency: payCurrency ?? payment.pay_currency,
      amount_received: amountReceived ?? payment.amount_received,
      raw_response: raw ? JSON.stringify(raw) : payment.raw_response,
      flag: flag ?? payment.flag,
      updated_at: now,
    };
    db.prepare(
      `UPDATE invoice_payments SET ${Object.keys(paymentValues)
        .map((key) => `${key} = ?`)
        .join(", ")} WHERE id = ?`,
    ).run(...Object.values(paymentValues), paymentId);

    if (invoice.status === "cancelled") {
      db.prepare("UPDATE invoice_payments SET flag = ? WHERE id = ?").run(
        "paid_after_cancelled",
        paymentId,
      );
      return {
        fulfilled: false,
        needsReview: true,
        reason: "invoice_cancelled",
      };
    }
    if (invoice.status === "paid")
      return { fulfilled: false, reason: "already_paid" };

    let user = invoice.user_id
      ? usersRepo.findById(invoice.user_id)
      : usersRepo.findByEmail(invoice.email);
    if (!user)
      user = usersRepo.create({
        email: invoice.email,
        name: invoice.name,
        phone: invoice.phone,
      });
    db.prepare(
      "UPDATE invoices SET user_id = ?, status = 'paid', paid_at = COALESCE(paid_at, ?), updated_at = ? WHERE id = ?",
    ).run(user.id, now, now, invoiceId);

    if (invoice.template_id)
      db.prepare(
        "UPDATE templates SET sales_count = sales_count + 1 WHERE id = ?",
      ).run(invoice.template_id);
    if (
      invoice.hosting_plan_id &&
      !db
        .prepare(
          "SELECT 1 FROM hosting_subscriptions WHERE invoice_id = ? AND hosting_plan_id = ? LIMIT 1",
        )
        .get(invoiceId, invoice.hosting_plan_id)
    ) {
      db.prepare(
        `INSERT INTO hosting_subscriptions
        (invoice_id, user_id, email, hosting_plan_id, plan_name_snapshot, site_name, domain, status, starts_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      ).run(
        invoiceId,
        user.id,
        invoice.email,
        invoice.hosting_plan_id,
        invoice.hosting_name_snapshot || "Hosting",
        invoice.template_name_snapshot || invoice.description,
        invoice.domain_name || null,
        now,
        hostingExpiry(invoice.hosting_plan_id, now),
      );
    }
    if (
      invoice.domain_plan_id &&
      !db
        .prepare(
          "SELECT 1 FROM domain_subscriptions WHERE invoice_id = ? AND domain_plan_id = ? LIMIT 1",
        )
        .get(invoiceId, invoice.domain_plan_id)
    ) {
      db.prepare(
        `INSERT INTO domain_subscriptions
        (invoice_id, user_id, email, domain_plan_id, tld_snapshot, domain_name, status, starts_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      ).run(
        invoiceId,
        user.id,
        invoice.email,
        invoice.domain_plan_id,
        invoice.domain_tld_snapshot || "",
        invoice.domain_name || null, // admin fills in the name once the customer chooses it
        now,
        domainExpiry(now),
      );
    }
    return { fulfilled: true, userId: user.id };
  });
}
