import { z } from "zod";
import { db, tx } from "../db/connection.js";
import { decideCheckoutPayment } from "../services/checkout.service.js";
import { usersRepo } from "../repositories/users.repo.js";
import { sendEmail } from "../services/email/index.js";
import { storeQuotePdf } from "../services/storage.service.js";
import { notifyTelegram } from "../services/telegram.service.js";
import { baseCurrency } from "../services/pricing.service.js";
import { decrypt, encrypt, randomToken } from "../utils/crypto.js";
import { badRequest, notFound } from "../utils/errors.js";
import { formatMoney } from "../utils/money.js";
import {
  fulfil,
  unprovisionCustomAddons,
} from "../services/fulfilment.service.js";
import {
  notifyDepositReceived,
  notifyPaid,
} from "../services/notification.service.js";
import { audit } from "../services/audit.service.js";
import { createDevelopmentRequestToken } from "../services/accessToken.service.js";
import { env } from "../config/env.js";
import { getDevelopmentRequestDetail } from "../services/order.service.js";
import { listRequestRefunds, requestRefundSummary } from "../services/refund.service.js";

export const customRequestSchemas = {
  listQuery: z.object({ status: z.string().max(40).optional() }),
  submit: z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    phone: z.string().trim().max(30).optional().default(""),
    projectName: z.string().trim().min(2).max(150),
    projectType: z.string().trim().min(2).max(100),
    description: z.string().trim().max(6000).optional().default(""),
    referenceUrls: z.string().trim().max(2000).optional().default(""),
    budget: z.string().trim().max(100).optional().default(""),
    timeline: z.string().trim().max(100).optional().default(""),
  }),
  idParam: z.object({ id: z.coerce.number().int().positive() }),
  paymentActionParams: z.object({
    id: z.coerce.number().int().positive(),
    paymentId: z.coerce.number().int().positive(),
  }),
  referenceParam: z.object({
    reference: z
      .string()
      .trim()
      .regex(/^DR-[A-Z0-9_-]+$/i)
      .max(30),
  }),
  combinedQuote: z.object({
    depositAmount: z.number().int().min(0).max(100_000_000),
    finalAmount: z.number().int().min(1).max(100_000_000),
    developmentAmount: z.number().int().min(1).max(100_000_000),
    quoteRevision: z.number().int().min(0),
    paymentPlan: z.enum(["split", "full"]),
    depositMode: z.enum(["fixed", "percent"]),
    depositPercent: z.number().int().min(1).max(99).nullable().optional(),
    currency: z.string().trim().min(1).max(10),
    depositUrl: z
      .union([z.string().url(), z.literal("")])
      .optional()
      .default(""),
    finalUrl: z
      .union([z.string().url(), z.literal("")])
      .optional()
      .default(""),
    sendEmail: z.boolean().optional().default(true),
    quotePdfBase64: z
      .string()
      .max(800_000)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/)
      .optional(),
    hostingName: z.string().trim().max(150).optional().default(""),
    hostingPlanId: z.number().int().positive().nullable().optional(),
    domainPlanId: z.number().int().positive().nullable().optional(),
    domainName: z.string().trim().max(253).optional().default(""),
    domainPlanName: z.string().trim().max(100).optional().default(""),
    hostingAmount: z
      .number()
      .int()
      .min(0)
      .max(100_000_000)
      .optional()
      .default(0),
    domainAmount: z
      .number()
      .int()
      .min(0)
      .max(100_000_000)
      .optional()
      .default(0),
    finalOnly: z.boolean().optional().default(false),
    priceChanged: z.boolean().optional().default(false),
    quoteTotal: z.number().int().min(1).max(100_000_000).optional(),
  }),
  patch: z.object({
    project_name: z.string().trim().min(2).max(150).optional(),
    action: z.literal("reopen").optional(),
    status: z
      .enum([
        "submitted",
        "reviewing",
        "quoted",
        "awaiting_payment",
        "in_progress",
        "awaiting_customer_feedback",
        "completed",
        "cancelled",
      ])
      .optional(),
    assigned_to: z.number().int().positive().nullable().optional(),
    admin_notes: z.string().trim().max(6000).optional(),
    customer_access_info: z.string().max(6000).optional(),
  }),
  paymentDecision: z.object({
    status: z.enum(["confirmed", "failed"]),
    reason: z.string().trim().max(1000).optional().default(""),
  }),
  paymentLinks: z.object({
    quoteRevision: z.number().int().min(0),
    paymentPlan: z.enum(["split", "full"]),
    finalOnly: z.boolean().optional().default(false),
  }),
};

function makeReference() {
  return `DR-${new Date().getFullYear()}-${randomToken(8).toUpperCase()}`;
}

function canDelete(requestId) {
  return !db
    .prepare(
      "SELECT 1 FROM payments WHERE request_id = ? AND status IN ('confirmed','partially_refunded','refunded') LIMIT 1",
    )
    .get(requestId);
}

function removeRequest(id, user) {
  return tx(() => {
    const request = user
      ? db
          .prepare(
            "SELECT * FROM development_requests WHERE id = ? AND (user_id = ? OR email = ?)",
          )
          .get(id, user.id, user.email)
      : db.prepare("SELECT * FROM development_requests WHERE id = ?").get(id);
    if (!request) throw notFound("Development request not found.");
    if (!canDelete(request.id))
      throw badRequest(
        "A development request with a received payment cannot be deleted.",
      );
    db.prepare("DELETE FROM development_requests WHERE id = ?").run(request.id);
  });
}

function requestSelect() {
  return `SELECT dr.*, u.name AS assignee_name, u.email AS assignee_email,
    (SELECT h.id FROM hosting_subscriptions h WHERE h.development_request_id = dr.id LIMIT 1) AS hosting_subscription_id,
    (SELECT d.id FROM domain_subscriptions d WHERE d.development_request_id = dr.id LIMIT 1) AS domain_subscription_id,
    CASE WHEN dr.initial_payment_confirmed = 1 OR dr.full_payment_confirmed = 1 THEN 'paid' ELSE 'pending' END AS deposit_payment_status,
    CASE WHEN dr.final_payment_confirmed = 1 OR dr.full_payment_confirmed = 1 THEN 'paid' ELSE 'pending' END AS final_payment_status,
    NOT EXISTS (SELECT 1 FROM payments p WHERE p.request_id = dr.id AND p.status IN ('confirmed','partially_refunded','refunded')) AS can_delete
    FROM development_requests dr LEFT JOIN users u ON u.id = dr.assigned_to`;
}

export const customRequestController = {
  async submit(req, res) {
    const data = req.body;
    let customer = usersRepo.findByEmail(data.email);
    if (!customer)
      customer = usersRepo.create({
        email: data.email,
        name: data.name,
        phone: data.phone || null,
      });
    const reference = makeReference();
    const result = db
      .prepare(
        `INSERT INTO development_requests
      (reference, source, user_id, name, email, phone, project_name, project_type, description,
       reference_urls, budget, timeline, currency, subtotal, total, status)
      VALUES (?, 'custom', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'submitted')`,
      )
      .run(
        reference,
        customer.id,
        data.name,
        data.email,
        data.phone || null,
        data.projectName,
        data.projectType,
        data.description,
        data.referenceUrls || null,
        data.budget || null,
        data.timeline || null,
        baseCurrency(),
      );

    void notifyTelegram(
      "custom_quote",
      `New website development request\nReference: ${reference}\nCustomer: ${data.name} <${data.email}>\nProject: ${data.projectName}\nType: ${data.projectType}`,
    );
    await sendEmail("customRequestSubmitted", data.email, {
      name: data.name,
      reference,
      projectName: data.projectName,
    });
    res.status(201).json({
      reference,
      id: Number(result.lastInsertRowid),
      message:
        "Your website development request has been sent. We will review it and email you a quote.",
    });
  },

  publicStatus(req, res) {
    const request = db
      .prepare(
        `SELECT reference, project_name, project_type, status, quoted_amount,
        currency, updated_at FROM development_requests WHERE reference = ? AND source != 'invoice'`,
      )
      .get(req.params.reference);
    if (!request) throw notFound("Development request not found.");
    res.json({ request });
  },

  list(req, res) {
    const status = req.query.status ?? null;
    const rows = db
      .prepare(
        `${requestSelect()} WHERE dr.source != 'invoice' AND
        (? IS NULL OR (? = 'confirm_payment' AND dr.payment_confirmation_required = 1)
          OR (? != 'confirm_payment' AND dr.status = ?))
      ORDER BY (dr.status IN ('completed','cancelled')), dr.updated_at DESC`,
      )
      .all(status, status, status, status);
    const counts = Object.fromEntries(
      db
        .prepare(
          "SELECT status AS s, COUNT(*) AS n FROM development_requests WHERE source != 'invoice' GROUP BY status",
        )
        .all()
        .map(({ s, n }) => [s, n]),
    );
    counts.confirm_payment = db
      .prepare(
        "SELECT COUNT(*) AS n FROM development_requests WHERE source != 'invoice' AND payment_confirmation_required = 1",
      )
      .get().n;
    res.json({
      requests: rows.map(({ customer_access_info_encrypted, ...row }) => row),
      counts,
    });
  },

  detail(req, res) {
    const storedRequest = db
      .prepare(`${requestSelect()} WHERE dr.id = ? AND dr.source != 'invoice'`)
      .get(req.params.id);
    if (!storedRequest) throw notFound("Development request not found.");
    const {
      customer_access_info_encrypted: encryptedCustomerAccessInfo,
      ...requestFields
    } = storedRequest;
    const request = {
      ...requestFields,
      customer_access_info: encryptedCustomerAccessInfo
        ? decrypt(encryptedCustomerAccessInfo)
        : "",
    };
    const payments = db
      .prepare(
        `SELECT id, provider, tx_ref, provider_reference, status, flag,
      amount_expected, amount_received, currency, charged_amount, charged_currency, rate_used,
      pay_currency, pay_amount, pay_address, raw_response, verified_at, created_at,
      payment_stage, quote_revision FROM payments WHERE request_id = ? ORDER BY id`,
      )
      .all(request.id);
    const updates = db
      .prepare(
        `SELECT ru.*, u.name AS author_name, u.email AS author_email
      FROM request_updates ru LEFT JOIN users u ON u.id = ru.author_id
      WHERE ru.development_request_id = ? ORDER BY ru.id DESC`,
      )
      .all(request.id);
    res.json({
      request,
      payments,
      updates,
      items: getDevelopmentRequestDetail(request.id)?.items ?? [],
      refunds: listRequestRefunds(request.id),
      refundSummary: requestRefundSummary(request.id),
    });
  },

  async paymentDecision(req, res) {
    const request = db
      .prepare("SELECT * FROM development_requests WHERE id = ?")
      .get(req.params.id);
    const payment = db
      .prepare("SELECT * FROM payments WHERE id = ? AND request_id = ?")
      .get(req.params.paymentId, req.params.id);
    if (!request || !payment) throw notFound("Payment attempt not found.");
    // A payment that belongs to a cart is one real transfer: the decision covers every item in it.
    if (payment.checkout_payment_id) {
      await decideCheckoutPayment(payment.checkout_payment_id, {
        status: req.body.status,
        reviewerId: req.user.id,
        reason: req.body.reason,
      });
      audit({
        actorId: req.user.id,
        action: `development_request.payment_${req.body.status}`,
        entity: "development_request",
        entityId: request.id,
        reason: req.body.reason,
        ip: req.ip,
      });
      return res.json({ ok: true });
    }
    const reversingDecision = ["confirmed", "failed"].includes(payment.status);
    if (payment.flag === "quote_replaced")
      throw badRequest("Attempts for a replaced quote cannot be changed.");
    if (payment.provider !== "manual_crypto")
      throw badRequest("Only manual crypto payments can be reviewed here.");
    // Repeating the current decision would re-run the rollback below (sales counts,
    // coupon usage, add-ons) for a payment that was never confirmed.
    if (reversingDecision && payment.status === req.body.status)
      throw badRequest(
        `This payment is already ${payment.status === "confirmed" ? "approved" : "rejected"}.`,
      );
    if (
      reversingDecision &&
      !["manual_override", "manual_rejected"].includes(payment.flag)
    )
      throw badRequest(
        "Only manually reviewed payment decisions can be reversed.",
      );
    if (
      reversingDecision &&
      (request.status === "completed" ||
        ["cancelled", "refunded"].includes(request.status))
    )
      throw badRequest(
        "Payment decisions cannot be reversed on completed, cancelled or refunded requests.",
      );
    if (!reversingDecision && payment.status !== "pending")
      throw badRequest(
        "Only pending manual crypto payments can be reviewed here.",
      );
    let response = {};
    try {
      response = JSON.parse(payment.raw_response ?? "{}");
    } catch {}
    if (!reversingDecision && !response.submittedAt)
      throw badRequest(
        "The customer has not submitted this payment for review.",
      );

    if (req.body.status === "confirmed") {
      const result = fulfil(request.id, payment.id, {
        providerReference: payment.provider_reference,
        payCurrency: payment.pay_currency,
        amountReceived: payment.amount_expected,
        raw: {
          ...response,
          reviewedBy: req.user.id,
          reviewReason: req.body.reason,
        },
        flag: "manual_override",
      });
      if (!result.fulfilled)
        throw badRequest(
          "This payment could not be approved because the request is no longer payable.",
        );
      const paid = Number(
        db
          .prepare(
            "SELECT COALESCE(SUM(amount_expected), 0) AS total FROM payments WHERE request_id = ? AND status = 'confirmed'",
          )
          .get(request.id).total,
      );
      if (paid >= request.total) await notifyPaid(request.id);
      else
        await notifyDepositReceived(
          request.id,
          payment.amount_expected,
          Math.max(0, request.total - paid),
        );
    } else {
      db.prepare(
        `UPDATE payments SET status = 'failed', amount_received = NULL,
        verified_at = NULL, flag = 'manual_rejected',
        raw_response = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      ).run(
        JSON.stringify({
          ...response,
          reviewedBy: req.user.id,
          reviewReason: req.body.reason,
        }),
        payment.id,
      );
      db.prepare(
        `UPDATE development_requests SET payment_confirmation_required = 0,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      ).run(request.id);
      if (reversingDecision) {
        const remainingConfirmed = db
          .prepare(
            "SELECT 1 FROM payments WHERE request_id = ? AND status = 'confirmed' LIMIT 1",
          )
          .get(request.id);
        if (!remainingConfirmed) {
          let items = [];
          try {
            items = JSON.parse(request.items_json || "[]");
          } catch {}
          for (const item of items) {
            if (item.templateId)
              db.prepare(
                "UPDATE templates SET sales_count = MAX(0, sales_count - 1) WHERE id = ?",
              ).run(item.templateId);
          }
          if (request.coupon_code) {
            const coupon = db
              .prepare("SELECT id FROM coupons WHERE code = ?")
              .get(request.coupon_code);
            if (coupon)
              db.prepare(
                "UPDATE coupons SET used_count = MAX(0, used_count - 1) WHERE id = ?",
              ).run(coupon.id);
          }
          unprovisionCustomAddons(request.id);
          db.prepare(
            `UPDATE development_requests SET customer_access = 0, paid_at = NULL,
            status = CASE WHEN status = 'in_progress' THEN 'awaiting_payment' ELSE status END,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
          ).run(request.id);
        }
      }
    }
    audit({
      actorId: req.user.id,
      action: `development_request.payment_${req.body.status}`,
      entity: "development_request",
      entityId: request.id,
      reason: req.body.reason,
      ip: req.ip,
    });
    res.json({ ok: true });
  },

  paymentLinks(req, res) {
    const request = db
      .prepare(
        "SELECT id, source, quote_revision FROM development_requests WHERE id = ?",
      )
      .get(req.params.id);
    if (!request) throw notFound("Development request not found.");
    const { quoteRevision, paymentPlan, finalOnly } = req.body;
    const paymentPath = "/request-payment";
    const depositUrl =
      paymentPlan === "split" && !finalOnly
        ? `${env.APP_URL.replace(/\/+$/, "")}${paymentPath}?token=${encodeURIComponent(createDevelopmentRequestToken(request.id, null, "initial", quoteRevision))}`
        : "";
    const finalStage = paymentPlan === "full" ? "full" : "final";
    const finalUrl = `${env.APP_URL.replace(/\/+$/, "")}${paymentPath}?token=${encodeURIComponent(createDevelopmentRequestToken(request.id, null, finalStage, quoteRevision))}`;
    res.json({ depositUrl, finalUrl });
  },

  deleteOwn(req, res) {
    removeRequest(req.params.id, req.user);
    res.json({ ok: true });
  },

  deleteAdmin(req, res) {
    removeRequest(req.params.id, null);
    res.json({ ok: true });
  },

  async sendCombinedQuote(req, res) {
    const request = db
      .prepare("SELECT * FROM development_requests WHERE id = ?")
      .get(req.params.id);
    if (!request) throw notFound("Development request not found.");
    if (["cancelled", "completed"].includes(request.status))
      throw badRequest("Closed projects cannot be quoted.");
    if (!canDelete(request.id) && req.body.priceChanged)
      throw badRequest(
        "A payment has been received; this quote cannot be changed.",
      );

    const data = req.body;
    const total =
      data.developmentAmount + data.hostingAmount + data.domainAmount;
    const deposit =
      data.paymentPlan === "full"
        ? 0
        : data.depositMode === "percent"
          ? Math.round((total * Number(data.depositPercent)) / 100)
          : data.depositAmount;
    const finalAmount = total - deposit;
    if (
      (data.paymentPlan === "split" && (deposit < 1 || deposit >= total)) ||
      data.depositAmount !== deposit ||
      data.finalAmount !== finalAmount ||
      data.quoteTotal !== total
    )
      throw badRequest("The quote amounts do not match the payment breakdown.");

    const quoteRevision = Math.max(
      request.quote_revision + 1,
      data.quoteRevision,
    );
    tx(() => {
      db.prepare(
        `UPDATE payments SET status = 'expired', flag = 'quote_replaced',
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE request_id = ? AND quote_revision < ? AND status IN ('initiated','pending')`,
      ).run(request.id, quoteRevision);
      db.prepare(
        `UPDATE development_requests SET status = 'awaiting_payment', quoted_amount = ?,
        development_amount = ?, subtotal = ?, total = ?, quote_revision = ?, payment_plan = ?,
        deposit_mode = ?, deposit_percent = ?, deposit_amount = ?, final_amount = ?, currency = ?,
        deposit_url = ?, final_url = ?, hosting_plan_id = ?, hosting_name_snapshot = ?,
        hosting_amount = ?, domain_plan_id = ?, domain_plan_name_snapshot = ?, domain_amount = ?,
        domain_name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      ).run(
        total,
        data.developmentAmount,
        total,
        total,
        quoteRevision,
        data.paymentPlan,
        data.depositMode,
        data.depositMode === "percent" ? data.depositPercent : null,
        deposit,
        finalAmount,
        data.currency,
        data.paymentPlan !== "full" ? data.depositUrl : "",
        data.finalUrl,
        data.hostingPlanId ?? null,
        data.hostingName,
        data.hostingAmount,
        data.domainPlanId ?? null,
        data.domainPlanName,
        data.domainAmount,
        data.domainName,
        request.id,
      );
    });

    if (data.sendEmail) {
      void notifyTelegram(
        "custom_quote",
        `Website development quote ${data.priceChanged ? "updated" : "sent"}\nReference: ${request.reference}\nCustomer: ${request.email}\nInitial payment: ${formatMoney(deposit, data.currency)}\nFinal payment: ${formatMoney(finalAmount, data.currency)}\nTotal: ${formatMoney(total, data.currency)}`,
      );
    }
    const emailSent = data.sendEmail
      ? await sendEmail(
          "customCombinedQuote",
          request.email,
          {
            name: request.name,
            reference: request.reference,
            projectName: request.project_name,
            currency: data.currency,
            developmentAmount: data.developmentAmount,
            paymentPlan: data.paymentPlan,
            depositMode: data.depositMode,
            depositPercent: data.depositPercent,
            depositAmount: deposit,
            finalAmount,
            hostingName: data.hostingName,
            domainName: data.domainName,
            domainPlanName: data.domainPlanName,
            hostingAmount: data.hostingAmount,
            domainAmount: data.domainAmount,
            finalOnly: data.finalOnly,
            quoteTotal: total,
            priceChanged: data.priceChanged,
            depositUrl: data.depositUrl,
            finalUrl: data.finalUrl,
          },
          {
            attachments: data.quotePdfBase64
              ? [
                  {
                    filename: `quote-${request.reference}.pdf`,
                    path: storeQuotePdf(
                      Buffer.from(data.quotePdfBase64, "base64"),
                    ),
                  },
                ]
              : [],
          },
        )
      : false;
    res.json({ ok: true, emailSent, draft: !data.sendEmail });
  },

  async patch(req, res) {
    const request = db
      .prepare("SELECT * FROM development_requests WHERE id = ?")
      .get(req.params.id);
    if (!request) throw notFound("Development request not found.");
    const {
      action,
      status,
      assigned_to: assignedTo,
      admin_notes: adminNotes,
      customer_access_info: customerAccessInfo,
    } = req.body;
    if (request.status === "completed" && action !== "reopen")
      throw badRequest("Completed projects cannot be edited.");
    if (
      status === "completed" &&
      request.total > 0 &&
      !request.full_payment_confirmed &&
      !request.final_payment_confirmed
    )
      throw badRequest(
        "This project cannot be completed until its final payment is confirmed.",
      );
    if (
      action === "reopen" &&
      !["completed", "cancelled"].includes(request.status)
    )
      throw badRequest("Only completed or cancelled projects can be reopened.");
    if (assignedTo != null) {
      const assignee = usersRepo.findById(assignedTo);
      if (!assignee || assignee.role === "customer")
        throw badRequest("Assign to a staff member or admin.");
    }
    let nextStatus = status ?? request.status;
    if (action === "reopen")
      nextStatus =
        request.status === "completed"
          ? "in_progress"
          : request.quoted_amount
            ? "awaiting_payment"
            : "submitted";
    const encryptedCustomerAccessInfo =
      customerAccessInfo === undefined
        ? request.customer_access_info_encrypted
        : customerAccessInfo
          ? encrypt(customerAccessInfo)
          : null;
    db.prepare(
      `UPDATE development_requests SET status = ?, status_before_cancel = NULL,
      project_name = ?, assigned_to = ?, admin_notes = ?, customer_access_info_encrypted = ?,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id = ?`,
    ).run(
      nextStatus,
      req.body.project_name ?? request.project_name,
      assignedTo === undefined ? request.assigned_to : assignedTo,
      adminNotes === undefined ? request.admin_notes : adminNotes,
      encryptedCustomerAccessInfo,
      request.id,
    );
    if (
      nextStatus !== request.status &&
      ["reviewing", "in_progress", "completed"].includes(nextStatus)
    )
      await sendEmail("customRequestStatus", request.email, {
        name: request.name,
        reference: request.reference,
        projectName: request.project_name,
        status: nextStatus,
      }).catch(() => {});
    res.json({ ok: true });
  },
};
