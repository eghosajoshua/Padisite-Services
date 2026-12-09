/**
 * All /api/admin routes. Every route requires a staff/admin session; destructive ones are
 * admin-only. Async handlers MUST be wrapped in asyncHandler.
 */
import { Router } from "express";
import { requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../utils/errors.js";
import { imageUpload } from "../services/storage.service.js";
import {
  adminCatalogController as tc,
  adminCatalogSchemas as ts,
  templateSchema,
} from "../controllers/adminCatalog.controller.js";
import { ops, opsSchemas as os } from "../controllers/adminOps.controller.js";
import {
  adminEmailController,
  adminEmailSchemas,
} from "../controllers/adminEmail.controller.js";
import {
  invoiceController,
  invoiceCreateSchema,
  invoicePaymentDecisionSchema,
  invoicePaymentParams,
} from "../controllers/invoice.controller.js";
import { refundController, refundSchemas } from "../controllers/refund.controller.js";
import {
  adminSettings,
  settingsSchema,
} from "../controllers/adminSettings.controller.js";
import {
  customRequestController,
  customRequestSchemas,
} from "../controllers/customRequest.controller.js";
import {
  crud,
  crudSchemas,
  categoryOrderSchema,
  reorderCategories,
  hostingPlanOrderSchema,
  reorderHostingPlans,
  resourceNames,
  categoryImage,
} from "../controllers/adminCrud.controller.js";

const r = Router();
const staff = requireRole("admin", "staff");
const adminOnly = requireRole("admin");
r.use(staff);

// ---- templates ----
r.get("/templates", validate(ts.list, "query"), tc.list);
r.post("/templates", validate(templateSchema), tc.create);
r.get("/rate-card", tc.rateCard);
r.post("/templates/adjust-prices", validate(ts.adjustPrices), tc.adjustPrices);
r.get("/templates/:id", validate(ts.id, "params"), tc.get);
r.put(
  "/templates/:id",
  validate(ts.id, "params"),
  validate(templateSchema),
  tc.update,
);
r.delete("/templates/:id", validate(ts.id, "params"), tc.remove);
r.post(
  "/templates/:id/images",
  validate(ts.id, "params"),
  imageUpload.array("images", 10),
  asyncHandler(tc.addImages),
);
r.put(
  "/templates/:id/images/order",
  validate(ts.id, "params"),
  validate(ts.imageOrder),
  tc.reorderImages,
);
r.patch(
  "/template-images/:id",
  validate(ts.id, "params"),
  validate(ts.imageKind),
  tc.setImageKind,
);
r.delete("/template-images/:id", validate(ts.id, "params"), tc.deleteImage);

// ---- simple resources (categories, hosting plans, coupons) ----
r.put("/categories/order", validate(categoryOrderSchema), reorderCategories);
r.put(
  "/hosting-plans/order",
  validate(hostingPlanOrderSchema),
  reorderHostingPlans,
);
for (const name of resourceNames) {
  const c = crud(name);
  r.get(`/${name}`, c.list);
  r.post(`/${name}`, validate(crudSchemas[name]), c.create);
  r.get(`/${name}/:id`, validate(ts.id, "params"), c.get);
  r.put(
    `/${name}/:id`,
    validate(ts.id, "params"),
    validate(crudSchemas[name]),
    c.update,
  );
  r.delete(`/${name}/:id`, validate(ts.id, "params"), c.remove);
}
r.post(
  "/categories/:id/image",
  validate(ts.id, "params"),
  imageUpload.array("images", 1),
  asyncHandler(categoryImage.upload),
);

// ---- website development requests ----
r.get(
  "/development-requests",
  validate(customRequestSchemas.listQuery, "query"),
  customRequestController.list,
);
r.get(
  "/development-requests/:id",
  validate(customRequestSchemas.idParam, "params"),
  customRequestController.detail,
);
r.delete(
  "/development-requests/:id",
  validate(customRequestSchemas.idParam, "params"),
  customRequestController.deleteAdmin,
);
r.post(
  "/development-requests/:id/quote",
  validate(customRequestSchemas.idParam, "params"),
  validate(customRequestSchemas.combinedQuote),
  asyncHandler(customRequestController.sendCombinedQuote),
);
r.post(
  "/development-requests/:id/payment-links",
  validate(customRequestSchemas.idParam, "params"),
  validate(customRequestSchemas.paymentLinks),
  customRequestController.paymentLinks,
);
r.patch(
  "/development-requests/:id",
  validate(customRequestSchemas.idParam, "params"),
  validate(customRequestSchemas.patch),
  asyncHandler(customRequestController.patch),
);
r.post(
  "/development-requests/:id/payments/:paymentId/decision",
  adminOnly,
  validate(customRequestSchemas.paymentActionParams, "params"),
  validate(customRequestSchemas.paymentDecision),
  asyncHandler(customRequestController.paymentDecision),
);
r.post(
  "/development-requests/:id/refunds",
  validate(refundSchemas.itemParams, "params"),
  validate(refundSchemas.recordRequest),
  refundController.recordRequest,
);
r.post(
  "/development-requests/:id/refunds/:refundId/reverse",
  adminOnly,
  validate(refundSchemas.reverseParams, "params"),
  refundController.reverseRequest,
);

// ---- customers, invoices, hosting and domains ----
r.get("/customers", validate(os.customers, "query"), ops.listCustomers);
r.get(
  "/customers/export",
  adminOnly,
  validate(os.customerExport, "query"),
  ops.exportCustomerEmails,
);
r.get("/customers/:id", validate(os.id, "params"), ops.getCustomer);
r.get("/invoices", invoiceController.list);
r.get("/invoices/recipients", invoiceController.recipients);
r.get(
  "/invoices/:id",
  validate(os.id, "params"),
  invoiceController.adminDetail,
);
r.post(
  "/invoices",
  validate(invoiceCreateSchema),
  asyncHandler(invoiceController.create),
);
r.post(
  "/invoices/:id/resend",
  validate(os.id, "params"),
  asyncHandler(invoiceController.resend),
);
r.post("/invoices/:id/link", validate(os.id, "params"), invoiceController.link);
r.post(
  "/invoices/:id/payments/:paymentId/decision",
  adminOnly,
  validate(invoicePaymentParams, "params"),
  validate(invoicePaymentDecisionSchema),
  asyncHandler(invoiceController.paymentDecision),
);
r.post(
  "/invoices/:id/refunds",
  validate(refundSchemas.itemParams, "params"),
  validate(refundSchemas.recordInvoice),
  refundController.recordInvoice,
);
r.post(
  "/invoices/:id/refunds/:refundId/reverse",
  adminOnly,
  validate(refundSchemas.reverseParams, "params"),
  refundController.reverseInvoice,
);
r.delete(
  "/invoices/:id",
  adminOnly,
  validate(os.id, "params"),
  invoiceController.deleteAdmin,
);
r.get("/hosting", validate(os.hostList, "query"), ops.listHosting);
r.patch(
  "/hosting/:id",
  validate(os.id, "params"),
  validate(os.hostPatch),
  ops.patchHosting,
);
r.post(
  "/hosting/:id/renew",
  validate(os.id, "params"),
  validate(os.renew),
  ops.renewHosting,
);
r.delete(
  "/hosting/:id",
  adminOnly,
  validate(os.id, "params"),
  ops.deleteHosting,
);
r.get("/domains", validate(os.domainList, "query"), ops.listDomains);
r.patch(
  "/domains/:id",
  validate(os.id, "params"),
  validate(os.domainPatch),
  ops.patchDomain,
);
r.post(
  "/domains/:id/renew",
  validate(os.id, "params"),
  validate(os.renew),
  ops.renewDomain,
);
r.delete(
  "/domains/:id",
  adminOnly,
  validate(os.id, "params"),
  ops.deleteDomain,
);

// ---- team, legal pages and audit ----
r.get("/staff", ops.listStaff);
r.post("/staff", adminOnly, validate(os.staff), asyncHandler(ops.createStaff));
r.get("/pages", ops.listPages);
r.put(
  "/pages/:slug",
  validate(os.slug, "params"),
  validate(os.page),
  ops.savePage,
);
r.get("/audit-logs", adminOnly, validate(os.audit, "query"), ops.auditLogs);
r.get("/stats", validate(os.stats, "query"), ops.stats);
r.get(
  "/emails",
  adminOnly,
  validate(adminEmailSchemas.list, "query"),
  adminEmailController.list,
);
r.get(
  "/emails/:id",
  adminOnly,
  validate(os.id, "params"),
  adminEmailController.get,
);
r.post(
  "/emails/:id/resend",
  adminOnly,
  validate(os.id, "params"),
  asyncHandler(adminEmailController.resend),
);

// ---- settings (admins only; secrets are write-only) ----
r.get("/settings", adminOnly, adminSettings.get);
r.put("/settings", adminOnly, validate(settingsSchema), adminSettings.update);
r.get(
  "/settings/backup",
  adminOnly,
  asyncHandler(adminSettings.downloadBackup),
);
r.post(
  "/settings/telegram/test",
  adminOnly,
  asyncHandler(adminSettings.testTelegram),
);
r.post(
  "/settings/visitor-telegram/test",
  adminOnly,
  asyncHandler(adminSettings.testVisitorTelegram),
);
r.post(
  "/settings/logo",
  adminOnly,
  imageUpload.array("images", 1),
  asyncHandler(adminSettings.image("logo_path")),
);
r.post(
  "/settings/logo-dark",
  adminOnly,
  imageUpload.array("images", 1),
  asyncHandler(adminSettings.image("logo_dark_path")),
);
r.post(
  "/settings/favicon",
  adminOnly,
  imageUpload.array("images", 1),
  asyncHandler(adminSettings.image("favicon_path")),
);
r.post(
  "/settings/crypto-wallet-icon",
  adminOnly,
  imageUpload.array("images", 1),
  asyncHandler(adminSettings.uploadCryptoWalletIcon),
);

export { adminOnly };
export default r;
