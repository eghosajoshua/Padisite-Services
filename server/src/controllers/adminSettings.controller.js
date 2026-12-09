/**
 * Admin settings: site, payment providers, notification channels, maintenance mode, backups and
 * email configuration.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ZipArchive } from "archiver";
import { backup as sqliteBackup } from "node:sqlite";
import { db } from "../db/connection.js";
import { databasePath, storageDir } from "../config/env.js";
import { z } from "zod";
import { settingsRepo } from "../repositories/settings.repo.js";
import { audit } from "../services/audit.service.js";
import {
  storeImage,
  deleteImage,
  discardUploads,
} from "../services/storage.service.js";
import { badRequest } from "../utils/errors.js";

const str = (max) => z.string().trim().max(max);
const url = z.union([
  z.literal(""),
  z
    .string()
    .trim()
    .max(300)
    .refine((u) => {
      try {
        return ["http:", "https:"].includes(new URL(u).protocol);
      } catch {
        return false;
      }
    }, "Use a full http(s) URL"),
]);
const bool = z.boolean().transform((b) => (b ? "1" : "0"));

const PLAIN = {
  site_name: str(100).min(1),
  maintenance_mode: bool,
  maintenance_message: str(500),
  contact_email: z.union([z.literal(""), z.string().trim().email()]),
  backup_email: z.union([z.literal(""), z.string().trim().email()]),
  support_info: str(2000),
  template_store_url: url,
  social_facebook: url,
  social_twitter: url,
  social_instagram: url,
  social_linkedin: url,
  social_youtube: url,
  seo_title: str(70),
  seo_description: str(200),
  base_currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, "Use a 3-letter currency code"),
  fx_markup_percent: z.coerce.number().min(0).max(100).transform(String),
  deposit_percent: z.coerce.number().int().min(0).max(100).transform(String),
  tawk_property_id: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]*$/)
    .max(60),
  tawk_widget_id: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]*$/)
    .max(60),
  telegram_chat_id: str(120),
  telegram_alert_new_user: bool,
  telegram_alert_new_order: bool,
  telegram_alert_order_paid: bool,
  telegram_alert_order_failed: bool,
  telegram_alert_crypto_submitted: bool,
  telegram_alert_email_failed: bool,
  visitor_alerts_enabled: bool,
  general_discount_enabled: bool,
  general_discount_type: z.enum(["percent", "fixed"]),
  general_discount_percent: z.number().int().min(0).max(100).transform(String),
  general_discount_amount: z.coerce
    .number()
    .int()
    .min(1)
    .max(100_000_00)
    .transform(String),
  visitor_telegram_chat_id: str(120),
  whatsapp_number: z.union([
    z.literal(""),
    z
      .string()
      .trim()
      .regex(/^\+?[0-9\s()-]{8,30}$/, "Use an international phone number")
      .max(30),
  ]),
  flutterwave_enabled: bool,
  flutterwave_sandbox: z.boolean().transform((b) => (b ? "true" : "false")),
  crypto_enabled: bool,
  crypto_wallets: z
    .array(
      z
        .object({
          currency: z
            .string()
            .trim()
            .toUpperCase()
            .regex(/^[A-Z0-9]{2,15}$/),
          network: str(80),
          address: str(500).min(1),
          icon: z
            .string()
            .trim()
            .regex(/^\/uploads\/images\/[A-Za-z0-9._-]+$/)
            .optional()
            .default(""),
          isDefault: z.boolean().optional().default(false),
        })
        .strict(),
    )
    .max(20)
    .superRefine((wallets, ctx) => {
      const seen = new Set();
      let defaultCount = 0;
      wallets.forEach((wallet, index) => {
        const key = `${wallet.currency.toLowerCase()}:${wallet.network.trim().toLowerCase()}`;
        if (seen.has(key))
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [index, "currency"],
            message: "A wallet for this asset and network already exists.",
          });
        seen.add(key);
        if (wallet.isDefault) defaultCount += 1;
      });
      if (defaultCount > 1)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Choose only one default wallet.",
        });
    })
    .transform(JSON.stringify),
  email_provider: z.enum(["console", "smtp"]),
  email_from: str(200),
  smtp_host: str(200),
  smtp_port: z.number().int().min(1).max(65535).transform(String),
  smtp_user: str(200),
};
const SECRETS = [
  "flutterwave_sandbox_secret_key",
  "flutterwave_live_secret_key",
  "flutterwave_sandbox_webhook_hash",
  "flutterwave_live_webhook_hash",
  "smtp_pass",
  "telegram_bot_token",
  "visitor_telegram_bot_token",
];

export const settingsSchema = z
  .object({
    ...Object.fromEntries(
      Object.entries(PLAIN).map(([k, v]) => [k, v.optional()]),
    ),
    logo_path: z.null().optional(),
    logo_dark_path: z.null().optional(),
    favicon_path: z.null().optional(),
    ...Object.fromEntries(
      SECRETS.map((k) => [
        k,
        ["telegram_bot_token", "visitor_telegram_bot_token"].includes(k)
          ? z
              .union([
                z
                  .string()
                  .trim()
                  .regex(/^\d+:[A-Za-z0-9_-]{20,}$/),
                z.null(),
              ])
              .optional()
          : z.union([z.string().trim().max(500), z.null()]).optional(),
      ]),
    ),
  })
  .strict();

const BOOL_KEYS = [
  "flutterwave_enabled",
  "crypto_enabled",
  "general_discount_enabled",
];
const ALERT_BOOL_KEYS = [
  "telegram_alert_new_user",
  "telegram_alert_new_order",
  "telegram_alert_order_paid",
  "telegram_alert_order_failed",
  "telegram_alert_crypto_submitted",
  "telegram_alert_email_failed",
  "visitor_alerts_enabled",
];

async function writeBackupArchive(databaseFile, archiveFile) {
  await new Promise((resolve, reject) => {
    const output = fs.createWriteStream(archiveFile);
    const archive = new ZipArchive({ zlib: { level: 6 } });
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      archive.destroy();
      output.destroy();
      reject(error);
    };

    output.once("close", () => {
      if (settled) return;
      settled = true;
      resolve();
    });
    output.once("error", fail);
    archive.once("error", fail);
    archive.pipe(output);
    archive.file(databaseFile, { name: "database/padisite.db" });
    archive.directory(storageDir, "storage");
    archive.finalize().catch(fail);
  });
}

function removeBackupTemp(dir) {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}

export const adminSettings = {
  get(req, res) {
    const values = {};
    for (const k of Object.keys(PLAIN)) {
      let v = settingsRepo.get(k);
      if (k === "deposit_percent" && v == null) v = "30";
      if (k === "crypto_enabled" && v == null) v = "0";
      if (k === "telegram_alert_crypto_submitted" && v == null) v = "1";
      if (k === "maintenance_mode") v = v === "1";
      else if (k === "general_discount_enabled") v = v === "1";
      else if (BOOL_KEYS.includes(k)) v = v !== "0";
      if (ALERT_BOOL_KEYS.includes(k)) v = v === "1";
      if (k === "flutterwave_sandbox") v = v === "true";
      if (k === "crypto_wallets") {
        try {
          v = JSON.parse(v ?? "[]");
          v = Array.isArray(v)
            ? v.map(({ currency, network, address, icon, isDefault }) => ({
                currency,
                network,
                address,
                icon: icon ?? "",
                isDefault: isDefault === true,
              }))
            : [];
        } catch {
          v = [];
        }
      }
      values[k] = v ?? (k === "fx_markup_percent" ? "0" : "");
    }
    for (const k of [
      "smtp_port",
      "general_discount_percent",
      "general_discount_amount",
      "fx_markup_percent",
    ])
      if (values[k] != null && values[k] !== "") values[k] = Number(values[k]);
    values.logo_path = settingsRepo.get("logo_path");
    values.logo_dark_path = settingsRepo.get("logo_dark_path");
    values.favicon_path = settingsRepo.get("favicon_path");
    // Secrets are never returned directly; expose only a short masked preview.
    const secrets = Object.fromEntries(
      SECRETS.map((k) => [k, settingsRepo.get(k) != null]),
    );
    const previews = Object.fromEntries(
      SECRETS.map((k) => {
        const value = settingsRepo.get(k);
        const visibleLength = 12;
        return [
          k,
          value
            ? `${value.slice(0, visibleLength)}${"*".repeat(Math.min(Math.max(value.length - visibleLength, 1), 12))}`
            : null,
        ];
      }),
    );
    res.json({ values, secrets, previews });
  },
  update(req, res) {
    const changed = [];
    for (const [k, v] of Object.entries(req.body)) {
      if (SECRETS.includes(k)) {
        if (v === undefined) continue;
        if (v === null || v === "") {
          if (v === null) {
            settingsRepo.delete(k);
            changed.push(k);
          }
          continue;
        }
        settingsRepo.set(k, v, { secret: true });
        changed.push(k);
      } else if (
        ["logo_path", "logo_dark_path", "favicon_path"].includes(k) &&
        v === null
      ) {
        const old = settingsRepo.get(k);
        if (old) deleteImage(old);
        settingsRepo.delete(k);
        changed.push(k);
      } else if (k === "crypto_wallets" && v !== undefined) {
        const previous = JSON.parse(settingsRepo.get(k, "[]"));
        const next = JSON.parse(v);
        const nextIcons = new Set(
          next.map((wallet) => wallet.icon).filter(Boolean),
        );
        for (const wallet of previous)
          if (wallet.icon && !nextIcons.has(wallet.icon))
            deleteImage(wallet.icon);
        settingsRepo.set(k, v);
        changed.push(k);
      } else if (v !== undefined) {
        settingsRepo.set(k, v);
        changed.push(k);
      }
    }
    audit({
      actorId: req.user.id,
      action: "settings.update",
      entity: "settings",
      after: { keys: changed },
      ip: req.ip,
    }); // names only, never values
    res.json({ ok: true, changed });
  },
  async testTelegram(req, res) {
    try {
      const { sendTelegramTest } =
        await import("../services/telegram.service.js");
      await sendTelegramTest();
      res.json({ ok: true });
    } catch (error) {
      throw badRequest(error.message || "Telegram test message failed.");
    }
  },
  async testVisitorTelegram(req, res) {
    try {
      const { sendVisitorTelegramTest } =
        await import("../services/telegram.service.js");
      await sendVisitorTelegramTest();
      res.json({ ok: true });
    } catch (error) {
      throw badRequest(error.message || "Visitor bot test message failed.");
    }
  },
  async downloadBackup(req, res, next) {
    let tempDir;
    try {
      tempDir = await fs.promises.mkdtemp(
        path.join(os.tmpdir(), "padisite-backup-"),
      );
      const databaseFile = path.join(tempDir, "padisite.db");
      const archiveFile = path.join(tempDir, "padisite-backup.zip");
      await sqliteBackup(db, databaseFile);
      await writeBackupArchive(databaseFile, archiveFile);
      audit({
        actorId: req.user.id,
        action: "backup.download",
        entity: "backup",
        ip: req.ip,
      });
    } catch (error) {
      removeBackupTemp(tempDir);
      throw error;
    }

    const filename = `padisite-backup-${new Date().toISOString().slice(0, 10)}.zip`;
    res.download(
      path.join(tempDir, "padisite-backup.zip"),
      filename,
      (error) => {
        removeBackupTemp(tempDir);
        if (!error) return;
        if (!res.headersSent) return next(error);
        if (!res.destroyed) res.destroy(error);
      },
    );
  },
  image(key) {
    return async (req, res) => {
      const f = req.files?.[0];
      if (!f) throw badRequest("Choose an image.");
      let p;
      try {
        p = await storeImage(f);
      } finally {
        discardUploads(req.files);
      }
      const old = settingsRepo.get(key);
      if (old) deleteImage(old);
      settingsRepo.set(key, p);
      audit({
        actorId: req.user.id,
        action: `settings.${key}`,
        entity: "settings",
        ip: req.ip,
      });
      res.status(201).json({ path: p });
    };
  },
  async uploadCryptoWalletIcon(req, res) {
    const file = req.files?.[0];
    if (!file) throw badRequest("Choose an icon image to upload.");
    try {
      const icon = await storeImage(file);
      res.status(201).json({ icon });
    } finally {
      discardUploads(req.files);
    }
  },
};
