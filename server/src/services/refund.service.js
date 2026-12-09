/**
 * Refunds as BOOKKEEPING ONLY (owner decision Q4, 2026-12-09).
 *
 * Staff record a refund that was already paid out to the customer by other means. Nothing is sent to a
 * payment provider, and payment / checkout rows are never changed: they keep recording what was received.
 *
 * Rules (brief §9.8):
 * - A refund belongs to exactly one purchased item: one website development request or one invoice.
 *   Other items bought in the same cart, and the cart payment itself, are never touched.
 * - Amounts are integer minor units in the item's own currency. The total of active (non-reversed)
 *   refunds can never exceed what that item was credited with (`amount_expected` of its settled payments;
 *   `amount_received` is not used because single card payments store it in the charged currency).
 * - Website requests: a refund that brings the refunded total up to the paid total marks the request
 *   `refunded`. Staff choose per refund whether the customer keeps access to project updates
 *   (`keepAccess`, default true). Invoices keep their status; their refunds are shown as totals.
 * - Coupon usage is not restored by a refund (assumption Q4-b).
 * - A refund can be reversed (recorded by mistake). Only the most recent active refund of an item can be
 *   reversed, so the status/access it changed can be restored exactly.
 * - Every change is written to the audit log inside the same transaction.
 */
import { db, tx } from "../db/connection.js";
import { AppError, notFound } from "../utils/errors.js";
import { audit } from "./audit.service.js";
import { sendEmail } from "./email/index.js";

const SETTLED_PAYMENT = "('confirmed','partially_refunded','refunded')";
const REASON_MAX = 500;
const nowIso = () => new Date().toISOString();

function validAmount(amount) {
  if (!Number.isSafeInteger(amount) || amount <= 0)
    throw new AppError(
      422,
      "INVALID_AMOUNT",
      "The refund amount must be a positive whole number of minor units (e.g. cents).",
      { fields: { amount: "Must be a positive integer." } },
    );
  return amount;
}

function validReason(reason) {
  const text = typeof reason === "string" ? reason.trim() : "";
  if (!text || text.length > REASON_MAX)
    throw new AppError(
      422,
      "INVALID_REASON",
      `A reason (1–${REASON_MAX} characters) is required for every refund record.`,
      { fields: { reason: "Required." } },
    );
  return text;
}

/** Paid / refunded / still refundable for one item, from its own payment and refund rows only. */
function totals(kind, id) {
  const { payments, refunds, key } = TABLES[kind];
  const paid = Number(
    db
      .prepare(
        `SELECT COALESCE(SUM(amount_expected), 0) AS n FROM ${payments}
         WHERE ${key} = ? AND status IN ${SETTLED_PAYMENT}`,
      )
      .get(id).n,
  );
  const refunded = Number(
    db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS n FROM ${refunds} WHERE ${key} = ? AND reversed_at IS NULL`,
      )
      .get(id).n,
  );
  return { paid, refunded, refundable: Math.max(0, paid - refunded) };
}

const TABLES = {
  request: { payments: "payments", refunds: "request_refunds", key: "request_id" },
  invoice: { payments: "invoice_payments", refunds: "invoice_refunds", key: "invoice_id" },
};

function checkRefundable(kind, id, amount) {
  const t = totals(kind, id);
  if (t.refundable <= 0)
    throw new AppError(
      422,
      "NOTHING_TO_REFUND",
      t.paid > 0
        ? "This item has already been refunded in full."
        : "Nothing has been paid for this item yet.",
    );
  if (amount > t.refundable)
    throw new AppError(
      422,
      "REFUND_EXCEEDS_PAID",
      "The refund is larger than the amount still refundable for this item.",
      { refundable: t.refundable, fields: { amount: `At most ${t.refundable}.` } },
    );
  return t;
}

function latestActiveRefund(table, key, id) {
  return db
    .prepare(
      `SELECT * FROM ${table} WHERE ${key} = ? AND reversed_at IS NULL ORDER BY id DESC LIMIT 1`,
    )
    .get(id);
}

// ---------------------------------------------------------------------------------------------
// Website development requests
// ---------------------------------------------------------------------------------------------

export const requestRefundSummary = (requestId) => totals("request", requestId);
export const listRequestRefunds = (requestId) => listRefunds("request", requestId);

/**
 * Records a refund against ONE website development request.
 * @returns {{refund: object, request: object, totals: object}}
 */
export function recordRequestRefund({
  requestId,
  amount,
  reason,
  keepAccess = true,
  notifyCustomer = false,
  actorId = null,
  ip = null,
}) {
  validAmount(amount);
  const text = validReason(reason);
  const result = tx(() => {
    const request = db
      .prepare("SELECT * FROM development_requests WHERE id = ?")
      .get(requestId);
    if (!request) throw notFound("Development request not found.");
    const before = checkRefundable("request", request.id, amount);

    const fullyRefunded = before.refunded + amount === before.paid;
    const newStatus = fullyRefunded ? "refunded" : request.status;
    const newAccess = keepAccess ? request.customer_access : 0;
    const statusBefore = newStatus !== request.status ? request.status : null;
    const accessBefore =
      newAccess !== request.customer_access ? request.customer_access : null;

    const refundId = Number(
      db
        .prepare(
          `INSERT INTO request_refunds
             (request_id, amount, currency, reason, keep_access, actor_id, status_before, access_before)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          request.id,
          amount,
          request.currency,
          text,
          keepAccess ? 1 : 0,
          actorId,
          statusBefore,
          accessBefore,
        ).lastInsertRowid,
    );
    if (statusBefore !== null || accessBefore !== null)
      db.prepare(
        "UPDATE development_requests SET status = ?, customer_access = ?, updated_at = ? WHERE id = ?",
      ).run(newStatus, newAccess, nowIso(), request.id);

    const after = totals("request", request.id);
    audit({
      actorId,
      action: "request.refund.record",
      entity: "development_request",
      entityId: request.id,
      before: { status: request.status, customer_access: request.customer_access, refunded: before.refunded },
      after: { status: newStatus, customer_access: newAccess, refunded: after.refunded, refund_id: refundId, amount },
      reason: text,
      ip,
    });
    return {
      refund: db.prepare("SELECT * FROM request_refunds WHERE id = ?").get(refundId),
      request: db.prepare("SELECT * FROM development_requests WHERE id = ?").get(request.id),
      totals: after,
      fullyRefunded,
    };
  });

  if (notifyCustomer) {
    const { request, refund, totals: t } = result;
    // Outside the transaction: an email failure must not undo the record (sendEmail logs failures).
    void sendEmail(
      "orderRefund",
      request.email,
      {
        orderNumber: request.reference,
        amountPaid: t.paid,
        amount: refund.amount,
        totalRefunded: t.refunded,
        orderTotal: request.total,
        currency: request.currency,
        reason: refund.reason,
        fullyRefunded: result.fullyRefunded,
        keepAccess: !!refund.keep_access,
      },
      { developmentRequestId: request.id },
    ).catch((error) => console.error("[refund email]", error));
  }
  return { refund: result.refund, request: result.request, totals: result.totals };
}

/** Reverses the most recent active refund of a request, restoring what that refund changed. */
export function reverseRequestRefund({ refundId, requestId = null, actorId = null, ip = null }) {
  return tx(() => {
    const refund = db.prepare("SELECT * FROM request_refunds WHERE id = ?").get(refundId);
    // When the caller names the request (HTTP routes always do), the refund must belong to it.
    if (!refund || (requestId !== null && refund.request_id !== requestId))
      throw notFound("Refund not found.");
    if (refund.reversed_at)
      throw new AppError(409, "ALREADY_REVERSED", "This refund has already been reversed.");
    const latest = latestActiveRefund("request_refunds", "request_id", refund.request_id);
    if (latest.id !== refund.id)
      throw new AppError(
        409,
        "NOT_LATEST_REFUND",
        "Only the most recent refund of this request can be reversed. Reverse the later ones first.",
      );
    const request = db
      .prepare("SELECT * FROM development_requests WHERE id = ?")
      .get(refund.request_id);

    // Restore only what this refund changed, and only if nobody has changed it since.
    const status =
      refund.status_before !== null && request.status === "refunded"
        ? refund.status_before
        : request.status;
    const access =
      refund.access_before !== null && request.customer_access === 0
        ? refund.access_before
        : request.customer_access;

    const now = nowIso();
    db.prepare(
      "UPDATE request_refunds SET reversed_at = ?, reversed_by = ? WHERE id = ?",
    ).run(now, actorId, refund.id);
    if (status !== request.status || access !== request.customer_access)
      db.prepare(
        "UPDATE development_requests SET status = ?, customer_access = ?, updated_at = ? WHERE id = ?",
      ).run(status, access, now, request.id);

    audit({
      actorId,
      action: "request.refund.reverse",
      entity: "development_request",
      entityId: request.id,
      before: { status: request.status, customer_access: request.customer_access },
      after: { status, customer_access: access, refund_id: refund.id },
      ip,
    });
    return {
      refund: db.prepare("SELECT * FROM request_refunds WHERE id = ?").get(refund.id),
      request: db.prepare("SELECT * FROM development_requests WHERE id = ?").get(request.id),
      totals: totals("request", request.id),
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Standalone invoices (hosting, domains, custom invoices)
// ---------------------------------------------------------------------------------------------

export const invoiceRefundSummary = (invoiceId) => totals("invoice", invoiceId);

/** Active and reversed refunds of one item, newest first. `can_reverse` marks the only one that may be reversed. */
function listRefunds(kind, id) {
  const { refunds, key } = TABLES[kind];
  const rows = db
    .prepare(
      `SELECT r.*, u.name AS actor_name, u.email AS actor_email
       FROM ${refunds} r LEFT JOIN users u ON u.id = r.actor_id
       WHERE r.${key} = ? ORDER BY r.id DESC`,
    )
    .all(id);
  const latestId = rows.find((row) => !row.reversed_at)?.id;
  return rows.map((row) => ({ ...row, can_reverse: row.id === latestId }));
}

export const listInvoiceRefunds = (invoiceId) => listRefunds("invoice", invoiceId);

/** Records a refund against ONE invoice. The invoice and its payments keep their status. */
export function recordInvoiceRefund({ invoiceId, amount, reason, actorId = null, ip = null }) {
  validAmount(amount);
  const text = validReason(reason);
  return tx(() => {
    const invoice = db.prepare("SELECT * FROM invoices WHERE id = ?").get(invoiceId);
    if (!invoice) throw notFound("Invoice not found.");
    const before = checkRefundable("invoice", invoice.id, amount);
    const refundId = Number(
      db
        .prepare(
          `INSERT INTO invoice_refunds (invoice_id, amount, currency, reason, actor_id)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(invoice.id, amount, invoice.currency, text, actorId).lastInsertRowid,
    );
    const after = totals("invoice", invoice.id);
    audit({
      actorId,
      action: "invoice.refund.record",
      entity: "invoice",
      entityId: invoice.id,
      before: { refunded: before.refunded },
      after: { refunded: after.refunded, refund_id: refundId, amount },
      reason: text,
      ip,
    });
    return {
      refund: db.prepare("SELECT * FROM invoice_refunds WHERE id = ?").get(refundId),
      totals: after,
    };
  });
}

/** Reverses the most recent active refund of an invoice. */
export function reverseInvoiceRefund({ refundId, invoiceId = null, actorId = null, ip = null }) {
  return tx(() => {
    const refund = db.prepare("SELECT * FROM invoice_refunds WHERE id = ?").get(refundId);
    if (!refund || (invoiceId !== null && refund.invoice_id !== invoiceId))
      throw notFound("Refund not found.");
    if (refund.reversed_at)
      throw new AppError(409, "ALREADY_REVERSED", "This refund has already been reversed.");
    if (latestActiveRefund("invoice_refunds", "invoice_id", refund.invoice_id).id !== refund.id)
      throw new AppError(
        409,
        "NOT_LATEST_REFUND",
        "Only the most recent refund of this invoice can be reversed. Reverse the later ones first.",
      );
    db.prepare(
      "UPDATE invoice_refunds SET reversed_at = ?, reversed_by = ? WHERE id = ?",
    ).run(nowIso(), actorId, refund.id);
    audit({
      actorId,
      action: "invoice.refund.reverse",
      entity: "invoice",
      entityId: refund.invoice_id,
      after: { refund_id: refund.id },
      ip,
    });
    return {
      refund: db.prepare("SELECT * FROM invoice_refunds WHERE id = ?").get(refund.id),
      totals: totals("invoice", refund.invoice_id),
    };
  });
}
