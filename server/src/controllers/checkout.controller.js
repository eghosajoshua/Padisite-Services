/**
 * Checkout endpoints.
 *
 * Two kinds of access token are accepted by the status / crypto endpoints:
 *   - a CART token (from POST /checkout/pay): the whole cart, paid with one transaction;
 *   - a REQUEST token (balance links, quote links): a single development request.
 * Cart handling lives in services/checkout.service.js; this file only translates HTTP.
 */
import { db, tx } from "../db/connection.js";
import { quote, publicQuote, baseCurrency } from "../services/pricing.service.js";
import { getDevelopmentRequestDetail } from "../services/order.service.js";
import {
  startPayment,
  refreshCryptoPayment,
  availableProviders,
  reconcile,
  supersedeOtherPaymentMethods,
} from "../services/payment/index.js";
import { assertProviderAvailable, cardCharge, parseRaw } from "../services/payment/helpers.js";
import { depositPercent, providerConfig } from "../services/payment/config.js";
import {
  bindDevelopmentRequestTokenToPayment,
  developmentRequestFromToken,
  createDevelopmentRequestToken,
  checkoutFromToken,
} from "../services/accessToken.service.js";
import {
  cartPaymentAmount,
  closeCheckout,
  createCheckout,
  getCheckoutStatus,
  getCheckoutOrderView,
  latestCheckoutPayment,
  retryCheckoutCrypto,
  startCheckoutPayment,
  submitCheckoutCrypto,
} from "../services/checkout.service.js";
import { sendEmail } from "../services/email/index.js";
import { env } from "../config/env.js";
import { AppError } from "../utils/errors.js";
import { detectCountryCode } from "../services/location.service.js";
import { countryCurrency, countryOptions } from "../services/currency.service.js";
import * as flw from "../services/payment/flutterwave.js";
import { signFxQuote } from "../services/payment/fxQuote.service.js";
import { notifyCryptoPaymentSubmitted } from "../services/notification.service.js";
import { nowIso } from "../utils/time.js";
import { sha256 } from "../utils/crypto.js";

const normalizeStage = (stage) => (stage === "deposit" ? "initial" : stage);
const PAYABLE = ["awaiting_payment", "pending", "confirm_payment", "in_progress"];

const invalidLink = () =>
  new AppError(404, "TOKEN_INVALID", "This link is invalid or has expired.");
const notPayable = () =>
  new AppError(409, "REQUEST_NOT_PAYABLE", "This order is no longer available for payment.");

/** Amount due for one stage of a development request. */
function stageAmount(request, stage) {
  if (stage === "initial") return request.deposit_amount ?? request.total;
  if (stage === "final") return request.final_amount ?? request.total;
  return request.total;
}

/** The payment a request token points at (pinned payment, else the latest for its stage/revision). */
function paymentForToken(request) {
  if (request.token_payment_id)
    return db
      .prepare("SELECT * FROM payments WHERE id = ? AND request_id = ?")
      .get(request.token_payment_id, request.id);
  return db
    .prepare(
      `SELECT * FROM payments WHERE request_id = ? AND payment_stage IS ? AND quote_revision = ?
       ORDER BY id DESC LIMIT 1`,
    )
    .get(request.id, request.token_stage ?? null, request.token_quote_revision);
}

const checkoutPageUrl = (path, token) =>
  `${env.APP_URL}${path}?token=${encodeURIComponent(token)}`;

export const checkoutController = {
  /** Payment methods, countries and wallets the checkout page can offer. */
  async options(req, res) {
    const providers = availableProviders();
    const cardEnabled = providers.some(({ id }) => id === "flutterwave");
    const requested =
      typeof req.query.country === "string" && /^[A-Za-z]{2}$/.test(req.query.country)
        ? req.query.country.toUpperCase()
        : null;
    const detected = cardEnabled ? (requested ?? (await detectCountryCode(req))) : null;
    const countryCode = countryOptions.some(({ code }) => code === detected) ? detected : null;
    res.json({
      currency: baseCurrency(),
      countryCode,
      countryCurrency: countryCurrency(countryCode),
      countries: cardEnabled ? countryOptions : [],
      providers,
      depositPercent: depositPercent(),
      wallets: providers.some(({ id }) => id === "manual_crypto")
        ? providerConfig().crypto.wallets.map(({ currency, network, isDefault, icon }) => ({
            currency: currency.toUpperCase(),
            network,
            icon: icon ?? "",
            isDefault: isDefault === true,
          }))
        : [],
    });
  },

  /** Price preview, plus a signed card conversion quote when paying by card. */
  async quote(req, res) {
    const result = quote({
      items: req.body.items,
      couponCode: req.body.couponCode,
      email: req.user?.email ?? req.body.email,
    });
    const amount = cartPaymentAmount(result, req.body.paymentType ?? "full");
    let fxQuote = null;
    if (req.body.provider === "flutterwave" && availableProviders().some(({ id }) => id === "flutterwave")) {
      const countryCode = req.body.countryCode ?? null;
      const charge = await flw.chargeFor(amount, countryCode);
      fxQuote = {
        currency: charge.currency,
        amountMinor: charge.amountMinor,
        amount: charge.amountMajor,
        minimumSatisfied: charge.minimumSatisfied,
        rate: charge.rate,
        fallbackReason: charge.fallbackReason,
        ...signFxQuote({
          totalMinor: amount,
          baseCurrency: result.currency,
          countryCode,
          charge,
        }),
      };
    }
    res.set("Cache-Control", "no-store");
    res.json({ quote: publicQuote(result), fxQuote });
  },

  /**
   * Creates the cart (one development request per website, one invoice per standalone hosting/domain)
   * and starts ONE payment for all of it.
   */
  async pay(req, res) {
    const { body } = req;
    const user = req.user ?? null;
    const email = user?.email ?? body.email;

    // Reject anything predictable BEFORE records exist, so a bad request leaves nothing behind.
    assertProviderAvailable(body.provider);
    if (body.provider === "flutterwave") {
      const preview = quote({ items: body.items, couponCode: body.couponCode, email });
      await cardCharge({
        amount: cartPaymentAmount(preview, body.paymentType),
        fxQuoteToken: body.fxQuoteToken,
        countryCode: body.countryCode,
      });
    }

    const { checkout, accessToken } = createCheckout({
      items: body.items,
      couponCode: body.couponCode,
      email: body.email,
      phone: body.phone,
      user,
      paymentType: body.paymentType,
    });
    const done = (redirectUrl) =>
      res.status(201).json({ redirectUrl, orderNumber: checkout.reference, accessToken });

    // Crypto details (wallet choice) are collected on the crypto page, which starts the payment.
    if (body.provider === "manual_crypto")
      return done(checkoutPageUrl("/checkout/crypto", accessToken));

    try {
      const { redirectUrl } = await startCheckoutPayment({
        checkout,
        provider: body.provider,
        email,
        name: user?.name,
        phone: body.phone,
        countryCode: body.countryCode,
        fxQuoteToken: body.fxQuoteToken,
        accessToken,
      });
      return done(redirectUrl);
    } catch (error) {
      closeCheckout(checkout.id, "failed"); // provider unreachable: nothing was charged
      throw error;
    }
  },

  /** Status for the return page and the crypto page. */
  async status(req, res) {
    const cart = checkoutFromToken(req.query.token);
    if (cart) return res.json(await getCheckoutStatus(cart));

    const request = developmentRequestFromToken(req.query.token);
    if (!request) throw invalidLink();
    let payment = paymentForToken(request);
    if (payment?.status === "pending" && payment.provider !== "manual_crypto") {
      try {
        await reconcile(payment.id, { minIntervalMs: 4000 });
      } catch (error) {
        console.error("[request status reconcile]", error.message);
      }
      payment = paymentForToken(request);
    }
    const fresh = db.prepare("SELECT * FROM development_requests WHERE id = ?").get(request.id);
    const paid = Number(
      db
        .prepare("SELECT COALESCE(SUM(amount_expected), 0) AS total FROM payments WHERE request_id = ? AND status = 'confirmed'")
        .get(request.id).total,
    );
    const balanceDue = Math.max(0, fresh.total - paid);
    const raw = parseRaw(payment?.raw_response);
    res.json({
      orderNumber: fresh.reference,
      reference: fresh.reference,
      status: fresh.total > 0 && balanceDue === 0 ? "paid" : fresh.status,
      email: fresh.email,
      total: fresh.total,
      totalPaid: paid,
      balanceDue,
      currency: fresh.currency,
      payment: payment && {
        provider: payment.provider,
        status: payment.status,
        amount: payment.amount_expected,
        payAddress: payment.pay_address,
        payAmount: payment.pay_amount,
        payCurrency: payment.pay_currency,
        expiresAt: payment.pay_expires_at,
        network: raw.network ?? null,
        submittedAt: raw.retryRequestedAt ? null : (raw.submittedAt ?? null),
      },
    });
  },

  /** Customer picked a wallet: create (or refresh) the crypto payment. */
  async cryptoStart(req, res) {
    const { token, payCurrency, payNetwork } = req.body;

    const cart = checkoutFromToken(token);
    if (cart) {
      if (cart.status === "paid" || ["failed", "expired"].includes(cart.status)) throw notPayable();
      const existing = latestCheckoutPayment(cart.id);
      const raw = parseRaw(existing?.raw_response);
      if (existing?.provider === "manual_crypto" && ["initiated", "pending"].includes(existing.status) && raw.submittedAt)
        return res.json({ started: true, alreadySubmitted: true, submittedAt: raw.submittedAt });
      // A new attempt retires any unreported one, so changing wallet simply starts afresh.
      const { redirectUrl } = await startCheckoutPayment({
        checkout: cart,
        provider: "manual_crypto",
        email: cart.email,
        payCurrency,
        payNetwork,
        accessToken: token,
      });
      return res.json({ started: true, redirectUrl });
    }

    const request = developmentRequestFromToken(token);
    if (!request) throw invalidLink();
    if (!PAYABLE.includes(request.status)) throw notPayable();
    const stage = normalizeStage(request.token_stage ?? req.body.stage);
    if (request.token_stage && req.body.stage && normalizeStage(req.body.stage) !== request.token_stage)
      throw new AppError(400, "PAYMENT_STAGE_MISMATCH", "This link is for a different payment stage.");
    if (request.token_quote_revision < request.quote_revision && request.token_payment_id == null)
      throw new AppError(404, "QUOTE_REPLACED", "This payment link was replaced.");
    const amount = stageAmount(request, stage);
    if (!amount) throw new AppError(409, "PAYMENT_STAGE_INVALID", "This payment stage is unavailable.");

    const existing = paymentForToken(request);
    if (existing?.provider === "manual_crypto" && ["initiated", "pending"].includes(existing.status)) {
      const raw = parseRaw(existing.raw_response);
      if (raw.submittedAt && !raw.retryRequestedAt)
        return res.json({ started: true, alreadySubmitted: true, submittedAt: raw.submittedAt });
      await refreshCryptoPayment(existing.id, { payCurrency, payNetwork });
      return res.json({ started: true, refreshed: true });
    }
    supersedeOtherPaymentMethods(request.id, "manual_crypto", request.token_quote_revision, stage);
    const { redirectUrl, paymentId } = await startPayment({
      order: { requestId: request.id, reference: request.reference, total: request.total },
      provider: "manual_crypto",
      payCurrency,
      payNetwork,
      email: request.email,
      phone: request.phone,
      accessToken: token,
      paymentAmount: amount,
      paymentStage: stage ?? (amount < request.total ? "initial" : "full"),
      quoteRevision: request.token_quote_revision,
      keepOrderPendingOnFailure: true,
    });
    if (paymentId) bindDevelopmentRequestTokenToPayment(token, paymentId);
    res.json({ started: true, redirectUrl });
  },

  /** Customer reports that the crypto transfer was sent. */
  async cryptoSubmitted(req, res) {
    const cart = checkoutFromToken(req.body.token);
    if (cart) {
      const { submittedAt, alreadySubmitted } = submitCheckoutCrypto(cart.id);
      if (!alreadySubmitted)
        await sendEmail("cryptoPaymentSubmitted", cart.email, { orderNumber: cart.reference }).catch((error) =>
          console.error("[crypto submitted email]", error.message),
        );
      return res.json({
        submittedAt,
        alreadySubmitted,
        orderStatus: "confirm_payment",
        paymentConfirmationRequired: true,
      });
    }

    const request = developmentRequestFromToken(req.body.token);
    if (!request) throw invalidLink();
    const result = tx(() => {
      const payment = paymentForToken(request);
      if (!payment || payment.provider !== "manual_crypto" || payment.status !== "pending")
        throw new AppError(400, "CRYPTO_PAYMENT_MISSING", "There is no active crypto payment for this request.");
      const raw = parseRaw(payment.raw_response);
      if (raw.submittedAt) return { submittedAt: raw.submittedAt, alreadySubmitted: true };
      if (!PAYABLE.includes(request.status)) throw notPayable();
      const submittedAt = nowIso();
      db.prepare("UPDATE payments SET raw_response = ?, updated_at = ? WHERE id = ? AND status = 'pending'").run(
        JSON.stringify({ ...raw, submittedAt }),
        submittedAt,
        payment.id,
      );
      db.prepare("UPDATE development_requests SET payment_confirmation_required = 1, updated_at = ? WHERE id = ?").run(
        submittedAt,
        request.id,
      );
      return { submittedAt, alreadySubmitted: false };
    });
    if (!result.alreadySubmitted) await notifyCryptoPaymentSubmitted(request.id);
    res.json({
      ...result,
      orderStatus: request.status,
      paymentConfirmationRequired: true,
    });
  },

  /** Customer wants to change wallet after reporting a transfer. */
  async cryptoRetry(req, res) {
    const cart = checkoutFromToken(req.body.token);
    if (cart) {
      retryCheckoutCrypto(cart.id);
      return res.json({ retried: true, orderStatus: "awaiting_payment" });
    }

    const request = developmentRequestFromToken(req.body.token);
    if (!request) throw invalidLink();
    const payment = req.body.paymentId
      ? db
          .prepare("SELECT * FROM payments WHERE id = ? AND request_id = ? AND provider = 'manual_crypto'")
          .get(req.body.paymentId, request.id)
      : paymentForToken(request);
    if (!payment || !["initiated", "pending", "failed", "expired"].includes(payment.status))
      throw new AppError(409, "PAYMENT_STATUS_CHANGED", "This payment can no longer be changed.");
    const raw = parseRaw(payment.raw_response);
    if (!raw.submittedAt)
      throw new AppError(409, "PAYMENT_NOT_SUBMITTED", "This payment has not been submitted for review.");
    tx(() => {
      db.prepare("UPDATE payments SET raw_response = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify({ ...raw, retryRequestedAt: nowIso() }),
        nowIso(),
        payment.id,
      );
      db.prepare("UPDATE development_request_tokens SET payment_id = NULL WHERE token_hash = ?").run(
        sha256(req.body.token),
      );
      db.prepare("UPDATE development_requests SET payment_confirmation_required = 0, updated_at = ? WHERE id = ?").run(
        nowIso(),
        request.id,
      );
    });
    res.json({ retried: true, orderStatus: request.status });
  },

  /** Full order page for a request token (links from emails). */
  access(req, res) {
    // The return page after a cart payment holds the CART's token, not a single request's.
    const cart = checkoutFromToken(req.query.token);
    if (cart) return res.json({ order: getCheckoutOrderView(cart) });
    const request = developmentRequestFromToken(req.query.token);
    if (!request) throw invalidLink();
    res.json({ order: getDevelopmentRequestDetail(request.id) });
  },

  /** "Email me my order links": always answers 202 so addresses cannot be probed. */
  async requestAccess(req, res) {
    const requests = db
      .prepare(
        "SELECT id, reference FROM development_requests WHERE email = ? AND customer_access = 1 ORDER BY id DESC LIMIT 5",
      )
      .all(req.body.email);
    if (requests.length) {
      const links = requests.map((request) => ({
        orderNumber: request.reference,
        url: checkoutPageUrl("/order", createDevelopmentRequestToken(request.id, 72)),
      }));
      await sendEmail("orderAccess", req.body.email, { links });
    }
    res.status(202).json({
      ok: true,
      message: "If that email has development requests, we have sent secure links to it.",
    });
  },
};
