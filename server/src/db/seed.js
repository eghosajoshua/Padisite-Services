/**
 * Seeds structural defaults and the first admin account (`npm run seed`).
 *
 * Idempotent: running it any number of times only ADDS what is missing. It never changes a setting, page
 * or user that already exists (even one an admin cleared to an empty/NULL value), so it is safe to run
 * against the live database. Marketplace content (templates, categories, plans, prices) is never seeded;
 * it lives in the shipped database and is carried across schema changes by `npm run db:rebuild`.
 */
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { env } from "../config/env.js";
import { initializeSchema } from "./initialize.js";
import { db, tx } from "./connection.js";
import { usersRepo } from "../repositories/users.repo.js";
import { settingsRepo } from "../repositories/settings.repo.js";

/** Structural defaults. Each value matches the fallback the code uses when the key is absent. */
export const DEFAULT_SETTINGS = Object.freeze({
  site_name: "Padisite",
  base_currency: "USD",
  fx_markup_percent: "0",
  deposit_percent: "30",
  email_provider: "console",
  email_from: "Padisite <no-reply@localhost>",
  telegram_alert_email_failed: "1",
  telegram_alert_crypto_submitted: "1",
  smtp_port: "587",
  flutterwave_sandbox: "false",
  crypto_enabled: "0",
});

/** The three policy pages linked from the site footer: [slug, title, body]. */
export const DEFAULT_PAGES = Object.freeze([
  [
    "terms",
    "Terms and Conditions",
    "By using Padisite and our website, hosting, and digital services, you agree to these Terms and Conditions. Please read them carefully before placing an order, creating an account, or using our platform.\n\n1. Services\nPadisite provides website hosting, digital products, custom setup services, support, and related solutions. We may update, improve, or discontinue any service at any time when necessary to maintain reliability, security, or compliance.\n\n2. Account Responsibility\nYou are responsible for keeping your account details accurate and secure. You must not share your login credentials, and you are responsible for all activity under your account.\n\n3. Acceptable Use\nYou agree not to use our services for unlawful, harmful, abusive, fraudulent, or disruptive activity. This includes spam, malicious code, illegal content, unauthorized access attempts, and anything that interferes with the performance or security of our platform.\n\n4. Payments and Billing\nFees are due as stated in your selected plan or service agreement. Failure to pay may result in delayed service, suspension, or termination. Subscription services continue until canceled or otherwise terminated in accordance with your plan.\n\n5. Service Availability\nWe aim to provide reliable service, but we do not guarantee uninterrupted access, zero downtime, or error-free performance. Maintenance, upgrades, and emergency changes may affect availability from time to time.\n\n6. Content and Data\nYou are responsible for the content, files, and data you upload or store through our services. You must ensure you have the rights and permissions to use that content.\n\n7. Intellectual Property\nPadisite retains ownership of its platform, branding, content, templates, and proprietary materials. You retain ownership of your own content, provided you have all rights necessary to use and share it.\n\n8. Limitation of Liability\nPadisite is not liable for indirect, incidental, or consequential damages, including loss of revenue, data, business opportunity, or reputation, unless otherwise required by law.\n\n9. Termination\nWe may suspend or terminate access to your account if you violate these terms, fail to pay, or create risk to our platform, users, or legal obligations.\n\n10. Changes to Terms\nWe may update these Terms and Conditions from time to time. Continued use of the service means you accept the updated terms.\n\n11. Contact\nIf you have questions about these terms, contact us through the support information on our website.",
  ],
  [
    "privacy",
    "Privacy Policy",
    "Padisite values your privacy and is committed to handling your personal information responsibly. This Privacy Policy explains how we collect, use, store, and protect the information you share with us.\n\n1. Information We Collect\nWe may collect information such as your name, email address, phone number, billing details, account information, website usage data, and communication records related to our services.\n\n2. How We Use Your Information\nWe use your information to provide and improve our services, process payments, send support and service notifications, verify accounts, prevent fraud, maintain security, and comply with legal obligations.\n\n3. Cookies and Analytics\nWe may use cookies and analytics tools to understand website traffic, improve performance, remember user preferences, and support a better experience.\n\n4. Sharing Information\nWe do not sell personal data. We may share information with trusted third-party providers who help us operate our platform, process payments, send communications, or provide technical support. These providers are required to protect your information appropriately.\n\n5. Security\nWe take reasonable steps to protect your information using administrative, technical, and organizational safeguards. However, no system is completely risk-free, and we cannot guarantee absolute security.\n\n6. Data Retention\nWe retain personal information only as long as needed to provide our services, meet legal requirements, resolve disputes, and enforce agreements.\n\n7. Your Rights\nDepending on your location, you may have the right to access, correct, delete, or limit the use of your personal data. To request this, contact us through the information provided on our website.\n\n8. Changes to This Policy\nWe may update this Privacy Policy from time to time. Continued use of our site or services after updates are posted means you accept the revised policy.\n\n9. Contact\nIf you have questions about this Privacy Policy, please contact us using the support or contact details available on our website.",
  ],
  [
    "refund-policy",
    "Refund Policy",
    "At Padisite, we aim to provide professional, transparent service. This Refund Policy explains when refunds may be available and how cancellations are handled.\n\n1. General Policy\nRefunds are reviewed on a case-by-case basis and depend on the type of service purchased, the work completed, and the terms of the agreement. In general, refunds are not issued for completed services, used subscriptions, or third-party fees once they have been incurred.\n\n2. Custom Work and Digital Services\nFor custom website work, setup services, design projects, and digital solutions, a partial refund may be considered only when work has not yet started or when a material issue is caused by Padisite. Once work has begun, fees for time already spent or completed deliverables are generally non-refundable.\n\n3. Hosting and Subscription Services\nHosting, subscription, and recurring services are billed according to the selected plan. If a service has already started or the billing cycle has begun, the payment is generally non-refundable unless otherwise specified in a service agreement or a billing error is identified.\n\n4. Cancellations\nYou may request cancellation at any time by contacting our support team. Cancellation takes effect according to your service agreement and the current billing cycle. Any unpaid fees for services already delivered remain due.\n\n5. Eligibility for Refunds\nA refund request may be considered when:\n- the service was not provided as agreed,\n- a material error was made on our side,\n- the purchase was made in error and the service has not yet been used,\n- the request falls within a clearly stated refund window in a specific contract or plan.\n\n6. Third-Party Services\nDomain purchases, paid plugins, licenses, and third-party services are subject to the refund or cancellation policy of the provider. We cannot guarantee refunds for transactions processed by external providers.\n\n7. How to Request a Refund\nPlease contact us with your order details, service description, and reason for the request. We will review the request and respond in a fair and timely manner.\n\n8. Dispute Resolution\nIf you believe a charge was incorrect or a service was not delivered as agreed, contact us promptly so we can review the issue and work toward a fair resolution.\n\nThis policy is intended to be clear and fair for both parties. Final terms for a specific project or plan may override this general policy where a written agreement applies.",
  ],
]);

/**
 * Adds missing defaults and, when `admin` is given, the admin account.
 * @param {{ admin?: { email?: string, password?: string, name?: string }, bcryptCost?: number }} options
 * @returns {{ createdSchema: boolean, settingsAdded: string[], pagesAdded: string[],
 *   admin: "created" | "exists" | "conflict" | "skipped", adminEmail: string | null }}
 *   admin: `conflict` means the email belongs to a non-staff account; it is reported, never promoted.
 */
export function seedDatabase({ admin = {}, bcryptCost = env.BCRYPT_COST } = {}) {
  const createdSchema = initializeSchema();
  const email = admin.email?.trim().toLowerCase() || null;
  const wantsAdmin = Boolean(email && admin.password);
  const existing = wantsAdmin ? usersRepo.findByEmail(email) : null;
  // Hash outside the write transaction (bcrypt is slow) and only when an account will be created.
  const passwordHash =
    wantsAdmin && !existing ? bcrypt.hashSync(admin.password, bcryptCost) : null;

  return tx(() => {
    const settingsAdded = Object.entries(DEFAULT_SETTINGS)
      .filter(([key, value]) => settingsRepo.addIfMissing(key, value))
      .map(([key]) => key);

    const addPage = db.prepare(
      "INSERT INTO pages (slug, title, body) VALUES (?, ?, ?) ON CONFLICT(slug) DO NOTHING",
    );
    const pagesAdded = DEFAULT_PAGES.filter(
      ([slug, title, body]) => addPage.run(slug, title, body).changes > 0,
    ).map(([slug]) => slug);

    let adminState = "skipped";
    if (wantsAdmin && existing) {
      adminState = existing.role === "customer" ? "conflict" : "exists";
    } else if (wantsAdmin) {
      usersRepo.create({
        email,
        passwordHash,
        name: admin.name?.trim() || "Padisite Admin",
        role: "admin",
        verified: true,
      });
      adminState = "created";
    }
    return {
      createdSchema,
      settingsAdded,
      pagesAdded,
      admin: adminState,
      adminEmail: email,
    };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const report = seedDatabase({
    admin: {
      email: env.SEED_ADMIN_EMAIL,
      password: env.SEED_ADMIN_PASSWORD,
      name: env.SEED_ADMIN_NAME,
    },
  });
  if (report.createdSchema) console.log("Created a new database from schema.sql.");
  console.log(
    `Settings added: ${report.settingsAdded.join(", ") || "none (all present)"}`,
  );
  console.log(`Pages added: ${report.pagesAdded.join(", ") || "none (all present)"}`);
  const adminMessages = {
    skipped:
      "Admin: skipped (set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD to create one).",
    created: `Admin: created ${report.adminEmail}.`,
    exists: `Admin: ${report.adminEmail} already exists; left unchanged.`,
    conflict: `Admin: ${report.adminEmail} belongs to a CUSTOMER account. It was NOT promoted; use another email.`,
  };
  console.log(adminMessages[report.admin]);
  if (report.admin === "created")
    console.log("Remove SEED_ADMIN_PASSWORD from the environment now that the account exists.");
}
