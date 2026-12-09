import { z } from "zod";
import { db } from "../db/connection.js";
import { usersRepo } from "../repositories/users.repo.js";
import { authService } from "../services/auth.service.js";
import { sendEmail } from "../services/email/index.js";
import { audit } from "../services/audit.service.js";
import { AppError, badRequest, notFound } from "../utils/errors.js";
import { nowIso, addDays } from "../utils/time.js";

const pageArgs = (query, defaultLimit = 20) => {
  const limit = Math.min(Number(query.limit) || defaultLimit, 100);
  return { limit, offset: ((Number(query.page) || 1) - 1) * limit };
};
const like = (value) =>
  `%${String(value).replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
const countBy = (table, column = "status", where = "") =>
  Object.fromEntries(
    db
      .prepare(
        `SELECT ${column} AS s, COUNT(*) AS n FROM ${table} ${where} GROUP BY ${column}`,
      )
      .all()
      .map(({ s, n }) => [s, n]),
  );
const inactiveForThirtyDays = (row) => {
  if (row.status === "active")
    return { deletable: false, deletable_on: null, deletable_in_days: null };
  const since =
    row.status === "expired" && row.expires_at
      ? row.expires_at
      : row.updated_at;
  const date = Date.parse(since);
  if (!Number.isFinite(date))
    return { deletable: false, deletable_on: null, deletable_in_days: null };
  const deletableOn = new Date(date + 30 * 86_400_000);
  const remaining = deletableOn.getTime() - Date.now();
  return {
    deletable: remaining <= 0,
    deletable_on: deletableOn.toISOString(),
    deletable_in_days: Math.max(0, Math.ceil(remaining / 86_400_000)),
  };
};

export const opsSchemas = {
  id: z.object({ id: z.coerce.number().int().positive() }),
  customers: z.object({
    q: z.string().trim().max(100).optional(),
    status: z.enum(["active", "suspended"]).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
  customerExport: z.object({ q: z.string().trim().max(100).optional() }),
  hostList: z.object({
    status: z
      .enum(["pending", "active", "suspended", "expired", "cancelled"])
      .optional(),
    q: z.string().trim().max(100).optional(),
  }),
  hostPatch: z.object({
    site_name: z.string().trim().max(150).nullish(),
    domain: z
      .string()
      .trim()
      .max(253)
      .regex(/^[a-z0-9.\\-]*$/i)
      .nullish(),
    status: z
      .enum(["pending", "active", "suspended", "expired", "cancelled"])
      .optional(),
    starts_at: z
      .string()
      .nullish()
      .refine((value) => !value || !Number.isNaN(Date.parse(value))),
    expires_at: z
      .string()
      .nullish()
      .refine((value) => !value || !Number.isNaN(Date.parse(value))),
    admin_notes: z.string().trim().max(3000).nullish(),
  }),
  domainList: z.object({
    status: z
      .enum(["pending", "active", "suspended", "expired", "cancelled"])
      .optional(),
    q: z.string().trim().max(100).optional(),
  }),
  domainPatch: z.object({
    domain_name: z
      .string()
      .trim()
      .max(253)
      .regex(/^[a-z0-9.\\-]*$/i)
      .nullish(),
    status: z
      .enum(["pending", "active", "suspended", "expired", "cancelled"])
      .optional(),
    starts_at: z
      .string()
      .nullish()
      .refine((value) => !value || !Number.isNaN(Date.parse(value))),
    expires_at: z
      .string()
      .nullish()
      .refine((value) => !value || !Number.isNaN(Date.parse(value))),
    admin_notes: z.string().trim().max(3000).nullish(),
  }),
  renew: z.object({
    days: z.coerce.number().int().min(1).max(3650).optional(),
    note: z.string().trim().min(3).max(500),
  }),
  staff: z.object({
    email: z.string().trim().toLowerCase().email().max(254),
    name: z.string().trim().min(1).max(100),
    role: z.enum(["admin", "staff"]).default("staff"),
  }),
  page: z.object({
    title: z.string().trim().min(1).max(150),
    body: z.string().max(100_000),
  }),
  slug: z.object({ slug: z.string().regex(/^[a-z0-9-]{2,40}$/) }),
  audit: z.object({
    page: z.coerce.number().int().min(1).default(1),
    entity: z.string().max(60).optional(),
  }),
  stats: z.object({
    days: z.coerce.number().int().min(7).max(365).default(30),
  }),
};

export const ops = {
  listCustomers(req, res) {
    const { q, status } = req.query;
    const { limit, offset } = pageArgs(req.query);
    const filters = ["u.role = 'customer'"];
    const values = [];
    if (q) {
      filters.push(
        "(u.email LIKE ? ESCAPE '\\' OR u.name LIKE ? ESCAPE '\\' OR u.id IN (SELECT user_id FROM email_changes WHERE status = 'confirmed' AND old_email LIKE ? ESCAPE '\\'))",
      );
      values.push(like(q), like(q), like(q));
    }
    if (status) {
      filters.push("u.status = ?");
      values.push(status);
    }
    const where = `WHERE ${filters.join(" AND ")}`;
    const total = db
      .prepare(`SELECT COUNT(*) AS n FROM users u ${where}`)
      .get(...values).n;
    const customers = db
      .prepare(
        `SELECT u.id, u.email, u.name, u.phone, u.status, u.email_verified_at, u.created_at,
      (SELECT COUNT(*) FROM development_requests dr WHERE (dr.user_id = u.id OR dr.email = u.email)
          AND EXISTS (SELECT 1 FROM payments p WHERE p.request_id = dr.id AND p.status = 'confirmed'))
          + (SELECT COUNT(*) FROM invoices i WHERE (i.user_id = u.id OR i.email = u.email)
            AND i.status = 'paid') AS paid_orders,
      -- Lifetime spend = credited amounts (amount_expected, in the order's own currency; amount_received
      -- may be in the card's charged currency) minus active refunds, per website request and per invoice.
      (SELECT COALESCE(SUM((SELECT COALESCE(SUM(p.amount_expected),0) FROM payments p WHERE p.request_id = dr.id AND p.status = 'confirmed') -
        (SELECT COALESCE(SUM(r.amount),0) FROM request_refunds r WHERE r.request_id = dr.id AND r.reversed_at IS NULL)),0)
        FROM development_requests dr WHERE dr.user_id = u.id OR dr.email = u.email)
        + (SELECT COALESCE(SUM((SELECT COALESCE(SUM(ip.amount_expected),0) FROM invoice_payments ip WHERE ip.invoice_id = i.id AND ip.status = 'confirmed') -
          (SELECT COALESCE(SUM(r.amount),0) FROM invoice_refunds r WHERE r.invoice_id = i.id AND r.reversed_at IS NULL)),0)
          FROM invoices i WHERE i.user_id = u.id OR i.email = u.email) AS total_spent,
      (u.password_hash IS NOT NULL) AS has_account,
      (SELECT group_concat(old_email, ', ') FROM (SELECT old_email FROM email_changes WHERE user_id = u.id AND status = 'confirmed' ORDER BY id)) AS previous_emails
      FROM users u ${where} ORDER BY u.id DESC LIMIT ? OFFSET ?`,
      )
      .all(...values, limit, offset);
    res.json({
      total,
      counts: countBy("users", "status", "WHERE role = 'customer'"),
      customers: customers.map((customer) => ({
        ...customer,
        has_account: !!customer.has_account,
      })),
    });
  },

  exportCustomerEmails(req, res) {
    const { q } = req.query;
    const where = q
      ? "AND (u.email LIKE ? ESCAPE '\\' OR u.name LIKE ? ESCAPE '\\')"
      : "";
    const emails = db
      .prepare(
        `SELECT u.email FROM users u WHERE u.role = 'customer' ${where} ORDER BY u.id DESC`,
      )
      .all(...(q ? [like(q), like(q)] : []))
      .map(({ email }) => email);
    const csv = ["email", ...emails]
      .map((email) => `"${String(email).replaceAll('"', '""')}"`)
      .join("\\r\\n");
    audit({
      actorId: req.user.id,
      action: "customers.export_emails",
      entity: "customer",
      after: { count: emails.length, filtered: Boolean(q) },
      ip: req.ip,
    });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="customer-emails-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    res.send(csv);
  },

  getCustomer(req, res) {
    const user = usersRepo.findById(req.params.id);
    if (!user || user.role !== "customer")
      throw notFound("Customer not found.");
    res.json({
      customer: {
        id: user.id,
        email: user.email,
        name: user.name,
        phone: user.phone,
        status: user.status,
        emailVerified: !!user.email_verified_at,
        hasPassword: !!user.password_hash,
        created_at: user.created_at,
        emailHistory: db
          .prepare(
            "SELECT old_email, new_email, confirmed_at FROM email_changes WHERE user_id = ? AND status = 'confirmed' ORDER BY id DESC",
          )
          .all(user.id),
        pendingEmail:
          db
            .prepare(
              "SELECT new_email, created_at, expires_at FROM email_changes WHERE user_id = ? AND status = 'pending' AND expires_at > ? ORDER BY id DESC LIMIT 1",
            )
            .get(user.id, new Date().toISOString()) ?? null,
      },
      requests: db
        .prepare(
          `SELECT id, reference, project_name, project_type, total, currency, status, source, created_at
      FROM development_requests WHERE source != 'invoice' AND (user_id = ? OR email = ?) ORDER BY id DESC`,
        )
        .all(user.id, user.email),
      hosting: db
        .prepare(
          "SELECT id, site_name, domain, status, expires_at FROM hosting_subscriptions WHERE user_id = ? OR email = ? ORDER BY id DESC",
        )
        .all(user.id, user.email),
    });
  },

  listHosting(req, res) {
    const { status, q } = req.query;
    const rows = db
      .prepare(
        `SELECT h.*, dr.id AS request_id, COALESCE(dr.reference, i.reference) AS request_reference,
      (SELECT d.id FROM domain_subscriptions d
       WHERE (d.development_request_id = dr.id OR d.invoice_id = h.invoice_id) LIMIT 1) AS domain_subscription_id
      FROM hosting_subscriptions h
      LEFT JOIN development_requests dr ON dr.id = h.development_request_id
      LEFT JOIN invoices i ON i.id = h.invoice_id
      WHERE (? IS NULL OR h.status = ?) AND (? IS NULL OR h.email LIKE ? ESCAPE '\\' OR h.domain LIKE ? ESCAPE '\\' OR h.site_name LIKE ? ESCAPE '\\' OR dr.reference LIKE ? ESCAPE '\\' OR i.reference LIKE ? ESCAPE '\\')
      ORDER BY h.expires_at IS NULL, h.expires_at, h.id DESC`,
      )
      .all(
        status ?? null,
        status ?? null,
        q ?? null,
        like(q ?? ""),
        like(q ?? ""),
        like(q ?? ""),
        like(q ?? ""),
        like(q ?? ""),
      );
    res.json({
      subscriptions: rows.map((row) => ({
        ...row,
        ...inactiveForThirtyDays(row),
      })),
      counts: countBy("hosting_subscriptions"),
    });
  },

  deleteHosting(req, res) {
    const row = db
      .prepare("SELECT * FROM hosting_subscriptions WHERE id = ?")
      .get(req.params.id);
    if (!row) throw notFound();
    if (!inactiveForThirtyDays(row).deletable)
      throw badRequest(
        "A hosting record can only be deleted after it has been inactive for 30 days.",
      );
    db.prepare("DELETE FROM hosting_subscriptions WHERE id = ?").run(row.id);
    audit({
      actorId: req.user.id,
      action: "hosting.delete",
      entity: "hosting",
      entityId: row.id,
      before: row,
      after: null,
      ip: req.ip,
    });
    res.json({ ok: true });
  },

  patchHosting(req, res) {
    const row = db
      .prepare("SELECT * FROM hosting_subscriptions WHERE id = ?")
      .get(req.params.id);
    if (!row) throw notFound();
    const body = req.body;
    const date = (value, current) =>
      value === undefined
        ? current
        : value
          ? new Date(value).toISOString()
          : null;
    const next = {
      site_name:
        body.site_name === undefined ? row.site_name : body.site_name || null,
      domain:
        body.domain === undefined
          ? row.domain
          : ((body.domain || null)?.toLowerCase() ?? null),
      status: body.status ?? row.status,
      starts_at: date(body.starts_at, row.starts_at),
      expires_at: date(body.expires_at, row.expires_at),
      admin_notes:
        body.admin_notes === undefined
          ? row.admin_notes
          : body.admin_notes || null,
    };
    db.prepare(
      "UPDATE hosting_subscriptions SET site_name=?, domain=?, status=?, starts_at=?, expires_at=?, admin_notes=?, updated_at=? WHERE id=?",
    ).run(
      next.site_name,
      next.domain,
      next.status,
      next.starts_at,
      next.expires_at,
      next.admin_notes,
      nowIso(),
      row.id,
    );
    audit({
      actorId: req.user.id,
      action: "hosting.update",
      entity: "hosting",
      entityId: row.id,
      before: row,
      after: next,
      ip: req.ip,
    });
    res.json({ ok: true });
  },

  renewHosting(req, res) {
    const row = db
      .prepare("SELECT * FROM hosting_subscriptions WHERE id = ?")
      .get(req.params.id);
    if (!row) throw notFound();
    const days = req.body.days;
    if (!days) throw badRequest("Enter the number of days to extend by.");
    const from =
      row.expires_at && row.expires_at > nowIso()
        ? new Date(row.expires_at)
        : new Date();
    const expires = new Date(from.getTime() + days * 86_400_000).toISOString();
    db.prepare(
      "UPDATE hosting_subscriptions SET expires_at=?, status='active', starts_at=COALESCE(starts_at, ?), updated_at=? WHERE id=?",
    ).run(expires, nowIso(), nowIso(), row.id);
    audit({
      actorId: req.user.id,
      action: "hosting.renew",
      entity: "hosting",
      entityId: row.id,
      before: { expires_at: row.expires_at },
      after: { expires_at: expires, days },
      reason: req.body.note,
      ip: req.ip,
    });
    res.json({ expires_at: expires });
  },

  listDomains(req, res) {
    const { status, q } = req.query;
    const rows = db
      .prepare(
        `SELECT d.*, dr.id AS request_id, COALESCE(dr.reference, i.reference) AS request_reference,
      (SELECT h.id FROM hosting_subscriptions h
       WHERE (h.development_request_id = dr.id OR h.invoice_id = d.invoice_id) LIMIT 1) AS hosting_subscription_id
      FROM domain_subscriptions d
      LEFT JOIN development_requests dr ON dr.id = d.development_request_id
      LEFT JOIN invoices i ON i.id = d.invoice_id
      WHERE (? IS NULL OR d.status = ?) AND (? IS NULL OR d.email LIKE ? ESCAPE '\\' OR d.domain_name LIKE ? ESCAPE '\\' OR d.tld_snapshot LIKE ? ESCAPE '\\' OR dr.reference LIKE ? ESCAPE '\\' OR i.reference LIKE ? ESCAPE '\\')
      ORDER BY d.expires_at IS NULL, d.expires_at, d.id DESC`,
      )
      .all(
        status ?? null,
        status ?? null,
        q ?? null,
        like(q ?? ""),
        like(q ?? ""),
        like(q ?? ""),
        like(q ?? ""),
        like(q ?? ""),
      );
    res.json({
      subscriptions: rows.map((row) => ({
        ...row,
        ...inactiveForThirtyDays(row),
      })),
      counts: countBy("domain_subscriptions"),
    });
  },

  deleteDomain(req, res) {
    const row = db
      .prepare("SELECT * FROM domain_subscriptions WHERE id = ?")
      .get(req.params.id);
    if (!row) throw notFound();
    if (!inactiveForThirtyDays(row).deletable)
      throw badRequest(
        "A domain record can only be deleted after it has been inactive for 30 days.",
      );
    db.prepare("DELETE FROM domain_subscriptions WHERE id = ?").run(row.id);
    audit({
      actorId: req.user.id,
      action: "domain.delete",
      entity: "domain",
      entityId: row.id,
      before: row,
      after: null,
      ip: req.ip,
    });
    res.json({ ok: true });
  },

  patchDomain(req, res) {
    const row = db
      .prepare("SELECT * FROM domain_subscriptions WHERE id = ?")
      .get(req.params.id);
    if (!row) throw notFound();
    const body = req.body;
    const date = (value, current) =>
      value === undefined
        ? current
        : value
          ? new Date(value).toISOString()
          : null;
    const next = {
      domain_name:
        body.domain_name === undefined
          ? row.domain_name
          : ((body.domain_name || null)?.toLowerCase() ?? null),
      status: body.status ?? row.status,
      starts_at: date(body.starts_at, row.starts_at),
      expires_at: date(body.expires_at, row.expires_at),
      admin_notes:
        body.admin_notes === undefined
          ? row.admin_notes
          : body.admin_notes || null,
    };
    db.prepare(
      "UPDATE domain_subscriptions SET domain_name=?, status=?, starts_at=?, expires_at=?, admin_notes=?, updated_at=? WHERE id=?",
    ).run(
      next.domain_name,
      next.status,
      next.starts_at,
      next.expires_at,
      next.admin_notes,
      nowIso(),
      row.id,
    );
    audit({
      actorId: req.user.id,
      action: "domain.update",
      entity: "domain",
      entityId: row.id,
      before: row,
      after: next,
      ip: req.ip,
    });
    res.json({ ok: true });
  },

  renewDomain(req, res) {
    const row = db
      .prepare("SELECT * FROM domain_subscriptions WHERE id = ?")
      .get(req.params.id);
    if (!row) throw notFound();
    const days = req.body.days ?? 365;
    const from =
      row.expires_at && row.expires_at > nowIso()
        ? new Date(row.expires_at)
        : new Date();
    const expires = new Date(from.getTime() + days * 86_400_000).toISOString();
    db.prepare(
      "UPDATE domain_subscriptions SET expires_at=?, status='active', starts_at=COALESCE(starts_at, ?), updated_at=? WHERE id=?",
    ).run(expires, nowIso(), nowIso(), row.id);
    audit({
      actorId: req.user.id,
      action: "domain.renew",
      entity: "domain",
      entityId: row.id,
      before: { expires_at: row.expires_at },
      after: { expires_at: expires, days },
      reason: req.body.note,
      ip: req.ip,
    });
    res.json({ expires_at: expires });
  },

  listStaff(req, res) {
    const mainId = db
      .prepare(
        "SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1",
      )
      .get()?.id;
    const staff = db
      .prepare(
        "SELECT id, name, email, role, status FROM users WHERE role IN ('admin','staff') ORDER BY name",
      )
      .all()
      .map((user) => ({ ...user, isMain: user.id === mainId }));
    res.json({ staff, mainAdminId: mainId ?? null });
  },

  async createStaff(req, res) {
    const { email, name, role } = req.body;
    const existing = usersRepo.findByEmail(email);
    let user;
    let promoted = false;
    if (!existing) {
      user = usersRepo.create({ email, name, role });
      await authService.sendActivation(user);
    } else {
      if (existing.role === "admin")
        throw new AppError(
          409,
          "ALREADY_ADMIN",
          "That person is already an admin.",
        );
      if (existing.role === role)
        throw new AppError(
          409,
          "ALREADY_TEAM",
          `That person is already ${role}.`,
        );
      promoted = true;
      db.prepare(
        "UPDATE users SET role=?, name=COALESCE(NULLIF(name,''),?), updated_at=? WHERE id=?",
      ).run(role, name, nowIso(), existing.id);
      user = usersRepo.findById(existing.id);
      if (!user.password_hash) await authService.sendActivation(user);
      else await sendEmail("roleGranted", user.email, { role }).catch(() => {});
    }
    audit({
      actorId: req.user.id,
      action: promoted ? "staff.promote" : "staff.create",
      entity: "user",
      entityId: user.id,
      before: promoted ? { role: existing.role } : undefined,
      after: { email: user.email, role },
      ip: req.ip,
    });
    res.status(201).json({ ok: true, promoted, role });
  },

  listPages(req, res) {
    res.json({
      pages: db
        .prepare(
          "SELECT slug, title, body, updated_at FROM pages ORDER BY slug",
        )
        .all(),
    });
  },
  savePage(req, res) {
    db.prepare(
      `INSERT INTO pages (slug,title,body,updated_at) VALUES (?,?,?,?)
      ON CONFLICT(slug) DO UPDATE SET title=excluded.title, body=excluded.body, updated_at=excluded.updated_at`,
    ).run(req.params.slug, req.body.title, req.body.body, nowIso());
    audit({
      actorId: req.user.id,
      action: "page.update",
      entity: "page",
      entityId: req.params.slug,
      ip: req.ip,
    });
    res.json({ ok: true });
  },
  auditLogs(req, res) {
    const { page, entity } = req.query;
    const logs = db
      .prepare(
        `SELECT a.id,a.action,a.entity,a.entity_id,a.reason,a.ip,a.created_at,u.email AS actor
      FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id WHERE (? IS NULL OR a.entity=?)
      ORDER BY a.id DESC LIMIT 50 OFFSET ?`,
      )
      .all(entity ?? null, entity ?? null, (page - 1) * 50);
    res.json({ logs });
  },

  stats(req, res) {
    const days = req.query.days;
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const n = (sql, ...values) => db.prepare(sql).get(...values).n;
    // Report revenue in the request currency because amount_received may use a
    // provider's converted currency.
    const series = db
      .prepare(
        `SELECT substr(p.verified_at,1,10) AS day,
      SUM(p.amount_expected) AS revenue,
        COUNT(DISTINCT CASE WHEN dr.source != 'invoice' THEN p.request_id END) AS requests
        FROM payments p JOIN development_requests dr ON dr.id = p.request_id
      WHERE p.status='confirmed' AND p.verified_at >= ? GROUP BY day`,
      )
      .all(since);
    const byDay = new Map(series.map((row) => [row.day, row]));
    const invoiceSeries = db
      .prepare(
        `SELECT substr(verified_at,1,10) AS day,
        SUM(amount_expected) AS revenue FROM invoice_payments
        WHERE status = 'confirmed' AND verified_at >= ? GROUP BY day`,
      )
      .all(since);
    for (const invoiceDay of invoiceSeries) {
      const current = byDay.get(invoiceDay.day) ?? {
        day: invoiceDay.day,
        revenue: 0,
        requests: 0,
      };
      byDay.set(invoiceDay.day, {
        ...current,
        revenue: current.revenue + invoiceDay.revenue,
      });
    }
    // Refunds are subtracted on the day they were recorded, not on the day of the original payment.
    // A reversed refund is simply not counted. Website refunds count only in the currency the request was
    // paid in (same rule as totals.revenue); a day with more refunds than sales is therefore negative.
    const refundSeries = [
      ...db
        .prepare(
          `SELECT substr(r.created_at,1,10) AS day, SUM(r.amount) AS refunded FROM request_refunds r
          WHERE r.reversed_at IS NULL AND r.created_at >= ?
            AND EXISTS (SELECT 1 FROM payments p WHERE p.request_id = r.request_id
                        AND p.status = 'confirmed' AND p.currency = r.currency)
          GROUP BY day`,
        )
        .all(since),
      ...db
        .prepare(
          `SELECT substr(created_at,1,10) AS day, SUM(amount) AS refunded FROM invoice_refunds
          WHERE reversed_at IS NULL AND created_at >= ? GROUP BY day`,
        )
        .all(since),
    ];
    for (const refundDay of refundSeries) {
      const current = byDay.get(refundDay.day) ?? {
        day: refundDay.day,
        revenue: 0,
        requests: 0,
      };
      byDay.set(refundDay.day, {
        ...current,
        revenue: current.revenue - refundDay.refunded,
      });
    }
    const daily = Array.from({ length: days }, (_, index) => {
      const day = new Date(Date.now() - (days - 1 - index) * 86_400_000)
        .toISOString()
        .slice(0, 10);
      return {
        day,
        revenue: byDay.get(day)?.revenue ?? 0,
        requests: byDay.get(day)?.requests ?? 0,
      };
    });
    const created = n(
      "SELECT COUNT(*) AS n FROM development_requests WHERE source != 'invoice' AND created_at >= ?",
      since,
    );
    const paid = n(
      `SELECT COUNT(DISTINCT p.request_id) AS n FROM payments p
      JOIN development_requests dr ON dr.id = p.request_id
      WHERE dr.source != 'invoice' AND p.status='confirmed' AND p.verified_at >= ?`,
      since,
    );
    res.json({
      totals: {
        revenue:
          n(`SELECT COALESCE(SUM(paid - refunds),0) AS n FROM (
          SELECT p.request_id, p.currency, SUM(p.amount_expected) AS paid,
          COALESCE((SELECT SUM(r.amount) FROM request_refunds r
            WHERE r.request_id = p.request_id AND r.currency = p.currency
            AND r.reversed_at IS NULL),0) AS refunds
          FROM payments p WHERE p.status='confirmed'
          GROUP BY p.request_id, p.currency
        )`) +
          n(`SELECT COALESCE(SUM(paid - refunds),0) AS n FROM (
          SELECT ip.invoice_id, SUM(ip.amount_expected) AS paid,
          COALESCE((SELECT SUM(r.amount) FROM invoice_refunds r
            WHERE r.invoice_id = ip.invoice_id AND r.reversed_at IS NULL),0) AS refunds
          FROM invoice_payments ip WHERE ip.status = 'confirmed'
          GROUP BY ip.invoice_id
        )`),
        requests: n(
          "SELECT COUNT(*) AS n FROM development_requests WHERE source != 'invoice'",
        ),
        customers: n("SELECT COUNT(*) AS n FROM users WHERE role='customer'"),
        templates: n(
          "SELECT COUNT(*) AS n FROM templates WHERE status != 'archived'",
        ),
        pendingPayments: n(
          "SELECT COUNT(*) AS n FROM development_requests WHERE source != 'invoice' AND status = 'awaiting_payment'",
        ),
        pendingInvoicePayments: n(
          "SELECT COUNT(*) AS n FROM invoices WHERE status IN ('awaiting_payment','confirm_payment')",
        ),
        needsReview: n(
          "SELECT COUNT(*) AS n FROM development_requests WHERE source != 'invoice' AND payment_confirmation_required = 1",
        ),
        pendingSetup: n(
          "SELECT COUNT(*) AS n FROM development_requests WHERE source != 'invoice' AND status IN ('submitted','reviewing','in_progress','awaiting_customer_feedback')",
        ),
        activeHosting: n(
          "SELECT COUNT(*) AS n FROM hosting_subscriptions WHERE status='active'",
        ),
        activeDomains: n(
          "SELECT COUNT(*) AS n FROM domain_subscriptions WHERE status='active'",
        ),
        hostingExpiringSoon: n(
          "SELECT COUNT(*) AS n FROM hosting_subscriptions WHERE status='active' AND expires_at IS NOT NULL AND expires_at < ?",
          addDays(30),
        ),
      },
      daily,
      conversion: { created, paid, rate: created ? paid / created : 0 },
      bestSellers: db
        .prepare(
          `SELECT json_extract(item.value,'$.templateName') AS name,
        COUNT(*) AS sales, SUM(json_extract(item.value,'$.lineTotal')) AS revenue
        FROM development_requests dr, json_each(dr.items_json) item WHERE dr.source='website' AND dr.created_at >= ?
        AND EXISTS (SELECT 1 FROM payments p WHERE p.request_id=dr.id AND p.status='confirmed')
        GROUP BY name ORDER BY sales DESC, revenue DESC LIMIT 5`,
        )
        .all(since),
      topCategories: db
        .prepare(
          `SELECT COALESCE(c.name,'Uncategorised') AS name, COUNT(*) AS sales,
        SUM(json_extract(item.value,'$.lineTotal')) AS revenue FROM development_requests dr,
        json_each(dr.items_json) item LEFT JOIN templates t ON t.id=json_extract(item.value,'$.templateId')
        LEFT JOIN categories c ON c.id=t.category_id WHERE dr.source='website' AND dr.created_at >= ?
        AND EXISTS (SELECT 1 FROM payments p WHERE p.request_id=dr.id AND p.status='confirmed')
        GROUP BY c.id ORDER BY sales DESC LIMIT 5`,
        )
        .all(since),
      paymentMethods: db
        .prepare(
          `SELECT provider, SUM(requests) AS requests, SUM(revenue) AS revenue FROM (
            SELECT p.provider, COUNT(DISTINCT p.request_id) AS requests,
              SUM(p.amount_expected) AS revenue FROM payments p
              JOIN development_requests dr ON dr.id = p.request_id
              WHERE dr.source != 'invoice' AND p.status='confirmed' AND p.verified_at >= ?
              GROUP BY p.provider
            UNION ALL
            SELECT provider, 0 AS requests, SUM(amount_expected) AS revenue
              FROM invoice_payments WHERE status='confirmed' AND verified_at >= ?
              GROUP BY provider
          ) GROUP BY provider`,
        )
        .all(since, since),
      recentRequests: db
        .prepare(
          `SELECT id,reference,email,total,currency,status,source,created_at
        FROM development_requests WHERE source != 'invoice' ORDER BY id DESC LIMIT 8`,
        )
        .all(),
      recentCustomers: db
        .prepare(
          "SELECT id,email,name,created_at FROM users WHERE role='customer' ORDER BY id DESC LIMIT 8",
        )
        .all(),
    });
  },
};
