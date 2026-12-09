import { db } from "../db/connection.js";
import { env } from "../config/env.js";
import { usersRepo } from "../repositories/users.repo.js";
import { sendEmail } from "./email/index.js";
import { createDevelopmentRequestToken } from "./accessToken.service.js";
import { getDevelopmentRequestDetail } from "./order.service.js";
import { authService } from "./auth.service.js";
import { notifyTelegram } from "./telegram.service.js";
import { formatMoney } from "../utils/money.js";

const METHOD = {
  flutterwave: "Card / bank (Flutterwave)",
  manual_crypto: "Cryptocurrency",
};

export function orderEmailData(requestId) {
  const request = getDevelopmentRequestDetail(requestId);
  return {
    orderNumber: request.reference,
    total: request.total,
    currency: request.currency,
    email: request.email,
    method: request.payment
      ? (METHOD[request.payment.provider] ?? "Cryptocurrency")
      : "Payment",
    items: request.items.map((item) => ({
      name: item.template_name,
      services: item.services.map((service) => service.name),
    })),
    raw: request,
  };
}

export async function notifyDepositReceived(requestId, amountPaid, balanceDue) {
  try {
    const request = db
      .prepare("SELECT * FROM development_requests WHERE id = ?")
      .get(requestId);
    if (!request) return;
    const detail = orderEmailData(requestId);
    const user = request.user_id ? usersRepo.findById(request.user_id) : null;
    const needsAccount = !!user && !user.password_hash;
    const accessUrl = `${env.APP_URL}/request?token=${encodeURIComponent(createDevelopmentRequestToken(requestId, 72))}`;
    await sendEmail(
      "orderDepositReceived",
      request.email,
      {
        order: detail,
        amountPaid,
        balanceDue,
        accessUrl,
        dashboardUrl: `${env.APP_URL}/account`,
        needsAccount,
      },
      { developmentRequestId: requestId },
    );
    if (needsAccount) await authService.sendActivation(user);
  } catch (error) {
    console.error("[notifyDepositReceived]", error);
  }
}

export async function notifyPaid(requestId) {
  try {
    const claimed = db
      .prepare(
        `UPDATE development_requests SET paid_email_sent_at = ?
      WHERE id = ? AND paid_email_sent_at IS NULL AND status NOT IN ('cancelled','refunded')`,
      )
      .run(new Date().toISOString(), requestId);
    if (claimed.changes !== 1) return;
    const request = db
      .prepare("SELECT * FROM development_requests WHERE id = ?")
      .get(requestId);
    if (!request) return;
    void notifyTelegram(
      "development_request_paid",
      `Development request paid\nReference: ${request.reference}\nCustomer: ${request.email}\nTotal: ${formatMoney(request.total, request.currency)}`,
    );
    const detail = orderEmailData(requestId);
    const user = request.user_id ? usersRepo.findById(request.user_id) : null;
    const needsAccount = !!user && !user.password_hash;
    const accessUrl = `${env.APP_URL}/request?token=${encodeURIComponent(createDevelopmentRequestToken(requestId, 72))}`;
    await sendEmail(
      "orderPaid",
      request.email,
      {
        order: detail,
        accessUrl,
        dashboardUrl: `${env.APP_URL}/account`,
        needsAccount,
      },
      { developmentRequestId: requestId },
    );
    if (needsAccount) await authService.sendActivation(user);
  } catch (error) {
    console.error("[notifyPaid]", error);
  }
}

export async function notifyCryptoPaymentSubmitted(requestId) {
  try {
    const request = db
      .prepare("SELECT reference, email FROM development_requests WHERE id = ?")
      .get(requestId);
    if (!request) return;
    await sendEmail(
      "cryptoPaymentSubmitted",
      request.email,
      { orderNumber: request.reference },
      { developmentRequestId: requestId },
    );
  } catch (error) {
    console.error("[notifyCryptoPaymentSubmitted]", error);
  }
}

export async function notifyFailed(requestId, reason) {
  try {
    const claimed = db
      .prepare(
        "UPDATE development_requests SET failed_email_sent_at = ? WHERE id = ? AND failed_email_sent_at IS NULL",
      )
      .run(new Date().toISOString(), requestId);
    if (claimed.changes !== 1) return;
    const request = db
      .prepare("SELECT reference, email FROM development_requests WHERE id = ?")
      .get(requestId);
    if (!request) return;
    void notifyTelegram(
      "development_request_payment_failed",
      `Payment ${reason}\nRequest: ${request.reference}\nCustomer: ${request.email}`,
    );
    await sendEmail(
      "paymentFailed",
      request.email,
      { orderNumber: request.reference, reason, retryUrl: `${env.APP_URL}/` },
      { developmentRequestId: requestId },
    );
  } catch (error) {
    console.error("[notifyFailed]", error);
  }
}
