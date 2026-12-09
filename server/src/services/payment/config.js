/**
 * Reads payment provider settings: enabled providers, crypto wallets, base currency and the
 * deposit percentage.
 */
import { settingsRepo } from "../../repositories/settings.repo.js";
import { baseCurrency } from "../pricing.service.js";

export function cryptoWallets() {
  try {
    const wallets = JSON.parse(settingsRepo.get("crypto_wallets", "[]"));
    return Array.isArray(wallets)
      ? wallets.filter(
          (wallet) =>
            wallet &&
            typeof wallet.currency === "string" &&
            typeof wallet.network === "string" &&
            typeof wallet.address === "string" &&
            wallet.address.trim().length > 0,
        )
      : [];
  } catch {
    return [];
  }
}

export function depositPercent() {
  const value = Number(settingsRepo.get("deposit_percent", "30"));
  return Number.isInteger(value) && value >= 0 && value <= 100 ? value : 30;
}

/** Credentials are encrypted in Admin Settings and never sent to the client. */
export function providerConfig() {
  const flwSandbox =
    settingsRepo.get("flutterwave_sandbox", "false") === "true";
  const flwSecret = flwSandbox
    ? settingsRepo.get("flutterwave_sandbox_secret_key")
    : settingsRepo.get("flutterwave_live_secret_key");
  const flwHash = flwSandbox
    ? settingsRepo.get("flutterwave_sandbox_webhook_hash")
    : settingsRepo.get("flutterwave_live_webhook_hash");

  const base = baseCurrency();
  const configuredMarkup = Number(settingsRepo.get("fx_markup_percent", "0"));
  const fxMarkupPercent =
    Number.isFinite(configuredMarkup) &&
    configuredMarkup >= 0 &&
    configuredMarkup <= 100
      ? configuredMarkup
      : 0;
  return {
    base,
    fxMarkupPercent,
    flutterwave: {
      enabled:
        !!flwSecret && settingsRepo.get("flutterwave_enabled", "1") !== "0",
      secretKey: flwSecret,
      webhookHash: flwHash,
      sandbox: flwSandbox,
      currency: base,
      rate: 1,
    },
    crypto: {
      enabled:
        settingsRepo.get("crypto_enabled", "0") === "1" &&
        cryptoWallets().length > 0,
      wallets: cryptoWallets(),
    },
  };
}
