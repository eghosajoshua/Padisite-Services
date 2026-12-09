import { z } from "zod";
import { db } from "../db/connection.js";
import {
  bindDevelopmentRequestTokenToPayment,
  developmentRequestFromToken,
} from "../services/accessToken.service.js";
import { availableProviders, startPayment } from "../services/payment/index.js";
import { providerConfig } from "../services/payment/config.js";
import { signFxQuote } from "../services/payment/fxQuote.service.js";
import * as flw from "../services/payment/flutterwave.js";
import { badRequest, notFound } from "../utils/errors.js";

export const requestPaymentQuoteSchema = z.object({
  token: z.string().min(20).max(200),
  stage: z.enum(["deposit", "final"]).optional(),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
});

export const requestPaymentPaySchema = z.object({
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

const stageName = (request, supplied) => {
  const stage =
    request.token_stage ?? (supplied === "deposit" ? "initial" : supplied);
  return stage === "deposit" ? "initial" : stage;
};
const stageAmount = (request, stage) =>
  stage === "initial"
    ? (request.deposit_amount ?? request.total)
    : stage === "final"
      ? (request.final_amount ?? request.total)
      : request.total;
const stageConfirmed = (request, stage) =>
  stage === "initial"
    ? Boolean(
        request.initial_payment_confirmed || request.full_payment_confirmed,
      )
    : stage === "final"
      ? Boolean(
          request.final_payment_confirmed || request.full_payment_confirmed,
        )
      : Boolean(request.full_payment_confirmed);
const payableRequest = (request) =>
  ["awaiting_payment", "confirm_payment", "in_progress"].includes(
    request.status,
  );

function requestAccessData(request, suppliedStage) {
  const stage = stageName(request, suppliedStage);
  const amount = stageAmount(request, stage);
  const stagePaid = stageConfirmed(request, stage);
  const payment =
    db
      .prepare(
        `SELECT id, provider, status, raw_response, pay_address, pay_amount, pay_currency
        FROM payments WHERE request_id = ? AND payment_stage IS ? ORDER BY id DESC LIMIT 1`,
      )
      .get(request.id, stage ?? null) ?? null;
  let raw = {};
  try {
    raw = JSON.parse(payment?.raw_response ?? "{}");
  } catch {}
  return {
    kind: "request",
    invoiceNumber: request.reference,
    description: request.project_name,
    template: null,
    service: null,
    hosting: request.hosting_name_snapshot,
    domain: request.domain_name,
    domainTld: request.domain_plan_name_snapshot,
    email: request.email,
    amount,
    currency: request.currency,
    status: request.status,
    stage: stage === "initial" ? "deposit" : stage === "full" ? null : stage,
    stagePayable: payableRequest(request) && !stagePaid && amount > 0,
    stagePaid,
    fullPaymentConfirmed: Boolean(request.full_payment_confirmed),
    payment: payment
      ? {
          id: payment.id,
          provider: payment.provider,
          status: payment.status,
          payAddress: payment.pay_address ?? null,
          payAmount: payment.pay_amount ?? null,
          payCurrency: payment.pay_currency ?? null,
          submittedAt: raw.submittedAt ?? null,
          retryRequestedAt: raw.retryRequestedAt ?? null,
          network: raw.network ?? null,
        }
      : null,
    providers: availableProviders(),
  };
}

export const requestPaymentController = {
  access(req, res) {
    const request = developmentRequestFromToken(req.query.token);
    if (!request)
      throw notFound("This payment request link is invalid or has expired.");
    return res.json(requestAccessData(request, req.query.stage));
  },

  async quote(req, res) {
    const request = developmentRequestFromToken(req.body.token);
    if (!request) throw notFound("Payment request link not found.");
    const stage = stageName(request, req.body.stage);
    const amount = stageAmount(request, stage);
    if (
      !payableRequest(request) ||
      stageConfirmed(request, stage) ||
      amount <= 0
    )
      throw badRequest("This payment stage is no longer payable.");
    if (!availableProviders().some(({ id }) => id === "flutterwave"))
      throw badRequest("Card payments are not available right now.");
    const charge = await flw.chargeFor(amount, req.body.countryCode ?? null);
    res.set("Cache-Control", "no-store");
    res.json({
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
    const request = developmentRequestFromToken(req.body.token);
    if (!request) throw notFound("Payment request link not found.");
    const stage = stageName(request, req.body.stage);
    const amount = stageAmount(request, stage);
    if (
      !payableRequest(request) ||
      stageConfirmed(request, stage) ||
      amount <= 0
    )
      throw badRequest("This payment stage is no longer payable.");
    if (!availableProviders().some(({ id }) => id === req.body.provider))
      throw badRequest("That payment method is not available right now.");
    const payment = db
      .prepare(
        `SELECT id, provider, status, pay_url FROM payments
        WHERE request_id = ? AND payment_stage IS ? AND quote_revision = ?
          AND status IN ('initiated','pending') ORDER BY id DESC LIMIT 1`,
      )
      .get(request.id, stage ?? null, request.token_quote_revision);
    if (payment?.provider === req.body.provider && payment.pay_url)
      return res.json({ redirectUrl: payment.pay_url });
    const { redirectUrl, paymentId } = await startPayment({
      order: {
        requestId: request.id,
        reference: request.reference,
        total: request.total,
      },
      provider: req.body.provider,
      email: request.email,
      name: request.name,
      phone: request.phone,
      countryCode: req.body.countryCode,
      fxQuoteToken: req.body.fxQuoteToken,
      payCurrency: req.body.payCurrency,
      payNetwork: req.body.payNetwork,
      paymentAmount: amount,
      paymentStage: stage ?? "full",
      quoteRevision: request.token_quote_revision,
      accessToken: req.body.token,
      description: request.project_name,
      keepOrderPendingOnFailure: true,
    });
    if (paymentId)
      bindDevelopmentRequestTokenToPayment(req.body.token, paymentId);
    return res.json({ redirectUrl });
  },
};
