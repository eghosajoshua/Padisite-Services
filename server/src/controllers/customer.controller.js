import { z } from "zod";
import { db } from "../db/connection.js";
import { getDevelopmentRequestDetail } from "../services/order.service.js";
import { notFound } from "../utils/errors.js";
import { createDevelopmentRequestToken } from "../services/accessToken.service.js";
import { env } from "../config/env.js";

export const customerSchemas = {
  idParam: z.object({ id: z.coerce.number().int().positive() }),
  requestReference: z.object({
    reference: z
      .string()
      .trim()
      .regex(/^DR-[A-Z0-9_-]+$/i)
      .max(30),
  }),
};

const OWN = "(user_id = ? OR email = ?)";

export const customerController = {
  requests(req, res) {
    const rows = db
      .prepare(
        `SELECT id FROM development_requests WHERE source != 'invoice' AND ${OWN} ORDER BY updated_at DESC`,
      )
      .all(req.user.id, req.user.email);
    res.json({
      requests: rows.map(({ id }) => getDevelopmentRequestDetail(id)),
    });
  },

  request(req, res) {
    const row = db
      .prepare(
        `SELECT id FROM development_requests
      WHERE reference = ? AND source != 'invoice' AND ${OWN}`,
      )
      .get(req.params.reference, req.user.id, req.user.email);
    if (!row) throw notFound("Development request not found.");
    const detail = getDevelopmentRequestDetail(row.id, {
      includeCustomerAccessInfo: true,
    });
    detail.can_delete = !db
      .prepare(
        "SELECT 1 FROM payments WHERE request_id = ? AND status IN ('confirmed','partially_refunded','refunded') LIMIT 1",
      )
      .get(row.id);
    const payments = db
      .prepare(
        `SELECT id, provider, status, payment_stage, amount_expected,
      amount_received, currency, pay_currency, created_at FROM payments
      WHERE request_id = ? ORDER BY id DESC`,
      )
      .all(row.id);
    const request = detail.request;
    const canPay =
      Number(request.total) > 0 &&
      ["awaiting_payment", "confirm_payment", "in_progress"].includes(
        request.status,
      );
    const isSplit = request.payment_plan === "split";
    const initialDue =
      canPay &&
      isSplit &&
      Number(request.deposit_amount ?? request.total) > 0 &&
      !request.initial_payment_confirmed &&
      !request.full_payment_confirmed;
    const finalDue =
      canPay &&
      isSplit &&
      Number(request.final_amount ?? request.total) > 0 &&
      !request.final_payment_confirmed &&
      !request.full_payment_confirmed;
    const fullDue = canPay && !isSplit && !request.full_payment_confirmed;
    const paymentUrl = (stage) => {
      const path = "/request-payment";
      const token = createDevelopmentRequestToken(
        request.id,
        null,
        stage,
        request.quote_revision,
      );
      return `${env.APP_URL}${path}?token=${encodeURIComponent(token)}`;
    };
    const paymentLinks = {
      depositUrl: initialDue
        ? request.deposit_url || paymentUrl("initial")
        : "",
      finalUrl: finalDue ? request.final_url || paymentUrl("final") : "",
      fullUrl: fullDue
        ? request.final_url || request.deposit_url || paymentUrl("full")
        : "",
    };
    res.json({ request: detail, payments, paymentLinks });
  },

  services(req, res) {
    const owner = [req.user.id, req.user.email];
    const hosting = db
      .prepare(
        `SELECT h.id, h.site_name, h.domain, h.plan_name_snapshot AS plan,
      h.status, h.starts_at, h.expires_at,
        COALESCE(dr.reference, i.reference) AS request_reference
      FROM hosting_subscriptions h
        LEFT JOIN development_requests dr ON dr.id = h.development_request_id
        LEFT JOIN invoices i ON i.id = h.invoice_id
      WHERE h.user_id = ? OR h.email = ? ORDER BY h.id DESC`,
      )
      .all(...owner);
    const domains = db
      .prepare(
        `SELECT d.id, d.domain_name, d.tld_snapshot, d.status, d.starts_at,
      d.expires_at, COALESCE(dr.reference, i.reference) AS request_reference
      FROM domain_subscriptions d
        LEFT JOIN development_requests dr ON dr.id = d.development_request_id
        LEFT JOIN invoices i ON i.id = d.invoice_id
      WHERE d.user_id = ? OR d.email = ? ORDER BY d.id DESC`,
      )
      .all(...owner);
    res.json({ hosting, domains });
  },
};
