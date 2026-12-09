/**
 * HTML + text email templates (order, payment, balance due, quotes, hosting/domain notices).
 */
import { env } from "../../config/env.js";
import { settingsRepo } from "../../repositories/settings.repo.js";
import { formatMoney } from "../../utils/money.js";

const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

function layout({ title, body, cta, rawHtml = "", rawText = "" }) {
  const site = settingsRepo.get("site_name", "Padisite");
  const html = `<!doctype html><html><body style="margin:0;background:#F4F6F5;font-family:Helvetica,Arial,sans-serif;color:#12201F">
  <div style="max-width:520px;margin:32px auto;background:#fff;border:1px solid #DDE3E1;border-radius:12px;padding:32px">
    <div style="font-weight:700;font-size:18px;margin-bottom:20px">${esc(site)}</div>
    <h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>
    <p style="line-height:1.6;margin:0 0 24px">${body}</p>
    ${rawHtml}
    ${
      cta
        ? `<a href="${esc(cta.url)}" style="display:inline-block;background:#0E6B63;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">${esc(cta.label)}</a>
    <p style="font-size:12px;color:#5B6B69;margin-top:24px;word-break:break-all">If the button doesn't work, copy this link: ${esc(cta.url)}</p>`
        : ""
    }
    <div style="margin-top:28px;padding:14px 16px;background:#FFF8E8;border:1px solid #F3DEAE;border-radius:8px;color:#694E12;font-size:13px;line-height:1.6">
      <strong>Not seeing our emails?</strong> Check your spam or junk folder, and mark our message as trusted so you don't miss future updates.
    </div>
  </div></body></html>`;
  const text = `${title}\n\n${body.replace(/<[^>]+>/g, "")}\n\n${rawText}${cta ? `${cta.label}: ${cta.url}` : ""}\n\nNot seeing our emails? Check your spam or junk folder, and mark our message as trusted so you don't miss future updates.`;
  return { html, text };
}

const link = (path, token) =>
  `${env.APP_URL}${path}?token=${encodeURIComponent(token)}`;
const dateLabel = (value) =>
  new Date(value).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

const row = (k, v) =>
  `<tr><td style="padding:6px 0;color:#5B6B69;vertical-align:top;width:38%">${esc(k)}</td><td style="padding:6px 0">${v}</td></tr>`;
const totalRow = (k, v) =>
  `<tr><td style="padding:12px 10px;background:#E8F4F2;border-top:2px solid #0E6B63;color:#0A524C;font-weight:700;vertical-align:top">${esc(k)}</td><td style="padding:12px 10px;background:#E8F4F2;border-top:2px solid #0E6B63;color:#0A524C;font-size:16px;font-weight:800;text-align:right;white-space:nowrap">${v}</td></tr>`;
const moneyCallout = (k, amount, currency) =>
  `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:16px 0 20px">${totalRow(k, esc(formatMoney(amount, currency)))}</table>`;
function orderDetails(o) {
  const items = o.items
    .map(
      (i) =>
        `<div style="margin:0 0 10px"><b>${esc(i.name)}</b><br>Services: ${esc(i.services.join(", "))}</div>`,
    )
    .join("");
  const html = `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 20px">${row("Order number", esc(o.orderNumber))}${totalRow("Amount paid", esc(formatMoney(o.total, o.currency)))}${row("Payment method", esc(o.method))}</table>${items}`;
  const text =
    `Order ${o.orderNumber}\nAmount paid: ${formatMoney(o.total, o.currency)}\nPayment method: ${o.method}\n` +
    o.items.map((i) => `- ${i.name}: ${i.services.join(", ")}`).join("\n") +
    "\n\n";
  return { rawHtml: html, rawText: text };
}

export const emailTemplates = {
  customRequestSubmitted: ({ name, reference, projectName }) => ({
    subject: `Custom website request received: ${reference}`,
    ...layout({
      title: "We received your project details",
      body: `Hi ${esc(name)}, thanks for telling us about ${esc(projectName)}. Your reference is ${esc(reference)}. Our team will review the brief and email you a payment quote soon.`,
    }),
  }),
  customCombinedQuote: ({
    name,
    reference,
    projectName,
    currency,
    paymentPlan,
    developmentAmount,
    depositMode,
    depositPercent,
    depositAmount,
    finalAmount,
    hostingName,
    domainName,
    domainPlanName,
    hostingAmount,
    domainAmount,
    depositUrl,
    finalUrl,
    finalOnly,
    quoteTotal,
    priceChanged,
  }) => {
    const fullPayment = paymentPlan === "full";
    const depositLabel = finalOnly
      ? "Initial payment received"
      : "Initial payment due now";
    const depositLabelWithRate =
      depositMode === "percent"
        ? `${depositLabel} (${depositPercent}% of project total)`
        : depositLabel;
    const breakdown = [
      row("Website development", esc(formatMoney(developmentAmount, currency))),
      ...(hostingName
        ? [
            row(
              `Hosting: ${hostingName}`,
              esc(formatMoney(hostingAmount, currency)),
            ),
          ]
        : []),
      ...(domainName
        ? [
            row(
              `Domain: ${domainName}${domainPlanName ? ` (${domainPlanName})` : ""}`,
              esc(formatMoney(domainAmount, currency)),
            ),
          ]
        : []),
      totalRow("Total project cost", esc(formatMoney(quoteTotal, currency))),
      ...(!fullPayment
        ? [
            row(
              depositLabelWithRate,
              esc(formatMoney(depositAmount, currency)),
            ),
            row(
              "Final balance due before handover",
              esc(formatMoney(finalAmount, currency)),
            ),
          ]
        : []),
    ];
    const breakdownHtml = `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:16px 0 20px">${breakdown.join("")}</table>`;
    const breakdownText = [
      `Website development: ${formatMoney(developmentAmount, currency)}`,
      ...(hostingName
        ? [`Hosting (${hostingName}): ${formatMoney(hostingAmount, currency)}`]
        : []),
      ...(domainName
        ? [
            `Domain (${domainName}${domainPlanName ? ` ${domainPlanName}` : ""}): ${formatMoney(domainAmount, currency)}`,
          ]
        : []),
      `Total project cost: ${formatMoney(quoteTotal, currency)}`,
      ...(!fullPayment
        ? [
            `${depositLabelWithRate}: ${formatMoney(depositAmount, currency)}`,
            `Final balance due before handover: ${formatMoney(finalAmount, currency)}`,
          ]
        : []),
    ].join("\n");
    const paymentButtons = fullPayment
      ? `<div style="margin-top:16px"><a href="${esc(finalUrl)}" style="display:inline-block;background:#0E6B63;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">Pay in full</a></div>`
      : finalOnly
        ? `<div style="margin-top:16px"><a href="${esc(finalUrl)}" style="display:inline-block;background:#0E6B63;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">Pay final balance</a></div>`
        : `<div style="margin-top:16px"><a href="${esc(depositUrl)}" style="display:inline-block;margin-right:8px;margin-bottom:8px;background:#0E6B63;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">Pay initial payment</a><a href="${esc(finalUrl)}" style="display:inline-block;background:#fff;color:#0E6B63;text-decoration:none;padding:12px 20px;border:1px solid #0E6B63;border-radius:8px;font-weight:600">Pay final balance</a></div>`;
    return {
      subject: `${priceChanged ? "Updated custom website payment quote" : "Your custom website quote is ready"}: ${reference}`,
      ...layout({
        title: priceChanged
          ? "Your payment quote has been updated"
          : "Your custom website quote",
        body: fullPayment
          ? `Hi ${esc(name)}, here is the price breakdown for ${esc(projectName)} (${esc(reference)}). This quote is payable in one full payment.`
          : finalOnly
            ? `Hi ${esc(name)}, your initial payment for ${esc(projectName)} (${esc(reference)}) has been received. The breakdown below shows the remaining balance due before handover.`
            : `Hi ${esc(name)}, here is the price breakdown for ${esc(projectName)} (${esc(reference)}). The initial payment is due now to start the project. The final balance is due before handover.`,
        rawHtml: `${breakdownHtml}${paymentButtons}`,
        rawText: `${breakdownText}\n\n${fullPayment ? `Pay in full: ${finalUrl}\n` : finalOnly ? `Final payment: ${formatMoney(finalAmount, currency)} - ${finalUrl}\n` : `Initial payment: ${formatMoney(depositAmount, currency)} - ${depositUrl}\nFinal payment: ${formatMoney(finalAmount, currency)} - ${finalUrl}\n`}`,
      }),
    };
  },
  customRequestStatus: ({ name, reference, projectName, status }) => ({
    subject: `Custom website update: ${reference}`,
    ...layout({
      title: "Your custom website request has an update",
      body: `Hi ${esc(name)}, ${esc(projectName)} (${esc(reference)}) is now ${esc(status.replaceAll("_", " "))}.`,
    }),
  }),
  customQuoteReady: ({
    name,
    reference,
    projectName,
    amount,
    currency,
    hostingName,
    domainName,
    domainPlanName,
    paymentUrl,
  }) => ({
    subject: `Your custom website quote is ready: ${reference}`,
    ...layout({
      title: "Your quote is ready",
      body: `Hi ${esc(name)}, our quote for ${esc(projectName)} (${esc(reference)}) is ready.${hostingName ? ` Hosting: ${esc(hostingName)}.` : ""}${domainName ? ` Domain: ${esc(domainName)}${domainPlanName ? ` (${esc(domainPlanName)})` : ""}.` : ""} Use the secure button below to review and pay.`,
      rawHtml: moneyCallout("Quote total", amount, currency),
      cta: { label: "Review and pay", url: paymentUrl },
    }),
  }),
  orderPaid: ({ order, accessUrl, dashboardUrl, needsAccount }) => ({
    subject: `Payment received: order ${order.orderNumber}`,
    ...layout({
      title: "Payment successful",
      ...orderDetails(order),
      body: `Thank you for your order. Your website-development service is confirmed. Use the secure button below to review your order. ${needsAccount ? "We also sent a separate email so you can set a password and manage your projects in your account. " : `You can always find your order in your dashboard: ${esc(dashboardUrl)}. `}The link below opens your order page and expires in 72 hours.`,
      cta: { label: "Open my order", url: accessUrl },
    }),
  }),
  /** One receipt for a whole cart: every item is listed with its own secure link. */
  checkoutPaid: ({ reference, currency, amount, payment, items, dashboardUrl, needsAccount }) => {
    const addOns = (item) => (item.addOns?.length ? item.addOns : null);
    const list = items
      .map(
        (item) =>
          `<div style="margin:0 0 14px"><b>${esc(item.name)}</b>${addOns(item) ? `<br>Includes: ${esc(item.addOns.join(", "))}` : ""}<br>Order ${esc(item.reference)} · paid ${esc(formatMoney(item.paid, currency))}${item.balance > 0 ? ` · balance of ${esc(formatMoney(item.balance, currency))} due after completion` : ""}<br><a href="${esc(item.url)}" style="color:#0E6B63">Open this order</a></div>`,
      )
      .join("");
    // Each item is one text line (add-ons included) so the receipt stays readable in plain-text clients.
    const text = items
      .map(
        (item) =>
          `- ${item.name}${addOns(item) ? ` (includes: ${item.addOns.join(", ")})` : ""} (${item.reference}): paid ${formatMoney(item.paid, currency)}${item.balance > 0 ? `, balance ${formatMoney(item.balance, currency)} due after completion` : ""}\n  ${item.url}`,
      )
      .join("\n");
    const paymentHtml = payment
      ? `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 20px">${row("Payment method", esc(payment.method))}${row("Payment reference", esc(payment.reference))}</table>`
      : "";
    const paymentText = payment
      ? `Payment method: ${payment.method}\nPayment reference: ${payment.reference}\n\n`
      : "";
    return {
      subject: `Payment received: order ${reference}`,
      ...layout({
        title: "Payment successful",
        body: `Thank you. Each item below is now processed separately, and you can follow each one from its own link. ${needsAccount ? "We also sent a separate email so you can set a password and manage everything in your account." : `You can always find them in your dashboard: ${esc(dashboardUrl)}.`}`,
        rawHtml: moneyCallout("Amount paid", amount, currency) + paymentHtml + list,
        rawText: `Amount paid: ${formatMoney(amount, currency)}\n${paymentText}${text}\n\n`,
      }),
    };
  },
  orderDepositReceived: ({
    order,
    amountPaid,
    balanceDue,
    accessUrl,
    dashboardUrl,
    needsAccount,
  }) => ({
    subject: `Initial payment received: order ${order.orderNumber}`,
    ...layout({
      title: "Your project is underway",
      ...orderDetails(order),
      body: `We received your initial payment. The remaining balance of <strong>${esc(formatMoney(balanceDue, order.currency))}</strong> is due after your website is completed. Use the secure link below to review your order. ${needsAccount ? "We also sent a separate email so you can set a password and manage your project. " : `You can find your order in your dashboard: ${esc(dashboardUrl)}. `}This order link expires in 72 hours.`,
      cta: { label: "Review my order", url: accessUrl },
    }),
  }),
  orderBalanceDue: ({ orderNumber, balanceDue, currency, paymentUrl }) => ({
    subject: `Your website is complete: balance due for ${orderNumber}`,
    ...layout({
      title: "Your website is complete",
      body: `The development work for order ${esc(orderNumber)} is complete. The remaining balance is now due. Sign in to your account to pay securely.`,
      rawHtml: moneyCallout("Balance due", balanceDue, currency),
      cta: { label: "Pay remaining balance", url: paymentUrl },
    }),
  }),
  setupOrdered: ({ order, templateNames, dashboardUrl }) => ({
    subject: `Website setup request received: ${order.orderNumber}`,
    ...layout({
      title: "We have your setup request",
      body: `Our team will set up and customise ${esc(templateNames.join(", "))} for you. Add your project instructions from your dashboard. Communication will continue through WhatsApp or live chat.`,
      cta: { label: "View my services", url: dashboardUrl },
    }),
  }),
  hostingOrdered: ({ order, plans, dashboardUrl }) => ({
    subject: `Hosting order received: ${order.orderNumber}`,
    ...layout({
      title: "Hosting order confirmed",
      body: `Your hosting (${esc(plans.join(", "))}) is being prepared. We will email you when it is live. Your domain details and renewal date are tracked in your dashboard.`,
      cta: { label: "View my hosting", url: dashboardUrl },
    }),
  }),
  hostingRenewal: ({ plan, siteName, expiresAt, days }) => {
    const timeLeft = days === 1 ? "1 day" : `${days} days`;
    return {
      subject: `Your hosting will expire in ${timeLeft}`,
      ...layout({
        title: `Your hosting will expire in ${timeLeft}`,
        body: `Your ${esc(plan)} hosting plan for ${esc(siteName || "your website")} expires on ${esc(dateLabel(expiresAt))}. Contact support to arrange renewal before service expires.`,
        cta: { label: "View hosting", url: `${env.APP_URL}/account/hosting` },
      }),
    };
  },
  domainRenewal: ({ domain, expiresAt, days }) => {
    const timeLeft = days === 1 ? "1 day" : `${days} days`;
    return {
      subject: `Your domain will expire in ${timeLeft}`,
      ...layout({
        title: `Your domain will expire in ${timeLeft}`,
        body: `Your domain ${esc(domain)} expires on ${esc(dateLabel(expiresAt))}. Contact support to arrange renewal before the domain expires.`,
        cta: { label: "View domains", url: `${env.APP_URL}/account/hosting` },
      }),
    };
  },
  paymentFailed: ({ orderNumber, reason, retryUrl }) => ({
    subject: `Payment ${reason}: order ${orderNumber}`,
    ...layout({
      title: `Your payment ${reason}`,
      body: `We could not confirm payment for order ${esc(orderNumber)}, so work has not started. You can try again any time.`,
      cta: { label: "Back to websites", url: retryUrl },
    }),
  }),
  cryptoPaymentSubmitted: ({ orderNumber }) => ({
    subject: `We’re checking your payment: order ${orderNumber}`,
    ...layout({
      title: "We’re verifying your payment",
      body: `We received your payment notice for order ${esc(orderNumber)}. Verification may take some time. We’ll email you as soon as we have an update.`,
    }),
  }),
  orderAccess: ({ links }) => ({
    subject: "Your order links",
    ...layout({
      title: "Open your development requests",
      body: `Here are secure links to your recent development requests. Each expires in 72 hours.<br><br>${links.map((l) => `${esc(l.orderNumber)}: <a href="${esc(l.url)}">open request</a>`).join("<br>")}`,
      rawText:
        links.map((l) => `${l.orderNumber}: ${l.url}`).join("\n") + "\n\n",
    }),
  }),

  verifyEmail: ({ token }) => ({
    subject: "Confirm your email address",
    ...layout({
      title: "Confirm your email",
      body: "Confirm your email address to finish creating your account. This link expires in 24 hours.",
      cta: { label: "Confirm email", url: link("/verify-email", token) },
    }),
  }),
  confirmEmailChange: ({ token }) => ({
    subject: "Confirm your new email address",
    ...layout({
      title: "Confirm your new email",
      body: "You asked to use this address for your account. Confirm it to finish the change. This link expires in 24 hours. If you did not ask for this, you can ignore this email and nothing will change.",
      cta: { label: "Confirm new email", url: link("/verify-email", token) },
    }),
  }),
  emailChangeNotice: ({ newEmail }) => ({
    subject: "Someone asked to change your account email",
    ...layout({
      title: "Email change requested",
      body: `A request was made to change your account email to <strong>${esc(newEmail)}</strong>. Nothing changes until that address is confirmed. If this wasn't you, change your password right away.`,
    }),
  }),
  resetPassword: ({ token }) => ({
    subject: "Reset your password",
    ...layout({
      title: "Reset your password",
      body: "Use the button below to choose a new password. This link expires in 1 hour. If you did not ask for this, you can ignore this email.",
      cta: {
        label: "Choose a new password",
        url: link("/reset-password", token),
      },
    }),
  }),
  activateAccount: ({ token }) => ({
    subject: "Set a password to access your purchases",
    ...layout({
      title: "Your account is ready",
      body: "Set a password to open your dashboard and manage your website projects. This link expires in 7 days.",
      cta: { label: "Set my password", url: link("/reset-password", token) },
    }),
  }),
  roleGranted: ({ role }) => ({
    subject: `You now have ${role} access`,
    ...layout({
      title: `You are now ${role === "admin" ? "an admin" : "a team member"}`,
      body: `Your account has been given ${esc(role)} access. Sign in and open the Admin link in the menu to get started.`,
      cta: { label: "Sign in", url: `${env.APP_URL}/login` },
    }),
  }),
  accountExists: () => ({
    subject: "You already have an account",
    ...layout({
      title: "You already have an account",
      body: `Someone tried to register with this email address. If it was you, sign in or reset your password at ${esc(env.APP_URL)}/login.`,
    }),
  }),
  invoicePayment: ({
    invoiceNumber,
    description,
    amount,
    currency,
    paymentUrl,
  }) => ({
    subject: `Invoice ${invoiceNumber} from Padisite`,
    ...layout({
      title: "Invoice ready for payment",
      body: `${esc(description)}. Use the secure payment link below to complete your payment.`,
      rawHtml: moneyCallout("Amount due", amount, currency),
      cta: { label: "Pay invoice", url: paymentUrl },
    }),
  }),
  invoicePaid: ({ invoiceNumber, description, amount, currency }) => ({
    subject: `Payment received for invoice ${invoiceNumber}`,
    ...layout({
      title: "Invoice payment confirmed",
      body: `We received payment for ${esc(description)}. Invoice ${esc(invoiceNumber)} is paid.`,
      rawHtml: moneyCallout("Amount paid", amount, currency),
    }),
  }),
  orderRefund: ({
    orderNumber,
    amountPaid,
    amount,
    totalRefunded,
    orderTotal,
    currency,
    reason,
    fullyRefunded,
    keepAccess,
  }) => ({
    subject: `${fullyRefunded ? "Refund processed" : "Partial refund processed"}: order ${orderNumber}`,
    ...layout({
      title: fullyRefunded ? "Order refunded" : "Partial refund processed",
      body: `A refund has been processed for order ${esc(orderNumber)}. Padisite received ${esc(formatMoney(amountPaid, currency))} for this order before refunds. ${fullyRefunded ? "The order is fully refunded." : "This is a partial refund."} ${keepAccess ? "You can continue submitting project updates from your account." : "Project updates are disabled for this order."}${reason ? `<br><br>Reason: ${esc(reason)}` : ""}`,
      rawHtml: `<table style="width:100%;border-collapse:collapse;font-size:14px;margin:16px 0 20px">${totalRow("Paid to Padisite", esc(formatMoney(amountPaid, currency)))}${row("Refund issued", esc(formatMoney(amount, currency)))}${totalRow("Total refunded", esc(formatMoney(totalRefunded, currency)))}${row("Order total", esc(formatMoney(orderTotal, currency)))}</table>`,
    }),
  }),
  databaseBackup: ({ filename, createdAt, size }) => ({
    subject: `Daily Padisite database backup: ${createdAt.slice(0, 10)}`,
    ...layout({
      title: "Daily database backup",
      body: `The SQLite database backup created at ${esc(createdAt)} is attached as ${esc(filename)} (${esc((size / 1024 / 1024).toFixed(2))} MB). Uploaded images and template files are stored separately and are not included in this attachment.`,
    }),
  }),
};
