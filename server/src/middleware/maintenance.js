/**
 * Maintenance-mode gate: blocks the public API except login, payment, request-access and account
 * routes; staff always pass.
 */
import { settingsRepo } from "../repositories/settings.repo.js";
import { AppError } from "../utils/errors.js";

const AVAILABLE_PATHS = new Set([
  "/health",
  "/settings/public",
  "/auth/me",
  "/auth/login",
  "/auth/logout",
  "/auth/verify-email",
  "/auth/resend-verification",
  "/auth/forgot-password",
  "/auth/reset-password",
  "/checkout/options",
  "/invoices/access",
  "/invoices/quote",
  "/invoices/pay",
  "/invoices/crypto-submitted",
  "/invoices/crypto-retry",
  "/development-requests/status",
  "/development-requests/access",
  "/development-requests/payment-access",
  "/development-requests/payment-quote",
  "/development-requests/payment-pay",
  "/development-requests/request-access",
  "/development-requests/crypto-start",
  "/development-requests/crypto-submitted",
  "/development-requests/crypto-retry",
  "/internal/run-jobs",
]);

const DEFAULT_MESSAGE =
  "We are making a few improvements. Please check back soon.";

export function maintenanceGuard(req, res, next) {
  if (settingsRepo.get("maintenance_mode", "0") !== "1") return next();
  if (["admin", "staff"].includes(req.user?.role)) return next();

  const path = req.originalUrl.split("?")[0].replace(/^\/api(?=\/|$)/, "");
  if (
    AVAILABLE_PATHS.has(path) ||
    path === "/account" ||
    path.startsWith("/account/")
  )
    return next();

  const message =
    settingsRepo.get("maintenance_message")?.trim() || DEFAULT_MESSAGE;
  next(new AppError(503, "MAINTENANCE_MODE", message));
}
