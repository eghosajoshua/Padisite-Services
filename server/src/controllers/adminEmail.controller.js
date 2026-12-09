/**
 * Admin email log: list/search/view/resend sent emails.
 */
import { z } from "zod";
import { db } from "../db/connection.js";
import { audit } from "../services/audit.service.js";
import { resendLoggedEmail } from "../services/email/index.js";
import { notFound } from "../utils/errors.js";

export const adminEmailSchemas = {
  list: z.object({
    q: z.string().trim().max(120).optional(),
    status: z.enum(["sending", "sent", "failed"]).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  }),
};

export const adminEmailController = {
  list(req, res) {
    const { q, status, page, limit } = req.query;
    const filters = [];
    const values = [];
    if (status) {
      filters.push("status = ?");
      values.push(status);
    }
    if (q) {
      filters.push("(to_email LIKE ? OR subject LIKE ? OR template LIKE ?)");
      values.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
    const total = db
      .prepare(`SELECT COUNT(*) AS n FROM email_logs ${where}`)
      .get(...values).n;
    const sentStats = db
      .prepare(
        `SELECT
          COUNT(CASE WHEN julianday(created_at) >= julianday('now', '-24 hours') THEN 1 END) AS last24Hours,
          COUNT(CASE WHEN julianday(created_at) >= julianday('now', '-7 days') THEN 1 END) AS last7Days
         FROM email_logs WHERE status = 'sent'`,
      )
      .get();
    const emails = db
      .prepare(
        `SELECT id, to_email, template, subject, status, error, development_request_id, resend_of, created_at
         FROM email_logs ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
      )
      .all(...values, limit, (page - 1) * limit);
    const counts = Object.fromEntries(
      db
        .prepare(
          "SELECT status AS s, COUNT(*) AS n FROM email_logs GROUP BY status",
        )
        .all()
        .map((r) => [r.s, r.n]),
    );
    res.json({ total, page, limit, emails, sentStats, counts });
  },

  get(req, res) {
    const email = db
      .prepare(
        `SELECT id, to_email, template, subject, html_body, text_body, status, error,
          development_request_id, resend_of, attachments_json, created_at
         FROM email_logs WHERE id = ?`,
      )
      .get(req.params.id);
    if (!email) throw notFound("Email record not found.");
    let attachments = [];
    try {
      attachments = JSON.parse(email.attachments_json || "[]").map(
        ({ filename }) => filename,
      );
    } catch {
      attachments = [];
    }
    delete email.attachments_json;
    res.json({ email: { ...email, attachments } });
  },

  async resend(req, res) {
    const result = await resendLoggedEmail(req.params.id);
    audit({
      actorId: req.user.id,
      action: "email.resend",
      entity: "email",
      entityId: req.params.id,
      after: { emailId: result.id, sent: result.sent },
      ip: req.ip,
    });
    res.json({ sent: result.sent, emailId: result.id, error: result.error });
  },
};
