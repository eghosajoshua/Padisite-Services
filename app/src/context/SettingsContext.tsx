/**
 * Public site settings (name, logo, contact, maintenance) and document title/SEO management.
 */
import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useState,
  ReactNode,
} from "react";
import { useLocation } from "react-router-dom";
import { api } from "../api/client";

declare global {
  interface Window {
    Tawk_API?: {
      onLoad?: () => void;
      onChatMinimized?: () => void;
      hideWidget?: () => void;
      showWidget?: () => void;
      maximize?: () => void;
    };
  }
}

export interface PublicSettings {
  site_name: string | null;
  logo_path: string | null;
  logo_dark_path?: string | null;
  favicon_path: string | null;
  contact_email: string | null;
  support_info: string | null;
  template_store_url: string | null;
  base_currency: string | null;
  tawk_property_id: string | null;
  tawk_widget_id: string | null;
  whatsapp_number: string | null;
  social_facebook: string | null;
  social_twitter: string | null;
  social_instagram: string | null;
  social_linkedin: string | null;
  social_youtube: string | null;
  seo_title?: string | null;
  seo_description?: string | null;
  visitor_alerts_enabled: boolean;
  maintenance_mode: boolean;
  maintenance_message: string | null;
  deposit_percent: number;
}
const empty: PublicSettings = {
  site_name: "Padisite",
  logo_path: null,
  logo_dark_path: null,
  favicon_path: null,
  contact_email: null,
  support_info: null,
  template_store_url: null,
  base_currency: "USD",
  tawk_property_id: null,
  tawk_widget_id: null,
  whatsapp_number: null,
  social_facebook: null,
  social_twitter: null,
  social_instagram: null,
  social_linkedin: null,
  social_youtube: null,
  visitor_alerts_enabled: false,
  maintenance_mode: false,
  maintenance_message: null,
  deposit_percent: 0,
};
const Ctx = createContext<
  PublicSettings & { refresh: () => Promise<void>; loaded: boolean }
>({
  ...empty,
  refresh: async () => {},
  loaded: false,
});

export function SettingsProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [s, setS] = useState<PublicSettings>(empty);
  const [loaded, setLoaded] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const r = await api<PublicSettings>("/settings/public");
      setS({ ...empty, ...r, site_name: r.site_name ?? "Padisite" });
    } catch {
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const siteName = s.site_name || "Padisite";
    const onAdminRoute =
      location.pathname === "/admin" || location.pathname.startsWith("/admin/");
    document.title = onAdminRoute
      ? `Admin - ${siteName}`
      : s.seo_title || siteName;
  }, [location.pathname, s.site_name, s.seo_title]);
  useEffect(() => {
    if (s.seo_description) {
      let m = document.querySelector(
        'meta[name="description"]',
      ) as HTMLMetaElement | null;
      if (!m) {
        m = document.createElement("meta");
        m.name = "description";
        document.head.appendChild(m);
      }
      m.content = s.seo_description;
    }
    let l = document.querySelector(
      'link[rel="icon"]',
    ) as HTMLLinkElement | null;
    if (!s.favicon_path) {
      l?.remove();
      return;
    }
    if (!l) {
      l = document.createElement("link");
      l.rel = "icon";
      document.head.appendChild(l);
    }
    l.href = s.favicon_path;
  }, [s.seo_description, s.favicon_path]);

  // Tawk.to live chat, configured from the admin dashboard (no code changes needed).
  useEffect(() => {
    if (
      !s.tawk_property_id ||
      !s.tawk_widget_id ||
      document.getElementById("tawk-script")
    )
      return;
    window.Tawk_API = window.Tawk_API || {};
    window.Tawk_API.onLoad = () => window.Tawk_API?.hideWidget?.();
    window.Tawk_API.onChatMinimized = () => window.Tawk_API?.hideWidget?.();
    const el = document.createElement("script");
    el.id = "tawk-script";
    el.async = true;
    el.src = `https://embed.tawk.to/${encodeURIComponent(s.tawk_property_id)}/${encodeURIComponent(s.tawk_widget_id)}`;
    el.charset = "UTF-8";
    el.setAttribute("crossorigin", "*");
    document.body.appendChild(el);
  }, [s.tawk_property_id, s.tawk_widget_id]);

  const whatsappDigits = s.whatsapp_number?.replace(/[^0-9]/g, "") ?? "";
  const liveChatAvailable = Boolean(s.tawk_property_id && s.tawk_widget_id);
  const [contactOpen, setContactOpen] = useState(false);

  const openLiveChat = () => {
    window.Tawk_API?.showWidget?.();
    window.Tawk_API?.maximize?.();
    setContactOpen(false);
  };

  return (
    <Ctx.Provider value={{ ...s, refresh, loaded }}>
      {children}
      {(whatsappDigits || liveChatAvailable) && (
        <div className="fixed bottom-[100px] right-5 z-50 flex flex-col items-end gap-3 sm:right-6">
          {contactOpen && (
            <div className="flex min-w-48 flex-col gap-2 rounded-lg border border-line bg-surface p-2 shadow-xl">
              {liveChatAvailable && (
                <button
                  type="button"
                  onClick={openLiveChat}
                  className="flex min-h-11 items-center gap-3 rounded-md px-3 text-left text-sm font-semibold text-ink hover:bg-paper"
                >
                  <span
                    className="grid h-8 w-8 place-items-center rounded-full bg-brand text-white shrink-0"
                    aria-hidden="true"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                      <path
                        d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5 8 8 0 0 1-3.6-.9L4 19l.9-4.2A7.5 7.5 0 1 1 20 11.5Z"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                  Live chat
                </button>
              )}
              {whatsappDigits && (
                <a
                  href={`https://wa.me/${whatsappDigits}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setContactOpen(false)}
                  className="flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-semibold text-ink hover:bg-paper"
                >
                  <span
                    className="grid h-8 w-8 place-items-center rounded-full bg-[#25D366] text-white shrink-0"
                    aria-hidden="true"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                      <path
                        d="M20.5 11.6a8.5 8.5 0 0 1-12.6 7.5L3 20.5l1.4-4.7a8.5 8.5 0 1 1 16.1-4.2Z"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M9 8.1c.2-.5.4-.5.7-.5h.4c.2 0 .4 0 .6.4l.8 1.9c.1.3.1.5-.1.7l-.5.6c-.2.2-.1.5.1.8.5.7 1.2 1.3 2 1.7.4.2.6.2.8-.1l.7-.9c.2-.2.4-.3.7-.1l1.7.8c.3.1.5.3.5.5 0 .7-.3 1.3-.8 1.6-.6.4-1.4.5-2.2.3a8 8 0 0 1-3.5-1.7c-1-.9-1.7-2-2-2.8-.4-1-.3-2 .1-3.2Z"
                        fill="currentColor"
                      />
                    </svg>
                  </span>
                  WhatsApp
                </a>
              )}
            </div>
          )}
          <button
            type="button"
            aria-label={
              contactOpen ? "Close contact options" : "Open contact options"
            }
            aria-expanded={contactOpen}
            onClick={() => setContactOpen((open) => !open)}
            className="grid h-14 w-14 place-items-center rounded-full bg-signal text-[#12201F] shadow-[0_8px_24px_-6px_rgba(0,0,0,0.3)] transition-all duration-200 hover:-translate-y-1 hover:bg-yellow-300 hover:shadow-[0_12px_30px_-6px_rgba(0,0,0,0.4)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal shrink-0"
          >
            <svg
              width="25"
              height="25"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              {contactOpen ? (
                <path
                  d="m6 6 12 12M18 6 6 18"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              ) : (
                <path
                  d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5 8 8 0 0 1-3.6-.9L4 19l.9-4.2A7.5 7.5 0 1 1 20 11.5Z"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </svg>
          </button>
        </div>
      )}
    </Ctx.Provider>
  );
}
export const useSettings = () => useContext(Ctx);
