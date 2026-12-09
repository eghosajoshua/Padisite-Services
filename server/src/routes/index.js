/**
 * Public and customer API routes (/api): catalog, checkout, development-request access, auth and
 * /account.
 */
import { Router } from "express";
import { authController } from "../controllers/auth.controller.js";
import { accountController } from "../controllers/account.controller.js";
import {
  adminController,
  adminSchemas,
} from "../controllers/admin.controller.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { authLimiter, emailLimiter } from "../middleware/rateLimit.js";
import { asyncHandler } from "../utils/errors.js";
import { db } from "../db/connection.js";
import { notFound } from "../utils/errors.js";
import { settingsRepo } from "../repositories/settings.repo.js";
import { depositPercent } from "../services/payment/config.js";
import * as v from "../validators/auth.validators.js";
import {
  catalogController,
  catalogSchemas,
} from "../controllers/catalog.controller.js";
import adminRoutes from "./admin.routes.js";
import { checkoutController } from "../controllers/checkout.controller.js";
import {
  requestPaymentController,
  requestPaymentQuoteSchema,
  requestPaymentPaySchema,
} from "../controllers/requestPayment.controller.js";
import {
  invoiceController,
  invoiceCryptoSchema,
  invoiceQuoteSchema,
  invoicePaySchema,
} from "../controllers/invoice.controller.js";
import {
  customerController,
  customerSchemas,
} from "../controllers/customer.controller.js";
import {
  quoteSchema,
  payBase,
  cryptoSubmittedSchema,
  cryptoStartSchema,
  cryptoRetrySchema,
  tokenQuery,
  accessEmail,
} from "../validators/checkout.validators.js";
import { rateLimitCheckout } from "../middleware/rateLimit.js";
import { runAllJobs } from "../jobs/index.js";
import { env } from "../config/env.js";
import { safeEqual } from "../utils/crypto.js";
import {
  visitorController,
  visitorTrackSchema,
} from "../controllers/visitor.controller.js";
import {
  customRequestController,
  customRequestSchemas,
} from "../controllers/customRequest.controller.js";
import { visitorLimiter } from "../middleware/rateLimit.js";

const r = Router();

// ---- public ----
r.get("/health", (req, res) => res.json({ ok: true }));
r.get("/settings/public", (req, res) => {
  const values = settingsRepo.getPublic([
    "site_name",
    "maintenance_mode",
    "maintenance_message",
    "logo_path",
    "logo_dark_path",
    "favicon_path",
    "contact_email",
    "support_info",
    "template_store_url",
    "base_currency",
    "tawk_property_id",
    "tawk_widget_id",
    "whatsapp_number",
    "social_facebook",
    "social_twitter",
    "social_instagram",
    "social_linkedin",
    "social_youtube",
    "seo_title",
    "seo_description",
    "visitor_alerts_enabled",
    "deposit_percent",
  ]);
  values.deposit_percent = depositPercent();
  values.visitor_alerts_enabled =
    settingsRepo.get("visitor_alerts_enabled") === "1";
  values.maintenance_mode = values.maintenance_mode === "1";
  res.json(values);
});

r.post(
  "/visitors/track",
  visitorLimiter,
  validate(visitorTrackSchema),
  visitorController.track,
);

r.get("/pages/:slug", (req, res) => {
  const page = db
    .prepare("SELECT slug, title, body, updated_at FROM pages WHERE slug = ?")
    .get(req.params.slug);
  if (!page) throw notFound("Page not found.");
  res.json(page);
});

r.post(
  "/development-requests",
  validate(customRequestSchemas.submit),
  asyncHandler(customRequestController.submit),
);
r.get("/categories", catalogController.categories);
r.get("/hosting-plans", catalogController.hostingPlans);
r.get("/domain-plans", catalogController.domainPlans);
r.get(
  "/templates",
  validate(catalogSchemas.list, "query"),
  catalogController.list,
);
r.get(
  "/templates/:slug",
  validate(catalogSchemas.slug, "params"),
  catalogController.detail,
);

// Lets an external scheduler (cPanel cron) run the background jobs on hosts that put idle apps to sleep.
// Disabled unless CRON_SECRET is set; answers 404 on any bad key so it cannot be probed.
r.post(
  "/internal/run-jobs",
  asyncHandler(async (req, res) => {
    const given = req.get("x-cron-key") ?? "";
    if (!env.CRON_SECRET || !safeEqual(given, env.CRON_SECRET))
      throw notFound();
    await runAllJobs();
    res.json({ ok: true });
  }),
);

// ---- auth ----
r.get("/auth/me", authController.me);
r.post(
  "/auth/register",
  authLimiter,
  emailLimiter,
  validate(v.registerSchema),
  asyncHandler(authController.register),
);
r.post(
  "/auth/login",
  authLimiter,
  validate(v.loginSchema),
  asyncHandler(authController.login),
);
r.post("/auth/logout", authController.logout);
r.post(
  "/auth/verify-email",
  authLimiter,
  validate(v.tokenSchema),
  authController.verifyEmail,
);
r.post(
  "/auth/resend-verification",
  emailLimiter,
  validate(v.emailOnlySchema),
  asyncHandler(authController.resendVerification),
);
r.post(
  "/auth/forgot-password",
  emailLimiter,
  validate(v.emailOnlySchema),
  asyncHandler(authController.forgotPassword),
);
r.post(
  "/auth/reset-password",
  authLimiter,
  validate(v.resetSchema),
  asyncHandler(authController.resetPassword),
);

// ---- checkout & guest order access ----
r.get("/checkout/options", asyncHandler(checkoutController.options));
r.get(
  "/invoices/access",
  validate(tokenQuery, "query"),
  asyncHandler(invoiceController.access),
);
r.post(
  "/invoices/quote",
  validate(invoiceQuoteSchema),
  asyncHandler(invoiceController.quote),
);
r.post(
  "/invoices/pay",
  rateLimitCheckout,
  validate(invoicePaySchema),
  asyncHandler(invoiceController.pay),
);
r.get(
  "/development-requests/payment-access",
  validate(tokenQuery, "query"),
  requestPaymentController.access,
);
r.post(
  "/development-requests/payment-quote",
  validate(requestPaymentQuoteSchema),
  asyncHandler(requestPaymentController.quote),
);
r.post(
  "/development-requests/payment-pay",
  rateLimitCheckout,
  validate(requestPaymentPaySchema),
  asyncHandler(requestPaymentController.pay),
);
r.post(
  "/invoices/crypto-submitted",
  rateLimitCheckout,
  validate(invoiceCryptoSchema),
  invoiceController.cryptoSubmitted,
);
r.post(
  "/invoices/crypto-retry",
  rateLimitCheckout,
  validate(invoiceCryptoSchema),
  invoiceController.cryptoRetry,
);
r.post(
  "/checkout/quote",
  validate(quoteSchema),
  asyncHandler(checkoutController.quote),
);
r.post(
  "/checkout/pay",
  rateLimitCheckout,
  validate(payBase),
  asyncHandler(checkoutController.pay),
);
r.get(
  "/development-requests/status",
  validate(tokenQuery, "query"),
  asyncHandler(checkoutController.status),
);
r.post(
  "/development-requests/crypto-start",
  rateLimitCheckout,
  validate(cryptoStartSchema),
  asyncHandler(checkoutController.cryptoStart),
);
r.post(
  "/development-requests/crypto-submitted",
  rateLimitCheckout,
  validate(cryptoSubmittedSchema),
  asyncHandler(checkoutController.cryptoSubmitted),
);
r.post(
  "/development-requests/crypto-retry",
  rateLimitCheckout,
  validate(cryptoRetrySchema),
  asyncHandler(checkoutController.cryptoRetry),
);
r.get(
  "/development-requests/access",
  validate(tokenQuery, "query"),
  checkoutController.access,
);
r.post(
  "/development-requests/request-access",
  emailLimiter,
  validate(accessEmail),
  asyncHandler(checkoutController.requestAccess),
);
r.get(
  "/development-requests/:reference",
  validate(customRequestSchemas.referenceParam, "params"),
  customRequestController.publicStatus,
);

// ---- customer development requests ----
r.get(
  "/account/development-requests",
  requireAuth,
  customerController.requests,
);
r.get(
  "/account/development-requests/:reference",
  requireAuth,
  validate(customerSchemas.requestReference, "params"),
  customerController.request,
);
r.delete(
  "/account/development-requests/:id",
  requireAuth,
  validate(customRequestSchemas.idParam, "params"),
  asyncHandler(customRequestController.deleteOwn),
);
r.get("/account/services", requireAuth, customerController.services);
r.get("/account/invoices", requireAuth, invoiceController.accountList);
r.get(
  "/account/invoices/:id",
  requireAuth,
  validate(customerSchemas.idParam, "params"),
  invoiceController.accountDetail,
);
r.delete(
  "/account/invoices/:id",
  requireAuth,
  validate(customerSchemas.idParam, "params"),
  invoiceController.deleteOwn,
);

r.patch(
  "/account/profile",
  requireAuth,
  validate(v.profileSchema),
  accountController.updateProfile,
);
r.post(
  "/account/change-email",
  requireAuth,
  authLimiter,
  validate(v.changeEmailSchema),
  asyncHandler(accountController.changeEmail),
);
r.post(
  "/account/change-password",
  requireAuth,
  authLimiter,
  validate(v.changePasswordSchema),
  asyncHandler(accountController.changePassword),
);

// ---- admin / staff ----
const admin = Router();
admin.use(requireRole("admin", "staff"));
admin.get("/ping", adminController.ping);
admin.get(
  "/users",
  validate(adminSchemas.listQuery, "query"),
  adminController.listUsers,
);
admin.patch(
  "/users/:id/status",
  requireRole("admin"),
  validate(adminSchemas.idParam, "params"),
  validate(adminSchemas.statusBody),
  adminController.setUserStatus,
);
admin.delete(
  "/staff/:id",
  requireRole("admin"),
  validate(adminSchemas.idParam, "params"),
  adminController.deleteStaff,
);
admin.patch(
  "/staff/:id/role",
  requireRole("admin"),
  validate(adminSchemas.idParam, "params"),
  validate(adminSchemas.roleBody),
  adminController.setStaffRole,
);
admin.use(adminRoutes);
r.use("/admin", admin);

export default r;
