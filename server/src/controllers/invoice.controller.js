import { z } from "zod";
import { decideCheckoutPayment } from "../services/checkout.service.js";
import { db, tx } from "../db/connection.js";
import { usersRepo } from "../repositories/users.repo.js";
import { authService } from "../services/auth.service.js";
import { baseCurrency } from "../services/pricing.service.js";
import {
  availableProviders,
  applyInvoicePaymentUpdate,
  reconcileInvoicePayment,
  startInvoicePayment,
} from "../services/payment/index.js";
import {
  bindInvoiceTokenToPayment,
  createInvoiceToken,
  invoiceFromToken,
} from "../services/invoiceToken.service.js";
import { providerConfig } from "../services/payment/config.js";
import { sendEmail } from "../services/email/index.js";
import { env } from "../config/env.js";
import { badRequest, notFound } from "../utils/errors.js";
import { randomToken, sha256 } from "../utils/crypto.js";
import { nowIso } from "../utils/time.js";
import { audit } from "../services/audit.service.js";
import { invoiceRefundSummary, listInvoiceRefunds } from "../services/refund.service.js";
import {
  restoreInvoiceRejection,
  reverseInvoiceApproval,
} from "../services/fulfilment.service.js";
import { signFxQuote } from "../services/payment/fxQuote.service.js";
import * as flw from "../services/payment/flutterwave.js";

export const invoiceCreateSchema = z.object({
  customerId: z.number().int().positive().nullable().optional(),
  email: z.string().trim().email().max(254).optional(),
  name: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(30).optional(),
  amount: z.number().int().min(1).max(100_000_000),
  description: z.string().trim().max(200).optional().default(""),
  templateId: z.number().int().positive().nullable().optional(),
  hostingPlanId: z.number().int().positive().nullable().optional(),
  domainPlanId: z.number().int().positive().nullable().optional(),
  domainName: z.string().trim().max(253).optional().default(""),
  sendQuoteEmail: z.boolean().optional().default(false),
});

export const invoicePaySchema = z.object({
  token: z.string().min(20).max(200),
  stage: z.enum(["deposit", "final"]).optional(),
  provider: z.enum(["flutterwave", "manual_crypto"]),
  payCurrency: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]{2,15}$/)
    .optional(),
  payNetwork: z.string().trim().min(1).max(80).optional(),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  fxQuoteToken: z.string().min(20).max(2048).optional(),
});

export const invoiceQuoteSchema = z.object({
  token: z.string().min(20).max(200),
  stage: z.enum(["deposit", "final"]).optional(),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
});

export const invoiceCryptoSchema = z.object({
  token: z.string().min(20).max(200),
  paymentId: z.number().int().positive().optional(),
});

export const invoicePaymentParams = z.object({
  id: z.coerce.number().int().positive(),
  paymentId: z.coerce.number().int().positive(),
});

export const invoicePaymentDecisionSchema = z.object({
  status: z.enum(["confirmed", "failed"]),
  reason: z.string().trim().max(500).optional().default(""),
});

function invoiceUrl(invoiceId) {
  const invoice = db
    .prepare("SELECT id FROM invoices WHERE id = ?")
    .get(invoiceId);
  if (!invoice) throw notFound("Invoice not found.");
  const token = createInvoiceToken(invoiceId);
  return `${env.APP_URL.replace(/\/+$/, "")}/invoice?token=${encodeURIComponent(token)}`;
}

function invoiceRows(where = "1 = 1", values = []) {
  return db
    .prepare(
      `SELECT i.id, i.description,
    i.template_name_snapshot AS template_name, i.service_name_snapshot AS service_name,
    i.hosting_name_snapshot AS hosting_name, i.domain_name, i.domain_tld_snapshot AS domain_tld,
    i.created_at, i.reference, i.reference AS order_number, i.email, i.amount AS total,
    i.currency, i.status, i.status AS request_status, i.status AS order_status, i.lines_json,
    ip.id AS payment_id, ip.provider, ip.pay_currency AS payment_currency,
    ip.status AS payment_status, ip.flag AS payment_flag,
    json_extract(ip.raw_response, '$.submittedAt') AS payment_submitted_at
    FROM invoices i LEFT JOIN invoice_payments ip ON ip.id = (
      SELECT id FROM invoice_payments WHERE invoice_id = i.id ORDER BY id DESC LIMIT 1)
    WHERE (${where}) ORDER BY i.id DESC LIMIT 200`,
    )
    .all(...values);
}

function invoiceDetail(invoiceId) {
  const invoice = db
    .prepare("SELECT * FROM invoices WHERE id = ?")
    .get(invoiceId);
  if (!invoice) return null;
  let lines = [];
  try {
    lines = JSON.parse(invoice.lines_json ?? "[]");
  } catch {}
  const payments = db
    .prepare(
      `SELECT id, provider, status, amount_expected, amount_received, currency,
        pay_currency, flag, created_at, verified_at,
        json_extract(raw_response, '$.submittedAt') AS submitted_at
       FROM invoice_payments WHERE invoice_id = ? ORDER BY id DESC`,
    )
    .all(invoice.id);
  return {
    ...invoice,
    lines,
    attachments: [
      invoice.template_name_snapshot && {
        type: "website",
        name: invoice.template_name_snapshot,
      },
      invoice.service_name_snapshot && {
        type: "service",
        name: invoice.service_name_snapshot,
      },
      invoice.hosting_name_snapshot && {
        type: "hosting",
        name: invoice.hosting_name_snapshot,
      },
      invoice.domain_name && {
        type: "domain",
        name: invoice.domain_name,
      },
      invoice.domain_tld_snapshot && {
        type: "domain registration",
        name: invoice.domain_tld_snapshot,
      },
    ].filter(Boolean),
    payments,
    // Customer-safe: a bare total, never reasons or who recorded the refund (those are admin-only below).
    refunded_total: invoiceRefundSummary(invoice.id).refunded,
    canDelete:
      invoice.status !== "paid" &&
      !payments.some((payment) => payment.status === "confirmed"),
  };
}

function removeUnpaidInvoice(invoiceId) {
  return tx(() => {
    const invoice = db
      .prepare("SELECT id, status FROM invoices WHERE id = ?")
      .get(invoiceId);
    if (!invoice) throw notFound("Invoice not found.");
    const confirmed = db
      .prepare(
        "SELECT 1 FROM invoice_payments WHERE invoice_id = ? AND status = 'confirmed' LIMIT 1",
      )
      .get(invoiceId);
    if (invoice.status === "paid" || confirmed)
      throw badRequest(
        "An invoice with a confirmed payment cannot be deleted.",
      );
    db.prepare("DELETE FROM invoices WHERE id = ?").run(invoiceId);
  });
}

export const invoiceController = {
  list(req, res) {
    res.json({ invoices: invoiceRows() });
  },

  accountList(req, res) {
    res.json({
      invoices: invoiceRows("i.user_id = ? OR i.email = ?", [
        req.user.id,
        req.user.email,
      ]),
    });
  },

  accountDetail(req, res) {
    const owned = db
      .prepare(
        "SELECT id FROM invoices WHERE id = ? AND (user_id = ? OR email = ?)",
      )
      .get(req.params.id, req.user.id, req.user.email);
    if (!owned) throw notFound("Invoice not found.");
    const invoice = invoiceDetail(owned.id);
    res.json({
      invoice,
      paymentUrl: invoiceUrl(invoice.id),
    });
  },

  adminDetail(req, res) {
    const invoice = invoiceDetail(req.params.id);
    if (!invoice) throw notFound("Invoice not found.");
    res.json({
      invoice,
      paymentUrl: invoiceUrl(invoice.id),
      // Staff-only bookkeeping: reasons and actors must never reach the customer endpoints above.
      refunds: listInvoiceRefunds(invoice.id),
      refundSummary: invoiceRefundSummary(invoice.id),
    });
  },

  deleteOwn(req, res) {
    const owned = db
      .prepare(
        "SELECT id FROM invoices WHERE id = ? AND (user_id = ? OR email = ?)",
      )
      .get(req.params.id, req.user.id, req.user.email);
    if (!owned) throw notFound("Invoice not found.");
    removeUnpaidInvoice(owned.id);
    res.json({ ok: true });
  },

  deleteAdmin(req, res) {
    removeUnpaidInvoice(req.params.id);
    res.json({ ok: true });
  },

  recipients(req, res) {
    const query = String(req.query.q ?? "")
      .trim()
      .slice(0, 100);
    const pattern = `%${query.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
    const recipients = db
      .prepare(
        `SELECT id, email, name, role, status FROM users
      WHERE status = 'active' ${query ? "AND (email LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\')" : ""}
      ORDER BY id DESC LIMIT 25`,
      )
      .all(...(query ? [pattern, pattern] : []));
    res.json({ recipients });
  },

  async create(req, res) {
    const data = req.body;
    const customer = data.customerId
      ? usersRepo.findById(data.customerId)
      : usersRepo.findByEmail(data.email);
    const email = customer?.email ?? data.email;
    if (!email) throw badRequest("Provide a customer email address.");
    const name = customer?.name ?? data.name ?? email.split("@")[0];
    let user = customer ?? usersRepo.findByEmail(email);
    const newCustomer = !user;
    if (!user)
      user = usersRepo.create({
        email,
        name,
        phone: data.phone ?? null,
      });
    const template = data.templateId
      ? db
          .prepare(
            "SELECT id, name, hosted_setup_price FROM templates WHERE id = ?",
          )
          .get(data.templateId)
      : null;
    const hosting = data.hostingPlanId
      ? db
          .prepare("SELECT id, name, price FROM hosting_plans WHERE id = ?")
          .get(data.hostingPlanId)
      : null;
    const domain = data.domainPlanId
      ? db
          .prepare("SELECT id, tld, price FROM domain_plans WHERE id = ?")
          .get(data.domainPlanId)
      : null;
    const pricedLines = [
      template?.hosted_setup_price > 0 && {
        description: `Website setup · ${template.name}`,
        amount: template.hosted_setup_price,
      },
      hosting?.price > 0 && {
        description: `Hosting · ${hosting.name}`,
        amount: hosting.price,
      },
      domain?.price > 0 && {
        description: `Domain registration · ${domain.tld}`,
        amount: domain.price,
      },
    ].filter(Boolean);
    const pricedTotal = pricedLines.reduce((sum, item) => sum + item.amount, 0);
    const lines =
      pricedTotal <= data.amount
        ? [
            ...pricedLines,
            ...(data.amount > pricedTotal
              ? [
                  {
                    description:
                      data.description.trim() || "Additional services",
                    amount: data.amount - pricedTotal,
                  },
                ]
              : []),
          ]
        : [
            {
              description: data.description.trim() || "Invoice amount",
              amount: data.amount,
            },
          ];
    const reference = `INV-${new Date().getFullYear()}-${randomToken(8).toUpperCase()}`;
    const invoiceId = Number(
      db
        .prepare(
          `INSERT INTO invoices
          (reference, user_id, name, email, phone, amount, currency, status,
           lines_json, description, template_id, template_name_snapshot, hosting_plan_id,
           hosting_name_snapshot, domain_name, domain_plan_id,
           domain_tld_snapshot, created_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'awaiting_payment', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          reference,
          user?.id ?? data.customerId ?? null,
          name,
          email,
          data.phone ?? customer?.phone ?? null,
          data.amount,
          baseCurrency(),
          JSON.stringify(lines),
          data.description || template?.name || "Payment invoice",
          template?.id ?? null,
          template?.name ?? null,
          hosting?.id ?? null,
          hosting?.name ?? null,
          data.domainName || null,
          domain?.id ?? null,
          domain?.tld ?? null,
          req.user?.id ?? null,
        ).lastInsertRowid,
    );

    const paymentUrl = invoiceUrl(invoiceId);
    const emailSent = data.sendQuoteEmail
      ? await sendEmail("invoicePayment", email, {
          invoiceNumber: reference,
          description: data.description || "Payment invoice",
          amount: data.amount,
          currency: baseCurrency(),
          paymentUrl,
        })
      : false;
    if (newCustomer) await authService.sendActivation(user);
    audit({
      actorId: req.user?.id,
      action: "invoice.create",
      entity: "invoice",
      entityId: invoiceId,
      after: { email, amount: data.amount },
      ip: req.ip,
    });
    res.status(201).json({
      id: invoiceId,
      reference,
      orderNumber: reference,
      invoiceUrl: paymentUrl,
      emailSent,
    });
  },

  link(req, res) {
    const invoice = db
      .prepare("SELECT id FROM invoices WHERE id = ?")
      .get(req.params.id);
    if (!invoice) throw notFound("Invoice not found.");
    res.json({ invoiceUrl: invoiceUrl(invoice.id) });
  },

  async resend(req, res) {
    const invoice = db
      .prepare("SELECT * FROM invoices WHERE id = ?")
      .get(req.params.id);
    if (!invoice) throw notFound("Invoice not found.");
    const paymentUrl = invoiceUrl(invoice.id);
    const emailSent = await sendEmail("invoicePayment", invoice.email, {
      invoiceNumber: invoice.reference,
      description: invoice.description,
      amount: invoice.amount,
      currency: invoice.currency,
      paymentUrl,
    });
    res.json({ emailSent, invoiceUrl: paymentUrl });
  },

  async access(req, res) {
    let invoice = invoiceFromToken(req.query.token);
    if (invoice) {
      let payment = invoice.token_payment_id
        ? db
            .prepare(
              "SELECT * FROM invoice_payments WHERE id = ? AND invoice_id = ?",
            )
            .get(invoice.token_payment_id, invoice.id)
        : db
            .prepare(
              "SELECT * FROM invoice_payments WHERE invoice_id = ? ORDER BY id DESC LIMIT 1",
            )
            .get(invoice.id);
      if (
        payment?.provider === "flutterwave" &&
        ["initiated", "pending"].includes(payment.status)
      ) {
        await reconcileInvoicePayment(payment.id, { minIntervalMs: 5000 });
        invoice = invoiceFromToken(req.query.token);
        payment = invoice.token_payment_id
          ? db
              .prepare(
                "SELECT * FROM invoice_payments WHERE id = ? AND invoice_id = ?",
              )
              .get(invoice.token_payment_id, invoice.id)
          : db
              .prepare(
                "SELECT * FROM invoice_payments WHERE invoice_id = ? ORDER BY id DESC LIMIT 1",
              )
              .get(invoice.id);
      }
      let raw = {};
      try {
        raw = JSON.parse(payment?.raw_response ?? "{}");
      } catch {}
      return res.json({
        kind: "invoice",
        id: invoice.id,
        invoiceNumber: invoice.reference,
        description: invoice.description,
        lines: (() => {
          try {
            return JSON.parse(invoice.lines_json ?? "[]");
          } catch {
            return [];
          }
        })(),
        template: invoice.template_name_snapshot,
        service: invoice.service_name_snapshot,
        hosting: invoice.hosting_name_snapshot,
        domain: invoice.domain_name,
        domainTld: invoice.domain_tld_snapshot,
        email: invoice.email,
        amount: invoice.amount,
        currency: invoice.currency,
        status: invoice.status,
        fullPaymentConfirmed: invoice.status === "paid",
        stagePayable: invoice.status === "awaiting_payment",
        stagePaid: invoice.status === "paid",
        payment: payment
          ? {
              id: payment.id,
              provider: payment.provider,
              status: payment.status,
              payAddress: payment.pay_address ?? null,
              payAmount: payment.pay_amount ?? null,
              payCurrency: payment.pay_currency ?? null,
              network: raw.network ?? null,
              submittedAt: raw.submittedAt ?? null,
              retryRequestedAt: raw.retryRequestedAt ?? null,
            }
          : null,
        providers: availableProviders(),
      });
    }
    throw notFound("This invoice link is invalid or has expired.");
  },

  async quote(req, res) {
    const invoice = invoiceFromToken(req.body.token);
    if (!invoice) throw notFound("Invoice payment link not found.");
    if (["paid", "confirm_payment", "cancelled"].includes(invoice.status))
      throw badRequest("This invoice is no longer payable.");
    const amount = invoice.amount;
    if (!availableProviders().some(({ id }) => id === "flutterwave"))
      throw badRequest("Card payments are not available right now.");
    const charge = await flw.chargeFor(amount, req.body.countryCode ?? null);
    res.set("Cache-Control", "no-store");
    return res.json({
      currency: charge.currency,
      amountMinor: charge.amountMinor,
      minimumSatisfied: charge.minimumSatisfied,
      rate: charge.rate,
      fallbackReason: charge.fallbackReason,
      ...signFxQuote({
        totalMinor: amount,
        baseCurrency: providerConfig().base,
        countryCode: req.body.countryCode ?? null,
        charge,
      }),
    });
  },

  async pay(req, res) {
    const invoice = invoiceFromToken(req.body.token);
    if (!invoice) throw notFound("Invoice payment link not found.");
    if (["paid", "confirm_payment", "cancelled"].includes(invoice.status))
      throw badRequest("This invoice is no longer payable.");
    if (!availableProviders().some(({ id }) => id === req.body.provider))
      throw badRequest("That payment method is not available right now.");
    const activePayment = db
      .prepare(
        `SELECT id, provider, status, pay_url, raw_response FROM invoice_payments
          WHERE invoice_id = ? AND status IN ('initiated','pending')
          ORDER BY id DESC LIMIT 1`,
      )
      .get(invoice.id);
    let activeRaw = {};
    try {
      activeRaw = JSON.parse(activePayment?.raw_response ?? "{}");
    } catch {}
    const reusableActivePayment =
      activePayment?.provider === req.body.provider &&
      !activeRaw.retryRequestedAt &&
      !activeRaw.submittedAt;
    if (reusableActivePayment) {
      if (activePayment.pay_url)
        return res.json({ redirectUrl: activePayment.pay_url });
      return res.json({ redirectUrl: null, paymentId: activePayment.id });
    }
    const { redirectUrl, paymentId } = await startInvoicePayment({
      invoice,
      provider: req.body.provider,
      countryCode: req.body.countryCode,
      fxQuoteToken: req.body.fxQuoteToken,
      payCurrency: req.body.payCurrency,
      payNetwork: req.body.payNetwork,
      accessToken: req.body.token,
    });
    bindInvoiceTokenToPayment(req.body.token, paymentId);
    return res.json({ redirectUrl, paymentId });
  },

  cryptoSubmitted(req, res) {
    const invoice = invoiceFromToken(req.body.token);
    if (!invoice) throw notFound("Invoice payment link not found.");
    const payment = invoice.token_payment_id
      ? db
          .prepare(
            "SELECT * FROM invoice_payments WHERE id = ? AND invoice_id = ?",
          )
          .get(invoice.token_payment_id, invoice.id)
      : db
          .prepare(
            "SELECT * FROM invoice_payments WHERE invoice_id = ? ORDER BY id DESC LIMIT 1",
          )
          .get(invoice.id);
    if (
      !payment ||
      payment.provider !== "manual_crypto" ||
      payment.status !== "pending"
    )
      throw badRequest("There is no active crypto payment for this invoice.");
    let raw = {};
    try {
      raw = JSON.parse(payment.raw_response ?? "{}");
    } catch {}
    if (raw.submittedAt)
      return res.json({ submittedAt: raw.submittedAt, alreadySubmitted: true });
    const submittedAt = nowIso();
    db.transaction(() => {
      db.prepare(
        "UPDATE invoice_payments SET raw_response = ?, updated_at = ? WHERE id = ?",
      ).run(JSON.stringify({ ...raw, submittedAt }), submittedAt, payment.id);
      db.prepare(
        "UPDATE invoices SET status = 'confirm_payment', updated_at = ? WHERE id = ?",
      ).run(submittedAt, invoice.id);
    })();
    res.json({ submittedAt, alreadySubmitted: false });
  },

  cryptoRetry(req, res) {
    const invoice = invoiceFromToken(req.body.token);
    if (!invoice) throw notFound("Invoice payment link not found.");
    const payment = req.body.paymentId
      ? db
          .prepare(
            "SELECT * FROM invoice_payments WHERE id = ? AND invoice_id = ? AND provider = 'manual_crypto'",
          )
          .get(req.body.paymentId, invoice.id)
      : invoice.token_payment_id
        ? db
            .prepare(
              "SELECT * FROM invoice_payments WHERE id = ? AND invoice_id = ? AND provider = 'manual_crypto'",
            )
            .get(invoice.token_payment_id, invoice.id)
        : null;
    if (
      !payment ||
      !["initiated", "pending", "failed", "expired"].includes(payment.status)
    )
      throw badRequest("This invoice payment can no longer be changed.");
    let raw = {};
    try {
      raw = JSON.parse(payment.raw_response ?? "{}");
    } catch {}
    if (!raw.submittedAt)
      throw badRequest(
        "This invoice payment has not been submitted for review.",
      );
    const now = nowIso();
    db.transaction(() => {
      db.prepare(
        "UPDATE invoice_payments SET raw_response = ?, updated_at = ? WHERE id = ?",
      ).run(JSON.stringify({ ...raw, retryRequestedAt: now }), now, payment.id);
      db.prepare(
        "UPDATE invoice_tokens SET payment_id = NULL WHERE token_hash = ?",
      ).run(sha256(req.body.token));
      db.prepare(
        "UPDATE invoices SET status = 'awaiting_payment', updated_at = ? WHERE id = ?",
      ).run(now, invoice.id);
    })();
    res.json({ retried: true });
  },

  async paymentDecision(req, res) {
    const invoice = db
      .prepare("SELECT * FROM invoices WHERE id = ?")
      .get(req.params.id);
    const payment = db
      .prepare("SELECT * FROM invoice_payments WHERE id = ? AND invoice_id = ?")
      .get(req.params.paymentId, req.params.id);
    if (!invoice || !payment)
      throw notFound("Invoice payment attempt not found.");
    // A payment that belongs to a cart is one real transfer: the decision covers every item in it.
    if (payment.checkout_payment_id) {
      await decideCheckoutPayment(payment.checkout_payment_id, {
        status: req.body.status,
        reviewerId: req.user.id,
        reason: req.body.reason,
      });
      audit({
        actorId: req.user.id,
        action: `invoice.payment_${req.body.status}`,
        entity: "invoice",
        entityId: invoice.id,
        reason: req.body.reason,
        ip: req.ip,
      });
      return res.json({ ok: true });
    }
    if (payment.provider !== "manual_crypto")
      throw badRequest("Only manual crypto invoice payments can be reviewed.");
    const reversingDecision = ["confirmed", "failed"].includes(payment.status);
    if (
      reversingDecision &&
      !["manual_override", "manual_rejected"].includes(payment.flag)
    )
      throw badRequest(
        "Only manually reviewed invoice decisions can be reversed.",
      );
    if (!reversingDecision && payment.status !== "pending")
      throw badRequest("Only pending invoice payments can be reviewed.");
    let response = {};
    try {
      response = JSON.parse(payment.raw_response ?? "{}");
    } catch {}
    if (!reversingDecision && !response.submittedAt)
      throw badRequest(
        "The customer has not submitted this invoice payment for review.",
      );

    if (reversingDecision) {
      if (payment.status === "confirmed") {
        const reversed = reverseInvoiceApproval(invoice.id, payment.id, {
          ...response,
          reviewedBy: req.user.id,
          reviewReason: req.body.reason,
          reversedAt: nowIso(),
        });
        if (!reversed.reversed)
          throw badRequest("This approval could not be reversed.");
      } else {
        const restored = restoreInvoiceRejection(invoice.id, payment.id, {
          ...response,
          reviewedBy: req.user.id,
          reviewReason: req.body.reason,
          reversedAt: nowIso(),
          submittedAt: response.submittedAt,
        });
        if (!restored.fulfilled)
          throw badRequest("This rejection could not be restored.");
      }
      audit({
        actorId: req.user.id,
        action:
          payment.status === "confirmed"
            ? "invoice.payment_approval_reversed"
            : "invoice.payment_rejection_reversed",
        entity: "invoice",
        entityId: invoice.id,
        reason: req.body.reason,
        ip: req.ip,
      });
      return res.json({ ok: true, reversed: true });
    }

    const result = await applyInvoicePaymentUpdate(payment.id, {
      status: req.body.status,
      amountReceived:
        req.body.status === "confirmed" ? payment.amount_expected : null,
      flag:
        req.body.status === "confirmed" ? "manual_override" : "manual_rejected",
      raw: {
        ...response,
        reviewedBy: req.user.id,
        reviewReason: req.body.reason,
      },
    });
    if (req.body.status === "confirmed" && !result.fulfilled)
      throw badRequest("This invoice payment could not be approved.");
    audit({
      actorId: req.user.id,
      action: `invoice.payment_${req.body.status}`,
      entity: "invoice",
      entityId: invoice.id,
      reason: req.body.reason,
      ip: req.ip,
    });
    res.json({ ok: true });
  },
};
