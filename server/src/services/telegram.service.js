/**
 * Optional Telegram alerts for development requests, payments and visitors.
 */
import { settingsRepo } from "../repositories/settings.repo.js";

const ALERT_EMOJIS = {
  new_user: "👤",
  new_order: "🛒",
  custom_quote: "🎨",
  order_paid: "✅",
  crypto_submitted: "🪙",
  order_failed: "⚠️",
  email_failed: "📧",
};

const ALERT_SETTINGS = {
  new_user: "telegram_alert_new_user",
  new_order: "telegram_alert_new_order",
  custom_quote: "telegram_alert_new_order",
  order_paid: "telegram_alert_order_paid",
  crypto_submitted: "telegram_alert_crypto_submitted",
  order_failed: "telegram_alert_order_failed",
  email_failed: "telegram_alert_email_failed",
};

async function sendTelegramMessage(token, chatId, text) {
  const response = await fetch(
    `https://api.telegram.org/bot${token}/sendMessage`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
      signal: AbortSignal.timeout(8000),
    },
  );
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok)
    throw new Error(result?.description || "Telegram rejected the message.");
}

export async function sendTelegramTest() {
  const token = settingsRepo.get("telegram_bot_token");
  const chatId = settingsRepo.get("telegram_chat_id");
  if (!token || !chatId)
    throw new Error("Save the Telegram bot token and chat ID first.");
  await sendTelegramMessage(
    token,
    chatId,
    "✅ Padisite Telegram alerts are connected.",
  );
}

export async function sendVisitorTelegramTest() {
  const token = settingsRepo.get("visitor_telegram_bot_token");
  const chatId = settingsRepo.get("visitor_telegram_chat_id");
  if (!token || !chatId)
    throw new Error("Save the visitor bot token and chat ID first.");
  await sendTelegramMessage(
    token,
    chatId,
    "👀 Padisite first-time visitor alerts are connected.",
  );
}

export async function notifyVisitorTelegram(text) {
  if (settingsRepo.get("visitor_alerts_enabled") !== "1") return;
  const token = settingsRepo.get("visitor_telegram_bot_token");
  const chatId = settingsRepo.get("visitor_telegram_chat_id");
  if (!token || !chatId) return;
  try {
    await sendTelegramMessage(token, chatId, `👀 ${text}`);
  } catch {
    console.error("[telegram] visitor alert delivery failed");
  }
}

export async function notifyTelegram(event, text) {
  const setting = ALERT_SETTINGS[event];
  const enabled = setting ? settingsRepo.get(setting) : null;
  if (
    !setting ||
    (enabled !== "1" && !(event === "crypto_submitted" && enabled == null))
  )
    return;
  const token = settingsRepo.get("telegram_bot_token");
  const chatId = settingsRepo.get("telegram_chat_id");
  if (!token || !chatId) return;
  try {
    await sendTelegramMessage(
      token,
      chatId,
      `${ALERT_EMOJIS[event] ?? "🔔"} ${text}`,
    );
  } catch {
    console.error(`[telegram] ${event} alert delivery failed`);
  }
}
