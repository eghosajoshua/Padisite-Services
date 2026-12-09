/**
 * Single source of truth for prices: quotes carts from DB prices, applies discounts and coupons,
 * never trusts client totals.
 */
import { db } from "../db/connection.js";
import { settingsRepo } from "../repositories/settings.repo.js";
import { AppError, badRequest } from "../utils/errors.js";

const invalid = (msg, code = "INVALID_CART") => new AppError(422, code, msg);

export const baseCurrency = () =>
  (settingsRepo.get("base_currency", "USD") || "USD").toUpperCase();

export function generalDiscount() {
  if (settingsRepo.get("general_discount_enabled") !== "1")
    return { type: "percent", value: 0 };
  const type = settingsRepo.get("general_discount_type", "percent");
  if (type === "fixed") {
    const amount = Number(settingsRepo.get("general_discount_amount", 0));
    return {
      type,
      value:
        Number.isInteger(amount) && amount >= 0 && amount <= 100_000_00
          ? amount
          : 0,
    };
  }
  const percent = Number(settingsRepo.get("general_discount_percent", 0));
  return {
    type: "percent",
    value:
      Number.isInteger(percent) && percent >= 0 && percent <= 100 ? percent : 0,
  };
}

export function developmentPrice(price, individualDiscount = null) {
  const discount =
    individualDiscount?.type == null
      ? generalDiscount()
      : {
          type: individualDiscount.type,
          value:
            individualDiscount.type === "fixed"
              ? individualDiscount.amount
              : individualDiscount.percent,
        };
  const discountValue = Math.max(0, Number(discount.value) || 0);
  const reduction =
    discount.type === "fixed"
      ? discountValue
      : Math.floor((price * Math.min(discountValue, 100)) / 100);
  const minimumPrice = Math.min(price, 99);
  return {
    originalPrice: price,
    discountType: discount.type,
    discountValue,
    discountPercent: discount.type === "percent" ? discountValue : 0,
    price: Math.max(minimumPrice, price - reduction),
  };
}

/**
 * The ONLY place order totals are computed. Prices come from the database, never from the client.
 * Used by both the live quote endpoint and order creation, so the preview can never drift from the charge.
 */
export function quote({ items, couponCode = null, email = null }) {
  const currency = baseCurrency();
  const lines = items.map((it, idx) => {
    if (it.hostingPlanId && !it.templateId) {
      const plan = db
        .prepare(
          "SELECT id, name, price FROM hosting_plans WHERE id = ? AND is_active = 1",
        )
        .get(it.hostingPlanId);
      if (!plan)
        throw invalid(
          "The selected hosting plan is no longer available.",
          "HOSTING_UNAVAILABLE",
        );
      return {
        index: idx,
        templateId: null,
        hostingPlanId: plan.id,
        templateName: `Hosting: ${plan.name}`,
        slug: null,
        services: [],
        hosting: {
          id: plan.id,
          name: plan.name,
          unitPrice: plan.price,
          quantity: 1,
          price: plan.price,
          siteNames: [null],
        },
        domain: null,
        instructions: null,
        lineTotal: plan.price,
      };
    }
    if (it.domainPlanId && !it.templateId) {
      const plan = db
        .prepare(
          "SELECT id, tld, price FROM domain_plans WHERE id = ? AND is_active = 1",
        )
        .get(it.domainPlanId);
      if (!plan)
        throw invalid(
          "The selected domain extension is no longer available.",
          "DOMAIN_UNAVAILABLE",
        );
      return {
        index: idx,
        templateId: null,
        domainPlanId: plan.id,
        templateName: `Domain registration (${plan.tld})`,
        slug: null,
        services: [],
        hosting: null,
        domain: {
          id: plan.id,
          tld: plan.tld,
          name: `Domain registration (${plan.tld})`,
          price: plan.price,
          termDays: 365,
        },
        instructions: null,
        lineTotal: plan.price,
      };
    }
    const t = db
      .prepare(
        `SELECT t.id, t.name, t.slug, t.status, t.hosted_setup_price, t.discount_type, t.discount_percent, t.discount_amount, c.is_active AS cat_active, t.category_id
      FROM templates t LEFT JOIN categories c ON c.id = t.category_id WHERE t.id = ?`,
      )
      .get(it.templateId);
    if (!t || t.status !== "published" || (t.category_id && !t.cat_active))
      throw invalid(
        "One of the website services in your cart is no longer available.",
        "TEMPLATE_UNAVAILABLE",
      );

    const services = [];
    if (t.hosted_setup_price <= 0)
      throw invalid(
        "Website development is not available for this site.",
        "TEMPLATE_UNAVAILABLE",
      );
    const development = developmentPrice(t.hosted_setup_price, {
      type: t.discount_type,
      percent: t.discount_percent,
      amount: t.discount_amount,
    });
    services.unshift({
      id: null,
      type: "development",
      name: "Website development",
      price: development.price,
      originalPrice: development.originalPrice,
      discountPercent: development.discountPercent,
      discountType: development.discountType,
      discountValue: development.discountValue,
      required: true,
    });

    let hosting = null;
    const selectedHostingId = it.hostingPlanId;
    if (selectedHostingId) {
      const h = db
        .prepare(
          "SELECT id, name, price FROM hosting_plans WHERE id = ? AND is_active = 1",
        )
        .get(selectedHostingId);
      if (!h)
        throw invalid(
          "The selected hosting plan is no longer available.",
          "HOSTING_UNAVAILABLE",
        );
      hosting = {
        id: h.id,
        name: h.name,
        unitPrice: h.price,
        quantity: 1,
        price: h.price,
        siteNames: [t.name],
      };
    }

    let domain = null;
    if (!it.ownDomain && it.domainPlanId) {
      const plan = db
        .prepare(
          "SELECT id, tld, price FROM domain_plans WHERE id = ? AND is_active = 1",
        )
        .get(it.domainPlanId);
      if (!plan)
        throw invalid(
          "The selected domain extension is no longer available.",
          "DOMAIN_UNAVAILABLE",
        );
      domain = {
        id: plan.id,
        tld: plan.tld,
        name: `Domain registration (${plan.tld})`,
        price: plan.price,
        termDays: 365,
      };
    }

    const lineTotal =
      services.reduce((s, x) => s + x.price, 0) +
      (hosting?.price ?? 0) +
      (domain?.price ?? 0);
    return {
      index: idx,
      templateId: t.id,
      templateName: t.name,
      slug: t.slug,
      services,
      hosting,
      domain,
      instructions: it.instructions,
      lineTotal,
    };
  });

  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  const coupon = couponCode ? applyCoupon(couponCode, subtotal, email) : null;
  const discount = coupon?.discount ?? 0;
  return {
    currency,
    lines,
    subtotal,
    discountTotal: discount,
    taxTotal: 0,
    total: Math.max(0, subtotal - discount),
    coupon,
  };
}

export function applyCoupon(code, subtotal, email) {
  const c = db.prepare("SELECT * FROM coupons WHERE code = ?").get(code.trim());
  const fail = (m) => {
    throw new AppError(422, "COUPON_INVALID", m);
  };
  if (!c || !c.is_active) fail("That coupon code is not valid.");
  const now = new Date().toISOString();
  if (c.starts_at && now < c.starts_at) fail("That coupon is not active yet.");
  if (c.expires_at && now > c.expires_at) fail("That coupon has expired.");
  if (c.max_uses != null && c.used_count >= c.max_uses)
    fail("That coupon has reached its usage limit.");
  if (subtotal < c.min_amount)
    fail("Your order is below the minimum amount for this coupon.");
  if (c.per_user_limit != null && email) {
    const used = db
      .prepare(
        // A cart that failed or expired never used the coupon, so it must not count against the limit
        // (otherwise one abandoned checkout locks a customer out of a once-per-customer coupon for good).
        `SELECT COUNT(*) AS n FROM coupon_redemptions r JOIN checkouts c ON c.id = r.checkout_id
         WHERE r.coupon_id = ? AND r.email = ? AND c.status NOT IN ('failed','expired')`,
      )
      .get(c.id, email).n;
    if (used >= c.per_user_limit) fail("You have already used this coupon.");
  }
  const discount =
    c.type === "percent"
      ? Math.floor((subtotal * c.value) / 100)
      : Math.min(c.value, subtotal);
  return { id: c.id, code: c.code, type: c.type, value: c.value, discount };
}

export const publicQuote = (q) => ({
  currency: q.currency,
  subtotal: q.subtotal,
  discountTotal: q.discountTotal,
  taxTotal: q.taxTotal,
  total: q.total,
  coupon: q.coupon && { code: q.coupon.code, discount: q.coupon.discount },
  lines: q.lines,
});

export { badRequest };
