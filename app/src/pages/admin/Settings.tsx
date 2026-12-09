/**
 * Admin settings (site, payments, notifications, maintenance, backups, pages).
 */
const COMMON_TOKEN_NETWORKS = [
  "Ethereum (ERC-20)",
  "BNB Smart Chain (BEP-20)",
  "Tron (TRC-20)",
  "Solana",
  "Polygon",
  "Arbitrum One",
  "Optimism",
  "Base",
  "Avalanche C-Chain",
];
const NETWORKS_BY_ASSET: Record<string, string[]> = {
  ADA: ["Cardano"],
  AVAX: ["Avalanche C-Chain"],
  BCH: ["Bitcoin Cash"],
  BNB: ["BNB Smart Chain (BEP-20)", "BNB Beacon Chain (BEP-2)"],
  BTC: ["Bitcoin"],
  DOGE: ["Dogecoin"],
  DOT: ["Polkadot"],
  ETH: ["Ethereum (ERC-20)", "Arbitrum One", "Optimism", "Base"],
  LTC: ["Litecoin"],
  SOL: ["Solana"],
  TON: ["The Open Network (TON)"],
  TRX: ["Tron (TRC-20)"],
  USDC: [
    "Ethereum (ERC-20)",
    "Solana",
    "Polygon",
    "Arbitrum One",
    "Base",
    "BNB Smart Chain (BEP-20)",
    "Avalanche C-Chain",
  ],
  USDT: COMMON_TOKEN_NETWORKS,
  XRP: ["XRP Ledger"],
};
import * as I from "../../components/icons";
import { FormEvent, useEffect, useState } from "react";
import { IconTrash } from "../../components/icons";
import {
  Alert,
  Badge,
  Button,
  Card,
  Check,
  ConfirmModal,
  Input,
  Modal,
  PageTitle,
  Select,
  Skeleton,
  Textarea,
} from "../../components/ui";
import { api, ApiError, upload } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { useToast } from "../../context/ToastContext";
import { useAuth } from "../../context/AuthContext";
import { useSettings } from "../../context/SettingsContext";

const TABS = [
  "General",
  "Maintenance",
  "Payments",
  "Email",
  "Telegram",
  "Visitor alerts",
  "Legal pages",
  "Team",
  "Security",
  "Backups",
] as const;
type Tab = (typeof TABS)[number];

/** Sidebar groups and the one-line description shown above each section. */
const GROUPS: { label: string; tabs: { tab: Tab; desc: string }[] }[] = [
  {
    label: "Site",
    tabs: [
      {
        tab: "General",
        desc: "Brand, logos, contact details, SEO and currency.",
      },
      {
        tab: "Maintenance",
        desc: "Pause the public storefront while you work on the site.",
      },
    ],
  },
  {
    label: "Commerce",
    tabs: [
      {
        tab: "Payments",
        desc: "Card processing and manual cryptocurrency wallets.",
      },
      { tab: "Email", desc: "How order and account emails are sent." },
    ],
  },
  {
    label: "Alerts",
    tabs: [
      {
        tab: "Telegram",
        desc: "Order and activity alerts sent to your Telegram chat.",
      },
      {
        tab: "Visitor alerts",
        desc: "Get pinged when a new visitor lands on the store.",
      },
    ],
  },
  {
    label: "Content",
    tabs: [
      {
        tab: "Legal pages",
        desc: "Terms, privacy and other pages shown in the footer.",
      },
    ],
  },
  {
    label: "Account",
    tabs: [
      {
        tab: "Team",
        desc: "Invite staff and manage who can sign in to the dashboard.",
      },
      { tab: "Security", desc: "Change your password." },
      {
        tab: "Backups",
        desc: "Download a full copy of the database and uploaded files.",
      },
    ],
  },
];
const FORM_TABS: Tab[] = [
  "General",
  "Maintenance",
  "Payments",
  "Email",
  "Telegram",
  "Visitor alerts",
];

/** Builds a request body the strict server schema accepts: skips empty numerics, never sends empty required strings. */
function clean(v: any, secrets: Record<string, string | null>) {
  const out: any = {};
  for (const [k, val] of Object.entries(v)) {
    if (["logo_path", "logo_dark_path", "favicon_path"].includes(k)) {
      if (val === null) out[k] = null;
      continue;
    }
    if (val === null || val === undefined) continue;
    if (k === "smtp_port") {
      if (val !== "") out[k] = Number(val);
      continue;
    }
    if (
      ["general_discount_percent", "general_discount_amount"].includes(k) &&
      val === ""
    )
      continue;
    if (k === "general_discount_type" && val === "") continue;
    if (
      ["site_name", "base_currency", "email_provider"].includes(k) &&
      val === ""
    )
      continue;
    out[k] = val;
  }
  for (const [k, val] of Object.entries(secrets)) {
    if (val === null) out[k] = null;
    else if (typeof val === "string" && val.trim()) out[k] = val.trim();
  }
  return out;
}

function LogoPicker({
  label,
  help,
  tone,
  value,
  saved,
  onRemove,
  onFile,
}: {
  label: string;
  help: string;
  tone: "light" | "dark";
  value?: string | null;
  saved?: string | null;
  onRemove: () => void;
  onFile: (f: FileList | null) => void;
}) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold">{label}</p>
      <div
        className={`mb-2 grid h-28 place-items-center rounded-xl border border-line p-3 ${tone === "dark" ? "bg-[#0c1413]" : "bg-white"}`}
      >
        {value ? (
          <img
            src={value}
            alt=""
            className="max-h-16 max-w-full object-contain"
          />
        ) : (
          <span
            className={`text-xs ${tone === "dark" ? "text-white/60" : "text-slate-500"}`}
          >
            {saved
              ? "Removal pending; save settings to apply."
              : "No logo uploaded."}
          </span>
        )}
      </div>
      <p className="mb-2 text-xs text-mute">{help}</p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="text-sm"
          onChange={(e) => onFile(e.target.files)}
        />
        {value && (
          <Button type="button" variant="danger" onClick={onRemove}>
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}

export default function AdminSettings() {
  const toast = useToast();
  const { refresh: refreshPublicSettings } = useSettings();
  const { data, loading, error, reload } = useFetch<any>("/admin/settings");
  const [tab, setTab] = useState<Tab>("General");
  const [v, setV] = useState<any>({});
  const [secrets, setSecrets] = useState<Record<string, string | null>>({});
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmSave, setConfirmSave] = useState(false);
  const [telegramTestBusy, setTelegramTestBusy] = useState(false);
  const [visitorTelegramTestBusy, setVisitorTelegramTestBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [cryptoCurrencies, setCryptoCurrencies] = useState<[string, string][]>(
    [],
  );
  const [cryptoCurrenciesUnavailable, setCryptoCurrenciesUnavailable] =
    useState(false);
  const [cryptoWalletError, setCryptoWalletError] = useState("");
  const [cryptoWalletIconUploading, setCryptoWalletIconUploading] = useState<
    number | null
  >(null);
  useEffect(() => {
    if (data) setV(data.values);
  }, [data]);
  useEffect(() => {
    let active = true;
    fetch(
      "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies.json",
    )
      .then((response) => {
        if (!response.ok) throw new Error("Currency list unavailable");
        return response.json();
      })
      .then((currencyMap: Record<string, string>) => {
        if (active)
          setCryptoCurrencies(
            Object.entries(currencyMap)
              .filter(([code]) => /^[a-z0-9]{2,15}$/i.test(code))
              .sort((a, b) => (a[1] || a[0]).localeCompare(b[1] || b[0])),
          );
      })
      .catch(() => {
        if (active) setCryptoCurrenciesUnavailable(true);
      });
    return () => {
      active = false;
    };
  }, []);
  const set = (k: string, val: any) => setV((x: any) => ({ ...x, [k]: val }));
  function updateCryptoWallet(
    index: number,
    patch: Record<string, string | boolean>,
  ) {
    const wallets = [
      ...(Array.isArray(v.crypto_wallets) ? v.crypto_wallets : []),
    ];
    const updated = { ...wallets[index], ...patch };
    const duplicate = wallets.some(
      (wallet: any, otherIndex: number) =>
        otherIndex !== index &&
        updated.currency &&
        updated.network !== undefined &&
        wallet.currency?.trim().toLowerCase() ===
          updated.currency.trim().toLowerCase() &&
        wallet.network?.trim().toLowerCase() ===
          updated.network.trim().toLowerCase(),
    );
    if (duplicate) {
      setCryptoWalletError(
        "A wallet for this asset and network already exists.",
      );
      return;
    }
    wallets[index] = updated;
    setCryptoWalletError("");
    set("crypto_wallets", wallets);
  }

  async function uploadCryptoWalletIcon(index: number, file?: File) {
    if (!file) return;
    const form = new FormData();
    form.append("images", file);
    setCryptoWalletIconUploading(index);
    try {
      const result = await upload<{ icon: string }>(
        "/admin/settings/crypto-wallet-icon",
        form,
      );
      updateCryptoWallet(index, { icon: result.icon });
      toast("success", "Wallet logo uploaded");
    } catch (error) {
      toast("error", (error as ApiError).message);
    } finally {
      setCryptoWalletIconUploading(null);
    }
  }

  function requestSave(e?: FormEvent) {
    e?.preventDefault();
    setConfirmSave(true);
  }
  async function save() {
    setBusy(true);
    setErr(null);
    try {
      await api("/admin/settings", { method: "PUT", body: clean(v, secrets) });
      setSecrets({});
      await refreshPublicSettings();
      toast("success", "Settings saved");
      reload();
    } catch (x) {
      setErr(x as ApiError);
    } finally {
      setBusy(false);
    }
  }
  async function img(path: string, files: FileList | null) {
    if (!files?.[0]) return;
    const fd = new FormData();
    fd.append("images", files[0]);
    try {
      await upload(path, fd);
      await refreshPublicSettings();
      toast("success", "Image uploaded");
      reload();
    } catch (x) {
      toast("error", (x as ApiError).message);
    }
  }
  async function testTelegram() {
    setTelegramTestBusy(true);
    try {
      await api("/admin/settings/telegram/test", { method: "POST" });
      toast("success", "Test message sent");
    } catch (x) {
      toast("error", (x as ApiError).message);
    } finally {
      setTelegramTestBusy(false);
    }
  }
  async function testVisitorTelegram() {
    setVisitorTelegramTestBusy(true);
    try {
      await api("/admin/settings/visitor-telegram/test", { method: "POST" });
      toast("success", "Visitor bot test message sent");
    } catch (x) {
      toast("error", (x as ApiError).message);
    } finally {
      setVisitorTelegramTestBusy(false);
    }
  }
  async function downloadBackup() {
    setBackupBusy(true);
    try {
      const res = await fetch("/api/admin/settings/backup", {
        credentials: "same-origin",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const error = data?.error ?? {};
        throw new ApiError(
          res.status,
          error.code ?? "ERROR",
          error.message ?? "Backup download failed.",
        );
      }
      const filename =
        res.headers
          .get("Content-Disposition")
          ?.match(/filename="([^"]+)"/)?.[1] ?? "padisite-backup.zip";
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (x) {
      toast("error", (x as Error).message);
    } finally {
      setBackupBusy(false);
    }
  }
  if (loading && !data) return <Skeleton className="h-96" />;
  if (error) return <Alert>{error.message}</Alert>;
  const s = data.secrets;
  const fe = (k: string) => err?.fields?.[k];
  const secretField = (k: string, label: string, paymentCredential = false) => {
    const markedForRemoval = secrets[k] === null;
    return (
      <div>
        <Input
          label={label}
          type="text"
          autoComplete="off"
          value={
            markedForRemoval
              ? ""
              : secrets[k] !== undefined
                ? (secrets[k] ?? "")
                : (data.previews?.[k] ?? "")
          }
          onFocus={() => {
            if (s[k] && secrets[k] === undefined)
              setSecrets((current) => ({ ...current, [k]: "" }));
          }}
          onChange={(e) =>
            setSecrets((current) => ({ ...current, [k]: e.target.value }))
          }
          placeholder={
            markedForRemoval
              ? "Marked for removal"
              : s[k]
                ? "Enter a replacement to change saved credential"
                : "Not set"
          }
          hint={
            markedForRemoval
              ? "This credential will be removed when settings are saved."
              : s[k]
                ? data.previews?.[k]
                  ? "Stored encrypted; the masked preview is shown. Focus the field to replace it."
                  : "Stored encrypted. It can never be viewed again, only replaced."
                : "Stored encrypted. Never shown in the browser."
          }
          error={fe(k)}
        />
        {paymentCredential && s[k] && (
          <button
            type="button"
            className="mt-2 min-h-[36px] text-xs font-semibold text-red-700 hover:underline"
            onClick={() =>
              setSecrets((current) => ({
                ...current,
                [k]: markedForRemoval ? "" : null,
              }))
            }
          >
            {markedForRemoval ? "Undo removal" : "Remove credential"}
          </button>
        )}
      </div>
    );
  };
  const field = (k: string, label: string, extra: any = {}) => (
    <Input
      label={label}
      value={v[k] ?? ""}
      onChange={(e) => set(k, e.target.value)}
      error={fe(k)}
      {...extra}
    />
  );
  const origin = window.location.origin;

  const dirty =
    Object.keys(v).length > 0 &&
    (JSON.stringify(v) !== JSON.stringify(data.values) ||
      Object.keys(secrets).length > 0);
  const showSaveBar = dirty && FORM_TABS.includes(tab);
  const current = GROUPS.flatMap((g) => g.tabs).find((t) => t.tab === tab);
  const selectTab = (t: Tab) => {
    setTab(t);
    setErr(null);
  };

  return (
    <div className="space-y-6">
      <PageTitle
        icon={<I.IconShield size={22} />}
        sub="Brand, payments, email, alerts, legal pages and team."
      >
        Settings
      </PageTitle>

      <div className="grid gap-6 lg:grid-cols-[236px_minmax(0,1fr)] lg:items-start">
        {/* Section navigation: pills on small screens, grouped sidebar on desktop */}
        <nav aria-label="Settings sections" className="lg:sticky lg:top-4">
          <div
            className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 lg:hidden"
            role="tablist"
          >
            {TABS.map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                onClick={() => selectTab(t)}
                className={`min-h-[40px] shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors ${tab === t ? "border-brand bg-brand text-white shadow-brand" : "border-line bg-surface hover:bg-brand-soft"}`}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="hidden space-y-5 rounded-xl border border-line/70 bg-surface p-3 shadow-card lg:block">
            {GROUPS.map((g) => (
              <div key={g.label}>
                <p className="px-3 pb-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-mute">
                  {g.label}
                </p>
                <div className="space-y-0.5">
                  {g.tabs.map(({ tab: t }) => (
                    <button
                      key={t}
                      type="button"
                      aria-current={tab === t ? "page" : undefined}
                      onClick={() => selectTab(t)}
                      className={`flex min-h-[40px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-sm font-semibold transition-colors ${tab === t ? "bg-brand text-white shadow-brand" : "text-ink/80 hover:bg-brand-soft"}`}
                    >
                      <span
                        aria-hidden
                        className={`h-1.5 w-1.5 rounded-full ${tab === t ? "bg-white" : "bg-line"} shrink-0`}
                      />
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </nav>

        <div className="min-w-0 space-y-5 pb-20">
          <header className="border-b border-line pb-4">
            <h2 className="font-display text-2xl font-extrabold leading-tight">
              {tab}
            </h2>
            {current && (
              <p className="mt-1 text-sm text-mute">{current.desc}</p>
            )}
          </header>
          {err && (
            <Alert>
              <p>{err.message}</p>
              {err.fields && Object.keys(err.fields).length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {Object.entries(err.fields).map(([fieldName, message]) => (
                    <li key={fieldName}>
                      <span className="font-semibold">
                        {fieldName
                          .replace(/_/g, " ")
                          .replace(/^\w/, (c) => c.toUpperCase())}
                        :
                      </span>{" "}
                      {message}
                    </li>
                  ))}
                </ul>
              )}
            </Alert>
          )}

          {tab === "Maintenance" && (
            <form onSubmit={requestSave} className="space-y-5" noValidate>
              <Card className="space-y-4">
                <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                  Maintenance mode
                </h3>
                <Check
                  checked={!!v.maintenance_mode}
                  onChange={(enabled) => set("maintenance_mode", enabled)}
                  label="Pause the public storefront"
                  hint="Visitors will see the notice. Admins and staff can still manage the site. Existing account and payment flows remain available."
                />
                <Textarea
                  label="Public maintenance message"
                  rows={4}
                  maxLength={500}
                  value={v.maintenance_message ?? ""}
                  onChange={(e) => set("maintenance_message", e.target.value)}
                  hint="Leave blank to show the default notice."
                  error={fe("maintenance_message")}
                />
              </Card>
              <Button type="submit" loading={busy}>
                Save maintenance settings
              </Button>
            </form>
          )}

          {tab === "General" && (
            <form onSubmit={requestSave} className="space-y-5" noValidate>
              <Card className="space-y-4">
                <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                  Brand
                </h3>
                {field("site_name", "Website name")}
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  <LogoPicker
                    label="Logo for light backgrounds"
                    help="Shown in light mode. Use a dark or coloured logo."
                    tone="light"
                    value={v.logo_path}
                    saved={data.values.logo_path}
                    onRemove={() => set("logo_path", null)}
                    onFile={(f) => img("/admin/settings/logo", f)}
                  />
                  <LogoPicker
                    label="Logo for dark backgrounds"
                    help="Shown in dark mode. Use a white or light logo (PNG or WebP with a transparent background works best). Falls back to the light logo if empty."
                    tone="dark"
                    value={v.logo_dark_path}
                    saved={data.values.logo_dark_path}
                    onRemove={() => set("logo_dark_path", null)}
                    onFile={(f) => img("/admin/settings/logo-dark", f)}
                  />
                  <div>
                    <p className="mb-1.5 text-sm font-medium">Favicon</p>
                    {v.favicon_path && (
                      <div className="mb-2 flex items-center gap-3">
                        <img src={v.favicon_path} alt="" className="h-8" />
                        <Button
                          type="button"
                          variant="danger"
                          onClick={() => set("favicon_path", null)}
                        >
                          Remove favicon
                        </Button>
                      </div>
                    )}
                    {!v.favicon_path && (
                      <p className="mb-2 text-sm text-mute">
                        {data.values.favicon_path
                          ? "Removal pending; save settings to apply."
                          : "No favicon uploaded."}
                      </p>
                    )}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="text-sm"
                      onChange={(e) =>
                        img("/admin/settings/favicon", e.target.files)
                      }
                    />
                  </div>
                </div>
              </Card>
              <Card className="space-y-4">
                <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                  Contact and support
                </h3>
                {field("contact_email", "Contact email", { type: "email" })}
                {field("backup_email", "Daily database backup email", {
                  type: "email",
                  hint: "Leave blank to send backups to the active admin email.",
                })}
                <Textarea
                  label="Support information"
                  rows={3}
                  value={v.support_info ?? ""}
                  onChange={(e) => set("support_info", e.target.value)}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  {field("tawk_property_id", "Tawk.to property ID", {
                    hint: "Live chat appears on every page once both IDs are set.",
                  })}
                  {field("tawk_widget_id", "Tawk.to widget ID")}
                  {field("whatsapp_number", "WhatsApp number", {
                    placeholder: "+2348012345678",
                    hint: "International number with country code. The floating button is hidden when empty.",
                  })}
                </div>
              </Card>
              <Card className="space-y-4">
                <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                  Social links
                </h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  {[
                    "facebook",
                    "twitter",
                    "instagram",
                    "linkedin",
                    "youtube",
                  ].map((n) => (
                    <div key={n}>
                      {field(
                        `social_${n}`,
                        n.replace(/^\w/, (c) => c.toUpperCase()),
                        { placeholder: "https://" },
                      )}
                    </div>
                  ))}
                </div>
              </Card>
              <Card className="space-y-4">
                <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                  Website styles
                </h3>
                {field("template_store_url", "Template site URL", {
                  type: "url",
                  placeholder: "https://styles.example.com",
                  hint: "Link to your template site, shown in the footer as Our template site. Leave blank to hide it.",
                })}
              </Card>
              <Card className="space-y-4">
                <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                  SEO
                </h3>
                {field("seo_title", "Default title", { maxLength: 70 })}
                {field("seo_description", "Default description", {
                  maxLength: 200,
                })}
              </Card>
              <Card className="space-y-3">
                <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                  Currency
                </h3>
                <div className="max-w-xs">
                  {field("base_currency", "Base currency", {
                    hint: "Prices are stored in this currency.",
                    maxLength: 3,
                  })}
                </div>
                <div className="max-w-xs">
                  {field("fx_markup_percent", "FX rate increase (%)", {
                    type: "number",
                    min: 0,
                    max: 100,
                    step: 0.01,
                    hint: "Added to the live rate for supported local card payments. Set to 0 to use the rate as provided.",
                  })}
                </div>
                <Alert kind="info">
                  Changing the base currency does not convert existing prices.
                  Update website development, service and hosting prices after
                  changing it. Past orders keep their original currency.
                </Alert>
              </Card>
              <Button type="submit" loading={busy}>
                Save settings
              </Button>
            </form>
          )}

          {tab === "Payments" && (
            <form onSubmit={requestSave} className="space-y-5" noValidate>
              <Card className="space-y-4">
                <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                  Website development deposits
                </h3>
                <div className="max-w-xs">
                  {field("deposit_percent", "Initial payment (%)", {
                    type: "number",
                    min: 0,
                    max: 100,
                    step: 1,
                    hint: "Customers can pay this percentage now or pay the full amount. Set to 0 to turn off deposits.",
                  })}
                </div>
              </Card>
              <Card className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                    Flutterwave (cards and bank)
                  </h3>
                  <Badge
                    tone={
                      v.flutterwave_enabled
                        ? v.flutterwave_sandbox
                          ? "amber"
                          : "green"
                        : "gray"
                    }
                  >
                    {!v.flutterwave_enabled
                      ? "Disabled"
                      : v.flutterwave_sandbox
                        ? "Sandbox"
                        : "Live"}
                  </Badge>
                </div>
                <Check
                  checked={!!v.flutterwave_enabled}
                  onChange={(c) => set("flutterwave_enabled", c)}
                  label="Offer Flutterwave at checkout"
                />
                <Check
                  checked={!!v.flutterwave_sandbox}
                  onChange={(c) => set("flutterwave_sandbox", c)}
                  label="Sandbox mode (testing only)"
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-3 rounded-lg border border-line p-4">
                    <h3 className="font-semibold">Sandbox credentials</h3>
                    {secretField(
                      "flutterwave_sandbox_secret_key",
                      "Test secret key",
                      true,
                    )}
                    {secretField(
                      "flutterwave_sandbox_webhook_hash",
                      "Test webhook hash",
                      true,
                    )}
                  </div>
                  <div className="space-y-3 rounded-lg border border-line p-4">
                    <h3 className="font-semibold">Live credentials</h3>
                    {secretField(
                      "flutterwave_live_secret_key",
                      "Live secret key",
                      true,
                    )}
                    {secretField(
                      "flutterwave_live_webhook_hash",
                      "Live webhook hash",
                      true,
                    )}
                  </div>
                </div>
                <Alert kind="info">
                  In the Flutterwave dashboard set the webhook URL to{" "}
                  <b className="break-all">{origin}/api/webhooks/flutterwave</b>{" "}
                  and use the same secret hash as above.
                </Alert>
              </Card>
              <Card className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                    Manual cryptocurrency
                  </h3>
                  <Badge tone={v.crypto_enabled ? "green" : "gray"}>
                    {v.crypto_enabled ? "Enabled" : "Disabled"}
                  </Badge>
                </div>
                <Check
                  checked={!!v.crypto_enabled}
                  onChange={(enabled) => set("crypto_enabled", enabled)}
                  label="Offer manual crypto payments at checkout"
                />
                <p className="text-sm text-mute">
                  Live rates use the free currency feed. Enter the asset ticker
                  used by the feed, such as BTC, ETH, or USDT. Orders stay
                  pending until you verify and approve them.
                </p>
                {cryptoCurrenciesUnavailable && (
                  <Alert>
                    The currency list could not be loaded. Refresh this page to
                    try again.
                  </Alert>
                )}
                {cryptoWalletError && <Alert>{cryptoWalletError}</Alert>}
                {(Array.isArray(v.crypto_wallets) ? v.crypto_wallets : []).map(
                  (wallet: any, index: number) => (
                    <div
                      key={index}
                      className="grid gap-3 rounded-lg border border-line p-4 sm:grid-cols-2"
                    >
                      <Select
                        label="Asset"
                        value={wallet.currency}
                        onChange={(event) => {
                          updateCryptoWallet(index, {
                            currency: event.target.value.toUpperCase(),
                          });
                        }}
                      >
                        <option value="">Choose an asset</option>
                        {!cryptoCurrencies.some(
                          ([code]) => code.toUpperCase() === wallet.currency,
                        ) &&
                          wallet.currency && (
                            <option value={wallet.currency}>
                              {wallet.currency} (not listed)
                            </option>
                          )}
                        {cryptoCurrencies.map(([code, name]) => (
                          <option
                            key={code}
                            value={code.toUpperCase()}
                            disabled={(Array.isArray(v.crypto_wallets)
                              ? v.crypto_wallets
                              : []
                            ).some(
                              (other: any, otherIndex: number) =>
                                otherIndex !== index &&
                                other.currency?.toLowerCase() === code &&
                                other.network?.trim().toLowerCase() ===
                                  wallet.network?.trim().toLowerCase(),
                            )}
                          >
                            {name || code.toUpperCase()} ({code.toUpperCase()})
                          </option>
                        ))}
                      </Select>
                      <Select
                        label="Network"
                        value={wallet.network}
                        onChange={(event) => {
                          updateCryptoWallet(index, {
                            network: event.target.value,
                          });
                        }}
                      >
                        <option value="">No network</option>
                        {[
                          ...new Set([
                            ...(NETWORKS_BY_ASSET[wallet.currency] ??
                              COMMON_TOKEN_NETWORKS),
                            ...(wallet.network ? [wallet.network] : []),
                          ]),
                        ].map((network) => (
                          <option key={network} value={network}>
                            {network}
                          </option>
                        ))}
                      </Select>
                      <Input
                        label="Wallet address"
                        value={wallet.address}
                        onChange={(event) => {
                          updateCryptoWallet(index, {
                            address: event.target.value,
                          });
                        }}
                        className="sm:col-span-2"
                      />
                      <div className="flex items-center gap-3 sm:col-span-2">
                        {wallet.icon ? (
                          <img
                            src={wallet.icon}
                            alt={`${wallet.currency || "Crypto"} wallet logo`}
                            className="h-10 w-10 rounded-lg border border-line bg-white object-contain p-1"
                          />
                        ) : (
                          <span className="grid h-10 w-10 place-items-center rounded-lg border border-dashed border-line text-xs text-mute">
                            Logo
                          </span>
                        )}
                        <label
                          className={`inline-flex min-h-10 cursor-pointer items-center rounded-full border border-line bg-surface px-4 text-sm font-semibold text-ink hover:border-brand/40 hover:bg-brand-soft/50 ${cryptoWalletIconUploading === index ? "pointer-events-none opacity-60" : ""}`}
                        >
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="sr-only"
                            disabled={cryptoWalletIconUploading === index}
                            onChange={(event) => {
                              void uploadCryptoWalletIcon(
                                index,
                                event.currentTarget.files?.[0],
                              );
                              event.currentTarget.value = "";
                            }}
                          />
                          {cryptoWalletIconUploading === index
                            ? "Uploading…"
                            : wallet.icon
                              ? "Change logo"
                              : "Upload logo"}
                        </label>
                      </div>
                      <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
                        <input
                          type="radio"
                          name="default-crypto-wallet"
                          checked={wallet.isDefault === true}
                          onChange={() =>
                            set(
                              "crypto_wallets",
                              v.crypto_wallets.map((item: any, i: number) => ({
                                ...item,
                                isDefault: i === index,
                              })),
                            )
                          }
                          className="h-4 w-4 accent-brand"
                        />
                        Default wallet
                      </label>
                      <div className="flex items-end sm:justify-end">
                        <Button
                          type="button"
                          variant="danger"
                          onClick={() => {
                            const remaining = v.crypto_wallets.filter(
                              (_: any, i: number) => i !== index,
                            );
                            if (wallet.isDefault && remaining.length)
                              remaining[0] = {
                                ...remaining[0],
                                isDefault: true,
                              };
                            set("crypto_wallets", remaining);
                          }}
                        >
                          Remove wallet
                        </Button>
                      </div>
                    </div>
                  ),
                )}
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    set("crypto_wallets", [
                      ...(Array.isArray(v.crypto_wallets)
                        ? v.crypto_wallets
                        : []),
                      {
                        currency: "",
                        network: "",
                        address: "",
                        isDefault: !v.crypto_wallets?.some(
                          (wallet: any) => wallet.isDefault,
                        ),
                      },
                    ])
                  }
                >
                  Add wallet
                </Button>
              </Card>
              <Button type="submit" loading={busy}>
                Save payment settings
              </Button>
            </form>
          )}

          {tab === "Email" && (
            <form onSubmit={requestSave} className="space-y-5" noValidate>
              <Card className="space-y-4">
                <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                  Transactional email
                </h3>
                <Select
                  label="Provider"
                  value={v.email_provider || "console"}
                  onChange={(e) => set("email_provider", e.target.value)}
                >
                  <option value="console">
                    Console (testing, prints to the server log)
                  </option>
                  <option value="smtp">SMTP</option>
                </Select>
                {v.email_provider === "console" && (
                  <Alert>
                    Emails are NOT being delivered. Configure SMTP before going
                    live, or customers won't receive their order updates.
                  </Alert>
                )}
                {field("email_from", "From address", {
                  placeholder: "Padisite <no-reply@yourdomain.com>",
                })}
                {v.email_provider === "smtp" && (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {field("smtp_host", "SMTP host")}
                      {field("smtp_port", "Port", { inputMode: "numeric" })}
                      {field("smtp_user", "Username")}
                      {secretField("smtp_pass", "Password")}
                    </div>
                  </>
                )}
              </Card>
              <Button type="submit" loading={busy}>
                Save email settings
              </Button>
            </form>
          )}

          {tab === "Telegram" && (
            <form onSubmit={requestSave} className="space-y-5" noValidate>
              <Card className="space-y-4">
                <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                  Telegram alerts
                </h3>
                <p className="text-sm text-mute">
                  Choose which store events should send a message to your
                  Telegram chat.
                </p>
                <Check
                  checked={!!v.telegram_alert_new_user}
                  onChange={(c) => set("telegram_alert_new_user", c)}
                  label="New user registration"
                />
                <Check
                  checked={!!v.telegram_alert_new_order}
                  onChange={(c) => set("telegram_alert_new_order", c)}
                  label="New order"
                />
                <Check
                  checked={!!v.telegram_alert_order_paid}
                  onChange={(c) => set("telegram_alert_order_paid", c)}
                  label="Order paid"
                />
                <Check
                  checked={!!v.telegram_alert_crypto_submitted}
                  onChange={(c) => set("telegram_alert_crypto_submitted", c)}
                  label="Manual crypto payment submitted for review"
                />
                <Check
                  checked={!!v.telegram_alert_order_failed}
                  onChange={(c) => set("telegram_alert_order_failed", c)}
                  label="Payment failed or expired"
                />
                <Check
                  checked={!!v.telegram_alert_email_failed}
                  onChange={(c) => set("telegram_alert_email_failed", c)}
                  label="Email delivery failed"
                />
              </Card>
              <Card className="space-y-4">
                <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                  Bot connection
                </h3>
                <p className="text-sm text-mute">
                  Create a bot with @BotFather, then add its token and the chat
                  ID where alerts should be delivered. The token is encrypted
                  and never displayed after saving.
                </p>
                {secretField("telegram_bot_token", "Telegram bot token", true)}
                {field("telegram_chat_id", "Telegram chat ID", {
                  hint: "For a group, add the bot to the group and use the group's chat ID.",
                })}
                <Button
                  type="button"
                  variant="secondary"
                  loading={telegramTestBusy}
                  disabled={!s.telegram_bot_token || !v.telegram_chat_id}
                  onClick={testTelegram}
                >
                  Send test message
                </Button>
                <p className="text-xs text-mute">
                  Save settings before testing the bot connection.
                </p>
              </Card>
              <Button type="submit" loading={busy}>
                Save Telegram settings
              </Button>
            </form>
          )}

          {tab === "Visitor alerts" && (
            <form onSubmit={requestSave} className="space-y-5" noValidate>
              <Card className="space-y-4">
                <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                  First-time visitor alerts
                </h3>
                <Check
                  checked={!!v.visitor_alerts_enabled}
                  onChange={(c) => set("visitor_alerts_enabled", c)}
                  label="Send one Telegram alert for each first-seen browser"
                />
                <Alert kind="info">
                  Alerts include the unique browser count from the last 24
                  hours, IP address, country resolved from the IP when
                  available, first page, and a best-effort bot classification.
                  Name and email are included only for signed-in customers.
                  Clearing the visitor cookie or using another browser is
                  treated as a new visitor. Opaque browser IDs and detected-bot
                  IP hashes are retained for up to 24 hours.
                </Alert>
              </Card>
              <Card className="space-y-4">
                <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                  Separate visitor bot
                </h3>
                <p className="text-sm text-mute">
                  These credentials are separate from order notifications.
                </p>
                {secretField(
                  "visitor_telegram_bot_token",
                  "Visitor bot token",
                  true,
                )}
                {field("visitor_telegram_chat_id", "Visitor alert chat ID")}
                <Button
                  type="button"
                  variant="secondary"
                  loading={visitorTelegramTestBusy}
                  disabled={
                    !s.visitor_telegram_bot_token || !v.visitor_telegram_chat_id
                  }
                  onClick={testVisitorTelegram}
                >
                  Test visitor bot
                </Button>
                <p className="text-xs text-mute">
                  Save credentials before testing the bot connection.
                </p>
              </Card>
              <Button type="submit" loading={busy}>
                Save visitor alert settings
              </Button>
            </form>
          )}

          {tab === "Legal pages" && <LegalPages />}
          {tab === "Team" && <Team />}
          {tab === "Security" && <ChangePassword />}
          {tab === "Backups" && (
            <Card className="space-y-4">
              <div>
                <h3 className="border-b border-line pb-3 font-display text-base font-extrabold">
                  Site backup
                </h3>
                <p className="mt-1 text-sm text-mute">
                  Download a ZIP containing a consistent database snapshot and
                  all files in site storage.
                </p>
              </div>
              <Button
                type="button"
                loading={backupBusy}
                onClick={downloadBackup}
              >
                Download backup ZIP
              </Button>
            </Card>
          )}
        </div>
      </div>

      {showSaveBar && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-4 py-3 shadow-lg backdrop-blur print:hidden">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <span
                aria-hidden
                className="h-2 w-2 rounded-full bg-signal shrink-0"
              />
              You have unsaved changes
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setV(data.values);
                  setSecrets({});
                  setErr(null);
                }}
              >
                Discard
              </Button>
              <Button
                type="button"
                loading={busy}
                onClick={() => requestSave()}
              >
                Save changes
              </Button>
            </div>
          </div>
        </div>
      )}
      <ConfirmModal
        open={confirmSave}
        title="Save settings?"
        message={`Apply the changes in the ${tab.toLowerCase()} section? These settings may affect the live site.`}
        confirmLabel="Save settings"
        loading={busy}
        onCancel={() => setConfirmSave(false)}
        onConfirm={async () => {
          await save();
          setConfirmSave(false);
        }}
      />
    </div>
  );
}

function ChangePassword() {
  const toast = useToast();
  const [passwords, setPasswords] = useState({
    currentPassword: "",
    newPassword: "",
  });
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api("/account/change-password", {
        method: "POST",
        body: passwords,
      });
      setPasswords({ currentPassword: "", newPassword: "" });
      toast("success", "Password changed");
    } catch (x) {
      setErr(x as ApiError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h3 className="mb-1 font-display text-base font-extrabold">
        Change password
      </h3>
      <p className="mb-4 text-sm text-mute">
        Enter your current password and choose a new one.
      </p>
      <form
        onSubmit={changePassword}
        className="grid gap-4 sm:max-w-xl"
        noValidate
      >
        {err && !err.fields && <Alert>{err.message}</Alert>}
        <Input
          label="Current password"
          type="password"
          autoComplete="current-password"
          value={passwords.currentPassword}
          onChange={(e) =>
            setPasswords({ ...passwords, currentPassword: e.target.value })
          }
          error={err?.fields?.currentPassword}
        />
        <Input
          label="New password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          hint="At least 8 characters."
          value={passwords.newPassword}
          onChange={(e) =>
            setPasswords({ ...passwords, newPassword: e.target.value })
          }
          error={err?.fields?.newPassword}
        />
        <div>
          <Button type="submit" loading={busy}>
            Change password
          </Button>
        </div>
      </form>
    </Card>
  );
}

function LegalPages() {
  const toast = useToast();
  const { data, loading, reload } = useFetch<{ pages: any[] }>("/admin/pages");
  const [slug, setSlug] = useState("terms");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const known = [
    ["terms", "Terms and Conditions"],
    ["privacy", "Privacy Policy"],
    ["refund-policy", "Refund Policy"],
  ];
  useEffect(() => {
    const p = data?.pages.find((x) => x.slug === slug);
    setTitle(p?.title ?? known.find((k) => k[0] === slug)?.[1] ?? "");
    setBody(p?.body ?? "");
  }, [slug, data]); // eslint-disable-line react-hooks/exhaustive-deps
  async function save() {
    setBusy(true);
    try {
      await api(`/admin/pages/${slug}`, {
        method: "PUT",
        body: { title, body },
      });
      toast("success", "Page saved");
      reload();
    } catch (e) {
      toast("error", (e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }
  if (loading && !data) return <Skeleton className="h-64" />;
  return (
    <Card className="space-y-4">
      <Select
        label="Page"
        value={slug}
        onChange={(e) => setSlug(e.target.value)}
      >
        {known.map(([s, t]) => (
          <option key={s} value={s}>
            {t}
          </option>
        ))}
      </Select>
      <Input
        label="Title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <Textarea
        label="Content"
        rows={14}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        hint={`Plain text. Shown at /${slug}. Linked from checkout and the footer.`}
      />
      <Button onClick={save} loading={busy}>
        Save page
      </Button>
    </Card>
  );
}

type TeamMember = {
  id: number;
  name: string | null;
  email: string;
  role: "admin" | "staff";
  status: "active" | "suspended";
  isMain?: boolean;
};

function Team() {
  const toast = useToast();
  const { user } = useAuth();
  const { data, reload } = useFetch<{
    staff: TeamMember[];
    mainAdminId: number | null;
  }>("/admin/staff");
  const iAmMain = !!user && data?.mainAdminId === user.id;
  const [roleChange, setRoleChange] = useState<{
    member: TeamMember;
    role: "admin" | "staff";
  } | null>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<"admin" | "staff">("admin");
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<{
    member: TeamMember;
    type: "status" | "delete";
  } | null>(null);
  const [actionError, setActionError] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  async function invite(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ promoted?: boolean }>("/admin/staff", {
        method: "POST",
        body: { email, name, role },
      });
      toast(
        "success",
        r?.promoted
          ? `Existing account upgraded to ${role}`
          : "Invitation sent",
      );
      setEmail("");
      setName("");
      reload();
    } catch (x) {
      setErr(x as ApiError);
    } finally {
      setBusy(false);
    }
  }

  async function confirmRoleChange() {
    if (!roleChange) return;
    setActionBusy(true);
    setActionError("");
    try {
      await api(`/admin/staff/${roleChange.member.id}/role`, {
        method: "PATCH",
        body: { role: roleChange.role },
      });
      toast("success", `Role changed to ${roleChange.role}`);
      setRoleChange(null);
      reload();
    } catch (x) {
      setActionError((x as ApiError).message);
    } finally {
      setActionBusy(false);
    }
  }

  async function confirmAction() {
    if (!action) return;
    setActionBusy(true);
    setActionError("");
    const { member, type } = action;
    const suspended = member.status === "active";
    try {
      if (type === "delete") {
        const r = await api<{ demoted?: boolean }>(
          `/admin/staff/${member.id}`,
          {
            method: "DELETE",
          },
        );
        toast(
          "success",
          r?.demoted
            ? "Removed from the team. They keep their customer account."
            : "Team member account deleted",
        );
      } else {
        await api(`/admin/users/${member.id}/status`, {
          method: "PATCH",
          body: { status: suspended ? "suspended" : "active" },
        });
        toast(
          "success",
          suspended ? "Team member suspended" : "Team member reinstated",
        );
      }
      setAction(null);
      reload();
    } catch (x) {
      setActionError((x as ApiError).message);
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <h3 className="mb-3 font-display text-base font-extrabold">Team</h3>
        {data?.staff.map((s) => (
          <div
            key={s.id}
            className="flex items-center justify-between gap-2 border-b border-line/60 py-2 text-sm last:border-0"
          >
            <span>
              {s.name || s.email}
              <span className="block text-xs text-mute">{s.email}</span>
            </span>
            <span className="flex flex-wrap items-center justify-end gap-1">
              <Badge tone={s.role === "admin" ? "brand" : "gray"}>
                {s.role}
              </Badge>
              {s.status === "suspended" && <Badge tone="red">suspended</Badge>}
              {s.isMain && <Badge tone="gray">main admin</Badge>}
              {s.id !== user?.id &&
                !s.isMain &&
                (s.role === "staff" || iAmMain) && (
                  <>
                    <Button
                      variant="secondary"
                      className="min-h-9 px-3 text-xs"
                      onClick={() => {
                        setActionError("");
                        setRoleChange({
                          member: s,
                          role: s.role === "admin" ? "staff" : "admin",
                        });
                      }}
                    >
                      {s.role === "admin" ? "Make staff" : "Make admin"}
                    </Button>
                    {s.role === "staff" && (
                      <Button
                        variant={
                          s.status === "suspended" ? "secondary" : "danger"
                        }
                        className="min-h-9 px-3 text-xs"
                        onClick={() => {
                          setActionError("");
                          setAction({ member: s, type: "status" });
                        }}
                      >
                        {s.status === "suspended" ? "Reinstate" : "Suspend"}
                      </Button>
                    )}
                    <Button
                      variant="dangerSoft"
                      className="!min-h-9 px-3 text-xs"
                      onClick={() => {
                        setActionError("");
                        setAction({ member: s, type: "delete" });
                      }}
                    >
                      <IconTrash size={15} /> Remove
                    </Button>
                  </>
                )}
            </span>
          </div>
        ))}
      </Card>
      {roleChange && (
        <Modal
          title="Change role?"
          onClose={() => {
            if (!actionBusy) setRoleChange(null);
          }}
        >
          <div className="space-y-4">
            <p className="text-sm text-mute">
              Change{" "}
              <strong className="text-ink">
                {roleChange.member.name || roleChange.member.email}
              </strong>{" "}
              from {roleChange.member.role} to{" "}
              <strong className="text-ink">{roleChange.role}</strong>.{" "}
              {roleChange.role === "staff"
                ? "They will lose access to settings and payments, and will be signed out."
                : "They will get full access, including settings and payments."}
            </p>
            {actionError && <Alert>{actionError}</Alert>}
            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                disabled={actionBusy}
                onClick={() => setRoleChange(null)}
              >
                Cancel
              </Button>
              <Button loading={actionBusy} onClick={confirmRoleChange}>
                Change role
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {action && (
        <Modal
          title={
            action.type === "delete"
              ? "Remove team member?"
              : action.member.status === "suspended"
                ? "Reinstate team member?"
                : "Suspend team member?"
          }
          onClose={() => {
            if (!actionBusy) setAction(null);
          }}
        >
          <div className="space-y-4">
            {action.type === "delete" ? (
              <p className="text-sm text-mute">
                This removes team access for{" "}
                <strong className="text-ink">
                  {action.member.name || action.member.email}
                </strong>
                . If they were a customer first or have their own orders, they
                stay a customer with their account and history intact. Otherwise
                the account is deleted.
                {action.member.role === "admin"
                  ? " Only the main admin can remove other admins."
                  : ""}
              </p>
            ) : (
              <p className="text-sm text-mute">
                {action.member.status === "suspended"
                  ? "This team member will be able to sign in and access the admin workspace again."
                  : "This team member will be signed out and will not be able to sign in until reinstated."}
              </p>
            )}
            {actionError && <Alert>{actionError}</Alert>}
            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                disabled={actionBusy}
                onClick={() => setAction(null)}
              >
                Cancel
              </Button>
              <Button
                variant={
                  action.type === "delete" || action.member.status === "active"
                    ? "danger"
                    : "primary"
                }
                loading={actionBusy}
                onClick={confirmAction}
              >
                {action.type === "delete"
                  ? "Remove from team"
                  : action.member.status === "suspended"
                    ? "Reinstate"
                    : "Suspend account"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      <Card>
        <h3 className="mb-1 font-display text-base font-extrabold">
          Add a team member
        </h3>
        <p className="mb-3 text-sm text-mute">
          Admins can do everything, including settings and payments. Staff can
          manage websites, orders, development requests and hosting, but cannot
          change settings, mark payments as paid or suspend accounts. If the
          email already has an account, it is upgraded to the chosen role.
        </p>
        <form
          onSubmit={invite}
          className="grid gap-3 sm:grid-cols-[1fr_1fr_150px_auto] sm:items-end"
          noValidate
        >
          {err && !err.fields && (
            <div className="sm:col-span-4">
              <Alert>{err.message}</Alert>
            </div>
          )}
          <Input
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={err?.fields?.name}
          />
          <Input
            label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={err?.fields?.email}
          />
          <Select
            label="Role"
            value={role}
            onChange={(e) => setRole(e.target.value as "admin" | "staff")}
          >
            <option value="admin">Admin</option>
            <option value="staff">Staff</option>
          </Select>
          <Button type="submit" loading={busy}>
            Add member
          </Button>
        </form>
      </Card>
    </div>
  );
}
