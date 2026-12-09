/**
 * Records anonymous visits and optionally alerts the owner.
 */
import { randomUUID, createHash } from "node:crypto";
import { db } from "../db/connection.js";
import { isProd } from "../config/env.js";
import { settingsRepo } from "../repositories/settings.repo.js";
import { notifyVisitorTelegram } from "./telegram.service.js";
import { detectCountryCode } from "./location.service.js";

const COOKIE = "padisite_visitor";
const RETENTION_MS = 24 * 60 * 60 * 1000;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;
let lastPruneAt = 0;

async function countryName(req) {
  const code = await detectCountryCode(req);
  return code
    ? (new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code)
    : "Unknown";
}

const clean = (value) =>
  String(value ?? "")
    .replace(/[\r\n]/g, " ")
    .slice(0, 200);

function displayIp(ip) {
  const normalized = ip?.replace(/^::ffff:/i, "") ?? "";
  if (normalized === "::1" || /^127(?:\.\d{1,3}){3}$/.test(normalized))
    return "Loopback (localhost test; public visitor IP unavailable)";
  return clean(ip || "Unknown");
}

export function trackVisitor(req, res, pagePath) {
  if (settingsRepo.get("visitor_alerts_enabled") !== "1")
    return { enabled: false, firstVisit: false };

  const userAgent = req.get("user-agent") ?? "";
  const isBot =
    /bot|crawler|spider|headless|phantom|curl|wget|scrapy|python-requests/i.test(
      userAgent,
    );
  let visitorHash;
  if (isBot) {
    visitorHash = createHash("sha256")
      .update(`bot:${req.ip || req.socket?.remoteAddress || "unknown"}`)
      .digest("hex");
  } else {
    let visitorId = req.cookies?.[COOKIE];
    if (!visitorId || !/^[a-f\d-]{36}$/i.test(visitorId)) {
      visitorId = randomUUID();
      res.cookie(COOKIE, visitorId, {
        httpOnly: true,
        sameSite: "lax",
        secure: isProd,
        maxAge: RETENTION_MS,
        path: "/",
      });
    }
    visitorHash = createHash("sha256").update(visitorId).digest("hex");
  }

  const now = new Date();
  const cutoff = new Date(now.getTime() - RETENTION_MS).toISOString();
  if (now.getTime() - lastPruneAt >= PRUNE_INTERVAL_MS) {
    db.prepare("DELETE FROM visitor_alerts WHERE first_seen_at < ?").run(
      cutoff,
    );
    lastPruneAt = now.getTime();
  }
  db.prepare(
    "DELETE FROM visitor_alerts WHERE visitor_hash = ? AND first_seen_at < ?",
  ).run(visitorHash, cutoff);
  const inserted = db
    .prepare(
      "INSERT OR IGNORE INTO visitor_alerts (visitor_hash, first_seen_at) VALUES (?, ?)",
    )
    .run(visitorHash, now.toISOString());
  if (inserted.changes !== 1) return { enabled: true, firstVisit: false };
  const visitorCount = db
    .prepare(
      "SELECT COUNT(*) AS count FROM visitor_alerts WHERE first_seen_at >= ?",
    )
    .get(cutoff).count;

  const customer = req.user?.role === "customer" ? req.user : null;
  const type = isBot
    ? "Bot (best-effort detection)"
    : customer
      ? "Customer"
      : req.user
        ? "Staff/admin"
        : "Guest";
  void (async () => {
    const message = [
      "First-time browser visit",
      `Unique visitors in the last 24 hours: ${visitorCount}`,
      `Type: ${type}`,
      `IP: ${displayIp(req.ip)}`,
      `Country: ${await countryName(req)}`,
      `Page: ${clean(pagePath)}`,
      customer?.name ? `Name: ${clean(customer.name)}` : null,
      customer?.email ? `Email: ${clean(customer.email)}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    await notifyVisitorTelegram(message);
  })();
  return { enabled: true, firstVisit: true };
}
