/**
 * Background jobs: reconcile pending payments, expire hosting/domains, renewal reminders, daily
 * backup. Triggered by timers and the cron endpoint.
 */
import fs from "node:fs";
import path from "node:path";
import { createGzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { db } from "../db/connection.js";
import {
  applyInvoicePaymentUpdate,
  applyPaymentUpdate,
  reconcile,
  reconcileInvoicePayment,
} from "../services/payment/index.js";
import {
  expireStaleCheckouts,
  reconcileCheckoutPayment,
} from "../services/checkout.service.js";
import { sessionsRepo } from "../repositories/sessions.repo.js";
import { settingsRepo } from "../repositories/settings.repo.js";
import { backup } from "../db/backup.js";
import { sendEmail } from "../services/email/index.js";
import { purgeExpiredTokens } from "../services/accessToken.service.js";
import { nowIso } from "../utils/time.js";

const PENDING_REQUEST_TTL_HOURS = 48;

/** Safety net for missed webhooks: re-verify stale pending payments and expire abandoned requests. */
export async function reconcilePending() {
  const stale = db
    .prepare(
      `SELECT p.id FROM payments p JOIN development_requests dr ON dr.id = p.request_id
       WHERE dr.status IN ('awaiting_payment','confirm_payment','in_progress')
         AND p.status IN ('initiated','pending') AND p.checkout_payment_id IS NULL AND p.created_at < ?`,
    )
    .all(new Date(Date.now() - 2 * 60_000).toISOString());
  for (const p of stale) {
    try {
      await reconcile(p.id);
    } catch (e) {
      console.error("[job reconcile]", p.id, e.message);
    }
  }

  const staleInvoices = db
    .prepare(
      `SELECT p.id FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id
       WHERE i.status IN ('awaiting_payment','confirm_payment')
         AND p.status IN ('initiated','pending') AND p.checkout_payment_id IS NULL AND p.created_at < ?`,
    )
    .all(new Date(Date.now() - 2 * 60_000).toISOString());
  for (const payment of staleInvoices) {
    try {
      await reconcileInvoicePayment(payment.id);
    } catch (error) {
      console.error("[job reconcile invoice]", payment.id, error.message);
    }
  }

  // Cart payments are verified and expired as one unit (never per item).
  for (const cart of db
    .prepare(
      `SELECT id FROM checkout_payments
       WHERE status IN ('initiated','pending') AND provider != 'manual_crypto' AND created_at < ?`,
    )
    .all(new Date(Date.now() - 2 * 60_000).toISOString())) {
    try {
      await reconcileCheckoutPayment(cart.id);
    } catch (error) {
      console.error("[job reconcile cart]", cart.id, error.message);
    }
  }

  const cutoff = new Date(
    Date.now() - PENDING_REQUEST_TTL_HOURS * 3_600_000,
  ).toISOString();
  expireStaleCheckouts(cutoff);
  for (const p of db
    .prepare(
      `SELECT p.id FROM payments p JOIN development_requests dr ON dr.id = p.request_id
       WHERE dr.status IN ('awaiting_payment','confirm_payment')
         AND p.status IN ('initiated','pending') AND p.checkout_payment_id IS NULL AND dr.created_at < ?`,
    )
    .all(cutoff)) {
    await applyPaymentUpdate(p.id, { status: "expired" });
  }

  const expiredInvoicePayments = db
    .prepare(
      `SELECT p.id FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id
       WHERE i.status IN ('awaiting_payment','confirm_payment')
         AND p.status IN ('initiated','pending') AND p.checkout_payment_id IS NULL AND i.created_at < ?`,
    )
    .all(cutoff);
  for (const payment of expiredInvoicePayments)
    await applyInvoicePaymentUpdate(payment.id, { status: "expired" });
}

/** Hosting runs on its own lifecycle: mark active subscriptions past their expiry date as expired. Renewal is recorded manually by an admin. */
export function expireHosting() {
  return db
    .prepare(
      "UPDATE hosting_subscriptions SET status = 'expired', updated_at = ? WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at < ?",
    )
    .run(nowIso(), nowIso()).changes;
}

export function expireDomains() {
  return db
    .prepare(
      "UPDATE domain_subscriptions SET status = 'expired', updated_at = ? WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at < ?",
    )
    .run(nowIso(), nowIso()).changes;
}

export async function sendRenewalReminders() {
  for (const days of [30, 7, 1]) {
    const offset = `+${days} days`;
    const hosting = db
      .prepare(
        `SELECT id, email, site_name, plan_name_snapshot AS plan, expires_at
         FROM hosting_subscriptions
         WHERE status = 'active' AND expires_at IS NOT NULL AND date(expires_at) = date('now', ?)`,
      )
      .all(offset);
    for (const subscription of hosting) {
      await sendEmail(
        "hostingRenewal",
        subscription.email,
        { ...subscription, days },
        {
          reminderKey: `hosting:${subscription.id}:${subscription.expires_at.slice(0, 10)}:${days}`,
        },
      );
    }

    const domains = db
      .prepare(
        `SELECT id, email, domain_name, tld_snapshot, expires_at
         FROM domain_subscriptions
         WHERE status = 'active' AND expires_at IS NOT NULL AND date(expires_at) = date('now', ?)`,
      )
      .all(offset);
    for (const subscription of domains) {
      const domain = subscription.domain_name
        ? subscription.domain_name.endsWith(subscription.tld_snapshot)
          ? subscription.domain_name
          : `${subscription.domain_name}${subscription.tld_snapshot}`
        : `your ${subscription.tld_snapshot} domain`;
      await sendEmail(
        "domainRenewal",
        subscription.email,
        { domain, expiresAt: subscription.expires_at, days },
        {
          reminderKey: `domain:${subscription.id}:${subscription.expires_at.slice(0, 10)}:${days}`,
        },
      );
    }
  }
}

/** Makes one consistent database backup each UTC day and emails a compressed copy. */
export async function sendDailyDatabaseBackup() {
  const today = new Date().toISOString().slice(0, 10);
  let backupPath = settingsRepo.get("daily_db_backup_path");
  if (
    settingsRepo.get("daily_db_backup_date") !== today ||
    !backupPath ||
    !fs.existsSync(backupPath)
  ) {
    backupPath = await backup();
    settingsRepo.set("daily_db_backup_date", today);
    settingsRepo.set("daily_db_backup_path", backupPath);
  }
  if (settingsRepo.get("daily_db_backup_email_attempt_date") === today)
    return false;

  const recipient =
    settingsRepo.get("backup_email") ||
    db
      .prepare(
        "SELECT email FROM users WHERE role = 'admin' AND status = 'active' ORDER BY id DESC LIMIT 1",
      )
      .get()?.email;
  if (!recipient) {
    settingsRepo.set("daily_db_backup_email_attempt_date", today);
    console.error(
      "[daily backup] no backup email or active admin email is configured",
    );
    return false;
  }

  const compressedPath = `${backupPath}.gz`;
  let compressedReady = false;
  try {
    await pipeline(
      fs.createReadStream(backupPath),
      createGzip(),
      fs.createWriteStream(compressedPath),
    );
    compressedReady = true;
    const stat = fs.statSync(compressedPath);
    const sent = await sendEmail(
      "databaseBackup",
      recipient,
      {
        filename: path.basename(compressedPath),
        createdAt: new Date().toISOString(),
        size: stat.size,
      },
      {
        attachments: [
          { filename: path.basename(compressedPath), path: compressedPath },
        ],
      },
    );
    if (!sent)
      console.error(
        `[daily backup] email delivery failed for ${recipient}; local backup retained at ${backupPath}`,
      );
    return sent;
  } finally {
    if (!compressedReady) fs.rmSync(compressedPath, { force: true });
    settingsRepo.set("daily_db_backup_email_attempt_date", today);
  }
}

export async function runAllJobs() {
  await reconcilePending();
  await sendRenewalReminders();
  expireHosting();
  expireDomains();
  sessionsRepo.purgeExpired();
  purgeExpiredTokens();
  await sendDailyDatabaseBackup();
}

export function startJobs() {
  sendDailyDatabaseBackup().catch((e) => console.error("[daily backup]", e));
  sendRenewalReminders().catch((e) => console.error("[renewal reminders]", e));
  const t = setInterval(
    () => runAllJobs().catch((e) => console.error("[jobs]", e)),
    5 * 60_000,
  );
  t.unref();
}
