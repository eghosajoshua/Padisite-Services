/**
 * Sends email through SMTP (or logs to console in development) and records every send in
 * email_logs.
 */
import { env } from "../../config/env.js";
import nodemailer from "nodemailer";
import { db } from "../../db/connection.js";
import { emailTemplates } from "./templates.js";
import { settingsRepo } from "../../repositories/settings.repo.js";
import { badRequest, notFound } from "../../utils/errors.js";
import { notifyTelegram } from "../telegram.service.js";

function normalizeSmtpHost(value) {
  if (!value) return value;
  const trimmed = String(value).trim();
  if (trimmed.includes("://")) {
    try {
      return new URL(trimmed).hostname;
    } catch {
      // Fall through and strip host-like URL syntax below.
    }
  }
  return trimmed
    .replace(/^\/?\/?/, "")
    .split("/")[0]
    .replace(/:\d+$/, "");
}

// Email configuration is managed in Admin Settings. Secrets are encrypted at rest.
const cfg = () => ({
  provider: settingsRepo.get("email_provider") || "console",
  from: settingsRepo.get("email_from") || "Padisite <no-reply@localhost>",
  smtp: {
    host: normalizeSmtpHost(settingsRepo.get("smtp_host")),
    port: Number(settingsRepo.get("smtp_port")) || 587,
    user: settingsRepo.get("smtp_user"),
    pass: settingsRepo.get("smtp_pass"),
  },
});

/** In-memory record of console-provider emails (used by tests). */
export const outbox = [];

async function deliver({ to, subject, html, text, attachments = [] }) {
  const c = cfg();
  if (c.provider === "console") {
    outbox.push({
      to,
      subject,
      text,
      attachments: attachments.map(({ filename, path }) => ({
        filename,
        path,
      })),
    });
    if (env.NODE_ENV !== "test")
      console.log(`\n[email:console] to=${to} subject="${subject}"\n${text}\n`);
    return;
  }
  const transport = nodemailer.createTransport({
    host: c.smtp.host,
    port: c.smtp.port,
    secure: c.smtp.port === 465,
    auth: c.smtp.user ? { user: c.smtp.user, pass: c.smtp.pass } : undefined,
  });
  await transport.sendMail({
    from: c.from,
    to,
    subject,
    html,
    text,
    attachments,
  });
}

async function sendLoggedEmail({
  template,
  to,
  subject,
  html,
  text,
  developmentRequestId = null,
  orderId = null,
  attachments = [],
  resendOf = null,
  reminderKey = null,
}) {
  const savedAttachments = attachments.map(({ filename, path }) => ({
    filename,
    path,
  }));
  const inserted = db
    .prepare(
      `INSERT OR IGNORE INTO email_logs
        (to_email, template, subject, html_body, text_body, status, attachments_json, development_request_id, resend_of, reminder_key)
       VALUES (?, ?, ?, ?, ?, 'sending', ?, ?, ?, ?)`,
    )
    .run(
      to,
      template,
      subject,
      html,
      text,
      JSON.stringify(savedAttachments),
      developmentRequestId ?? orderId,
      resendOf,
      reminderKey,
    );
  if (!inserted.changes) return { id: null, sent: false, duplicate: true };

  const id = Number(inserted.lastInsertRowid);
  let error = null;
  try {
    await deliver({ to, subject, html, text, attachments });
  } catch (e) {
    error = String(e.message).slice(0, 500);
    console.error("[email] failed", template, error);
    const alertError = error.replace(/[\r\n]+/g, " ").slice(0, 240);
    void notifyTelegram(
      "email_failed",
      [
        "Email delivery failed",
        `To: ${to}`,
        `Subject: ${subject || template}`,
        `Reason: ${alertError}`,
      ].join("\n"),
    ).catch((telegramError) => {
      console.error(
        "[telegram] email failure alert dispatch failed",
        telegramError.message,
      );
    });
  }
  db.prepare("UPDATE email_logs SET status = ?, error = ? WHERE id = ?").run(
    error ? "failed" : "sent",
    error,
    id,
  );
  return { id, sent: !error, error };
}

/** Sends a named template and stores the exact message for admin review/retry. */
export async function sendEmail(
  template,
  to,
  data = {},
  {
    developmentRequestId = null,
    orderId = null,
    attachments = [],
    reminderKey = null,
  } = {},
) {
  const built = emailTemplates[template](data);
  const result = await sendLoggedEmail({
    template,
    to,
    ...built,
    developmentRequestId: developmentRequestId ?? orderId,
    attachments,
    reminderKey,
  });
  return result.sent;
}

export async function resendLoggedEmail(id) {
  const original = db
    .prepare(
      `SELECT id, to_email, template, subject, html_body, text_body, development_request_id, attachments_json
       FROM email_logs WHERE id = ?`,
    )
    .get(id);
  if (!original) throw notFound("Email record not found.");
  if (!original.html_body && !original.text_body)
    throw badRequest("This email has no saved message content to resend.");

  let attachments;
  try {
    attachments = JSON.parse(original.attachments_json || "[]");
  } catch {
    attachments = [];
  }
  return sendLoggedEmail({
    template: original.template,
    to: original.to_email,
    subject: original.subject,
    html: original.html_body,
    text: original.text_body,
    developmentRequestId: original.development_request_id,
    attachments,
    resendOf: original.id,
  });
}
