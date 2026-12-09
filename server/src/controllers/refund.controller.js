/**
 * Admin refund endpoints (owner decision Q4: refunds are bookkeeping only; see services/refund.service.js).
 * Recording is open to staff and admins; reversing is admin-only (owner decision Q4-e). All routes sit behind the global CSRF check. The service owns the rules and the
 * transaction; this file only validates input and shapes the response.
 *
 *   POST /admin/development-requests/:id/refunds                    record a refund against one website request
 *   POST /admin/development-requests/:id/refunds/:refundId/reverse  reverse its most recent refund
 *   POST /admin/invoices/:id/refunds                                record a refund against one invoice
 *   POST /admin/invoices/:id/refunds/:refundId/reverse              reverse its most recent refund
 *
 * Amounts are integer minor units in the item's own currency. The refunds list and totals for an item
 * come with the item's admin detail response (customRequest `detail`, invoice `adminDetail`).
 */
import { z } from "zod";
import {
  listInvoiceRefunds,
  listRequestRefunds,
  recordInvoiceRefund,
  recordRequestRefund,
  reverseInvoiceRefund,
  reverseRequestRefund,
} from "../services/refund.service.js";

const id = z.number().int().positive();
const amount = z.number().int().positive().max(1_000_000_000_00);
// Trimming happens here; the service re-checks that the trimmed reason is not empty.
const reason = z.string().trim().min(1, "Required.").max(500);

export const refundSchemas = {
  itemParams: z.object({ id: z.coerce.number().pipe(id) }),
  reverseParams: z.object({
    id: z.coerce.number().pipe(id),
    refundId: z.coerce.number().pipe(id),
  }),
  recordRequest: z
    .object({
      amount,
      reason,
      keepAccess: z.boolean().default(true),
      notifyCustomer: z.boolean().default(false),
    })
    .strict(),
  recordInvoice: z.object({ amount, reason }).strict(),
};

const actor = (req) => ({ actorId: req.user.id, ip: req.ip });

// Never hand back the whole row: it carries the encrypted customer access info.
const requestView = ({ id, reference, status, customer_access, updated_at }) => ({
  id,
  reference,
  status,
  customer_access,
  updated_at,
});
const requestResult = ({ request, ...rest }, requestId) => ({
  ...rest,
  request: requestView(request),
  refunds: listRequestRefunds(requestId),
});

export const refundController = {
  recordRequest(req, res) {
    const result = recordRequestRefund({
      requestId: req.params.id,
      ...req.body,
      ...actor(req),
    });
    res.status(201).json(requestResult(result, req.params.id));
  },

  reverseRequest(req, res) {
    const result = reverseRequestRefund({
      refundId: req.params.refundId,
      requestId: req.params.id,
      ...actor(req),
    });
    res.json(requestResult(result, req.params.id));
  },

  recordInvoice(req, res) {
    const result = recordInvoiceRefund({
      invoiceId: req.params.id,
      ...req.body,
      ...actor(req),
    });
    res.status(201).json({ ...result, refunds: listInvoiceRefunds(req.params.id) });
  },

  reverseInvoice(req, res) {
    const result = reverseInvoiceRefund({
      refundId: req.params.refundId,
      invoiceId: req.params.id,
      ...actor(req),
    });
    res.json({ ...result, refunds: listInvoiceRefunds(req.params.id) });
  },
};
