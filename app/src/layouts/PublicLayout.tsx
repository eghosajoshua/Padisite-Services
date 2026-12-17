/**
 * Public site header, navigation, footer and support widgets.
 */
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { Logo } from "../components/Logo";
import { ThemeToggle } from "../components/ThemeToggle";
import {
  IconArrowLeft,
  IconLogin,
  IconLogout,
  IconShield,
  IconUser,
  IconUserPlus,
} from "../components/icons";
import { Button, ConfirmModal } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { useSettings } from "../context/SettingsContext";
import { useCart } from "../context/CartContext";
import { api } from "../api/client";

/** Pages with a fixed, predictable parent. Everything else goes back in history. */
const FIXED_BACK: Record<string, { to: string; label: string }> = {
  "/cart": { to: "/", label: "Home" },
  "/checkout": { to: "/cart", label: "Back to cart" },
  "/domains": { to: "/", label: "Home" },
  "/hosting": { to: "/", label: "Home" },
};
const NO_BACK = new Set(["/", "/checkout/return", "/checkout/crypto"]);

function BackBar() {
  const { pathname, key } = useLocation();
  const nav = useNavigate();
  if (NO_BACK.has(pathname)) return null;
  const fixed = FIXED_BACK[pathname];
  const cls =
    "inline-flex min-h-10 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-sm font-semibold text-mute shadow-sm transition-colors hover:border-brand/40 hover:bg-brand-soft/50 hover:text-brand";
  return (
    <div className="mx-auto max-w-6xl px-4 pt-4 sm:pt-6">
      {fixed ? (
        <Link to={fixed.to} className={cls}>
          <IconArrowLeft size={16} /> {fixed.label}
        </Link>
      ) : (
        <button
          type="button"
          className={cls}
          onClick={() => (key !== "default" ? nav(-1) : nav("/"))}
        >
          <IconArrowLeft size={16} /> {key !== "default" ? "Back" : "Home"}
        </button>
      )}
    </div>
  );
}

export function PublicLayout() {
  const { user, logout, loading: authLoading } = useAuth();
  const isStaff = user?.role === "admin" || user?.role === "staff";
  const s = useSettings();
  const nav = useNavigate();
  const location = useLocation();
  const { items } = useCart();
  const [open, setOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const visitorAlertSent = useRef(false);
  const signOut = () => setConfirmSignOut(true);
  const cartLink = (
    <Link
      to="/cart"
      className="relative grid h-11 w-11 place-items-center rounded-xl border border-line bg-surface shadow-sm transition-all hover:-translate-y-px hover:border-brand/40 hover:bg-brand-soft/50 shrink-0"
      aria-label={`Cart, ${items.length} item${items.length === 1 ? "" : "s"}`}
    >
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
        <path
          d="M2 3h2l1.6 8h8.2L15.5 6H5"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="7" cy="14.5" r="1.2" fill="currentColor" />
        <circle cx="13" cy="14.5" r="1.2" fill="currentColor" />
      </svg>
      {items.length > 0 && (
        <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-[20px] place-items-center rounded-full bg-signal px-1 text-xs font-bold text-[#12201F] ring-2 ring-surface">
          {items.length}
        </span>
      )}
    </Link>
  );
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-full px-4 py-2 text-sm font-semibold transition-colors ${isActive ? "bg-brand-soft text-brand-dark" : "text-ink/70 hover:bg-brand-soft/60 hover:text-ink"}`;
  const drawerLink = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-[48px] items-center gap-3 rounded-xl px-4 text-[15px] font-semibold transition-all duration-200 ${isActive ? "bg-white/20 text-white shadow-sm" : "text-white/95 hover:bg-white/10 hover:text-white"}`;
  const socialLinks = [
    { label: "Facebook", href: s.social_facebook, icon: "facebook" },
    { label: "X", href: s.social_twitter, icon: "x" },
    { label: "Instagram", href: s.social_instagram, icon: "instagram" },
    { label: "LinkedIn", href: s.social_linkedin, icon: "linkedin" },
    { label: "YouTube", href: s.social_youtube, icon: "youtube" },
  ].filter((social) => social.href);
  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);
  useEffect(() => {
    if (!s.visitor_alerts_enabled || authLoading || visitorAlertSent.current)
      return;
    visitorAlertSent.current = true;
    void api("/visitors/track", {
      method: "POST",
      body: { pagePath: location.pathname },
    }).catch(() => {});
  }, [authLoading, location.pathname, s.visitor_alerts_enabled]);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-surface md:bg-surface/80 md:backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
          <button
            className="grid h-11 w-11 place-items-center rounded-xl border border-line bg-surface shadow-sm shrink-0 md:hidden"
            aria-expanded={open}
            aria-controls="mobile-navigation"
            aria-label="Open menu"
            onClick={() => setOpen(true)}
          >
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
              <path
                d="M2 5h14M2 9h14M2 13h14"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
          <Logo />
          <nav
            className="ml-4 hidden items-center gap-1 md:flex"
            aria-label="Main"
          >
            <NavLink to="/" end className={link}>
              Home
            </NavLink>
            <NavLink to="/domains" className={link}>
              Domains
            </NavLink>
            <NavLink to="/hosting" className={link}>
              Hosting
            </NavLink>
            <NavLink to="/padi-mail" className={link}>
              <span className="inline-flex items-center gap-1.5">
                PadiMail
                <span className="rounded-full bg-yellow-400 px-1.5 py-px text-[10px] font-extrabold uppercase leading-4 tracking-wide text-[#12201F]">
                  New
                </span>
              </span>
            </NavLink>
            <NavLink to="/find-request" className={link}>
              Find my request
            </NavLink>
          </nav>
          <div className="ml-auto hidden items-center gap-2 md:flex">
            <ThemeToggle />
            {cartLink}
            {user ? (
              <>
                <Button variant="ghost" onClick={() => nav("/account")}>
                  <IconUser size={17} /> My account
                </Button>
                {isStaff && (
                  <Button variant="ghost" onClick={() => nav("/admin")}>
                    <IconShield size={17} /> Admin
                  </Button>
                )}
                <Button variant="dangerSoft" onClick={signOut}>
                  <IconLogout size={17} /> Sign out
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" onClick={() => nav("/login")}>
                  <IconLogin size={17} /> Sign in
                </Button>
                <Button onClick={() => nav("/register")}>
                  <IconUserPlus size={17} /> Create account
                </Button>
              </>
            )}
          </div>
          <div className="ml-auto flex items-center gap-2 md:hidden">
            <ThemeToggle />
            {cartLink}
          </div>
        </div>
      </header>
      {open && (
        <div
          className="fixed inset-0 z-50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <div
            className="absolute inset-0 animate-fade-in bg-black/50"
            onClick={() => setOpen(false)}
          />
          <div
            id="mobile-navigation"
            className="absolute inset-y-0 left-0 w-80 max-w-[88%] animate-slide-in-left p-3"
          >
            <div className="relative isolate flex h-full min-h-0 flex-col overflow-hidden rounded-xl bg-gradient-to-br from-[#0E6B63] to-[#0A524C] text-white shadow-card">
              <div
                aria-hidden
                className="pointer-events-none absolute -right-16 -top-20 -z-10 h-52 w-52 shrink-0 rounded-full bg-white/10"
              />
              <div className="flex h-20 items-center justify-between pl-7 pr-4">
                <Logo on="dark" />
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setOpen(false)}
                  className="grid h-10 w-10 place-items-center rounded-xl border border-white/30 text-white hover:bg-white/10"
                >
                  <svg width="16" height="16" viewBox="0 0 18 18" fill="none">
                    <path
                      d="m4 4 10 10M14 4 4 14"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>
              <nav
                aria-label="Mobile main"
                className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain px-4"
                onClick={() => setOpen(false)}
              >
                {[
                  { to: "/", label: "Home", end: true },
                  { to: "/domains", label: "Domains" },
                  { to: "/hosting", label: "Hosting" },
                  { to: "/padi-mail", label: "PadiMail (bulk email)" },
                  {
                    to: "/cart",
                    label: `Cart${items.length ? ` (${items.length})` : ""}`,
                  },
                  { to: "/find-request", label: "Find my request" },
                ].map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={drawerLink}
                  >
                    <span>{item.label}</span>
                  </NavLink>
                ))}
                {user && (
                  <div className="mt-3 space-y-1 border-t border-white/25 pt-3">
                    <p className="px-4 pb-1 text-sm font-bold text-white/85">
                      Account
                    </p>
                    <NavLink to="/account" className={drawerLink}>
                      <IconUser size={18} /> <span>My account</span>
                    </NavLink>
                    {isStaff && (
                      <NavLink to="/admin" className={drawerLink}>
                        <IconShield size={18} /> <span>Admin</span>
                      </NavLink>
                    )}
                  </div>
                )}
              </nav>
              <div className="relative mx-4 border-t border-white/25 py-3">
                {user ? (
                  <>
                    <div className="flex items-center gap-2.5 px-1 pb-2.5">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-xs font-bold text-[#0A524C]">
                        {(user.name ?? user.email ?? "?")
                          .slice(0, 1)
                          .toUpperCase()}
                      </span>
                      <div className="min-w-0 leading-tight">
                        <p className="truncate text-[13px] font-bold">
                          {user.name ?? user.email}
                        </p>
                        {user.name && (
                          <p className="truncate text-[11px] text-white/85">
                            {user.email}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <ThemeToggle className="!h-10 !w-10 !border-white/30 !bg-transparent !text-white" />
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          signOut();
                        }}
                        className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-red-400/50 bg-red-600 text-sm font-semibold text-white hover:bg-red-700"
                      >
                        <IconLogout size={16} /> Sign out
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <ThemeToggle className="!h-11 !w-11 !border-white/30 !bg-transparent !text-white" />
                      <Link
                        to="/login"
                        className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-white/30 text-sm font-semibold text-white hover:bg-white/10"
                      >
                        <IconLogin size={17} /> Sign in
                      </Link>
                    </div>
                    <Link
                      to="/register"
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white text-sm font-bold text-[#0A524C] hover:bg-white/90"
                    >
                      <IconUserPlus size={17} /> Create account
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      <main className="flex-1 animate-fade-up">
        <BackBar />
        <Outlet />
      </main>
      <footer
        className="relative isolate mt-16 overflow-hidden border-t border-line bg-surface"
        style={{
          backgroundImage:
            "radial-gradient(circle at 2px 2px, rgb(var(--c-accent) / 0.19) 1.5px, transparent 1.5px), repeating-linear-gradient(135deg, transparent 0 38px, rgb(var(--c-accent) / 0.055) 38px 40px)",
          backgroundSize: "18px 18px, 56px 56px",
        }}
      >
        <div className="relative mx-auto max-w-6xl px-4 pb-8 pt-12">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.2fr]">
            <div>
              <Logo />
              <p className="mt-3 max-w-xs text-sm leading-relaxed text-mute">
                {s.support_info?.trim() ||
                  "Everything you need to get online, in one place."}
              </p>
              <p className="mt-3 max-w-xs text-xs leading-relaxed text-mute">
                Domains and hosting are supplied by trusted third-party
                providers. We buy, set up and manage them for you.
              </p>
              {socialLinks.length > 0 && (
                <nav
                  aria-label="Social media"
                  className="mt-5 flex flex-wrap items-center gap-2"
                >
                  {socialLinks.map((social) => (
                    <a
                      key={social.icon}
                      href={social.href!}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={social.label}
                      title={social.label}
                      className="grid h-10 w-10 place-items-center rounded-full border border-line text-mute transition-all hover:-translate-y-0.5 hover:border-brand/40 hover:bg-brand-soft hover:text-brand shrink-0"
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        className="h-5 w-5 shrink-0"
                        fill={
                          social.icon === "instagram" ||
                          social.icon === "youtube"
                            ? "none"
                            : "currentColor"
                        }
                        stroke={
                          social.icon === "instagram" ||
                          social.icon === "youtube"
                            ? "currentColor"
                            : undefined
                        }
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        {social.icon === "facebook" && (
                          <path d="M14 8h-2V6.8c0-.7.4-.9 1-.9h1V3.5h-1.8c-2 0-3.2 1.2-3.2 3.2V8H7v2.6h2v9h3v-9h2.2L14 8Z" />
                        )}
                        {social.icon === "x" && (
                          <path
                            d="M5 4h3.8l10.2 16h-3.8L5 4Zm0 16 6.2-7.1M12.8 9.1 19 4"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                          />
                        )}
                        {social.icon === "instagram" && (
                          <>
                            <rect
                              x="3.5"
                              y="3.5"
                              width="17"
                              height="17"
                              rx="5"
                            />
                            <circle cx="12" cy="12" r="4" />
                            <circle
                              cx="17.6"
                              cy="6.8"
                              r=".8"
                              fill="currentColor"
                              stroke="none"
                            />
                          </>
                        )}
                        {social.icon === "linkedin" && (
                          <>
                            <path
                              d="M5 9v10M5 5.5v.1M10 19v-6a4 4 0 0 1 8 0v6M10 10v9"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.5"
                            />
                            <circle cx="5" cy="5.5" r="1.4" />
                          </>
                        )}
                        {social.icon === "youtube" && (
                          <>
                            <path d="M21 8.2a2.8 2.8 0 0 0-2-2C17.3 5.7 12 5.7 12 5.7s-5.3 0-7 .5a2.8 2.8 0 0 0-2 2A29 29 0 0 0 2.5 12a29 29 0 0 0 .5 3.8 2.8 2.8 0 0 0 2 2c1.7.5 7 .5 7 .5s5.3 0 7-.5a2.8 2.8 0 0 0 2-2A29 29 0 0 0 21.5 12a29 29 0 0 0-.5-3.8Z" />
                            <path
                              d="m10 15 5-3-5-3v6Z"
                              fill="currentColor"
                              stroke="none"
                            />
                          </>
                        )}
                      </svg>
                    </a>
                  ))}
                </nav>
              )}
            </div>

            <nav aria-label="Shop">
              <h3 className="text-sm font-bold">Shop</h3>
              <ul className="mt-4 space-y-2.5 text-sm text-mute">
                <li>
                  <Link to="/" className="transition-colors hover:text-brand">
                    Home
                  </Link>
                </li>
                <li>
                  <Link
                    to="/domains"
                    className="transition-colors hover:text-brand"
                  >
                    Domains
                  </Link>
                </li>
                <li>
                  <Link
                    to="/hosting"
                    className="transition-colors hover:text-brand"
                  >
                    Hosting
                  </Link>
                </li>
                <li>
                  <Link
                    to="/padi-mail"
                    className="transition-colors hover:text-brand"
                  >
                    PadiMail (bulk email)
                  </Link>
                </li>
                <li>
                  <Link
                    to="/cart"
                    className="transition-colors hover:text-brand"
                  >
                    Cart
                  </Link>
                </li>
                {s.template_store_url && (
                  <li>
                    <a
                      href={s.template_store_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="transition-colors hover:text-brand"
                    >
                      Our template site
                    </a>
                  </li>
                )}
              </ul>
            </nav>

            <nav aria-label="Account and legal">
              <h3 className="text-sm font-bold">Support</h3>
              <ul className="mt-4 space-y-2.5 text-sm text-mute">
                <li>
                  <Link
                    to="/find-request"
                    className="transition-colors hover:text-brand"
                  >
                    Find my request
                  </Link>
                </li>
                <li>
                  <Link
                    to={user ? "/account" : "/login"}
                    className="transition-colors hover:text-brand"
                  >
                    {user ? "My account" : "Sign in"}
                  </Link>
                </li>
                <li>
                  <Link
                    to="/terms"
                    className="transition-colors hover:text-brand"
                  >
                    Terms
                  </Link>
                </li>
                <li>
                  <Link
                    to="/privacy"
                    className="transition-colors hover:text-brand"
                  >
                    Privacy
                  </Link>
                </li>
                <li>
                  <Link
                    to="/refund-policy"
                    className="transition-colors hover:text-brand"
                  >
                    Refund policy
                  </Link>
                </li>
              </ul>
            </nav>

            <div>
              <h3 className="text-sm font-bold">Get in touch</h3>
              <ul className="mt-4 space-y-2.5 text-sm text-mute">
                {s.contact_email && (
                  <li>
                    <a
                      href={`mailto:${s.contact_email}`}
                      className="break-all transition-colors hover:text-brand"
                    >
                      {s.contact_email}
                    </a>
                  </li>
                )}
                {s.whatsapp_number && (
                  <li>
                    <a
                      href={`https://wa.me/${s.whatsapp_number.replace(/\D/g, "")}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="transition-colors hover:text-brand"
                    >
                      WhatsApp: {s.whatsapp_number}
                    </a>
                  </li>
                )}
                {!s.contact_email && !s.whatsapp_number && (
                  <li>Use the chat button to reach us any time.</li>
                )}
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col gap-3 border-t border-line pt-6 text-xs text-mute sm:flex-row sm:items-center sm:justify-between">
            <p>
              © {new Date().getFullYear()} {s.site_name}. All rights reserved.
            </p>
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              className="inline-flex items-center gap-1.5 self-start font-semibold transition-colors hover:text-brand sm:self-auto"
            >
              Back to top
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m6 15 6-6 6 6" />
              </svg>
            </button>
          </div>
        </div>
      </footer>
      <ConfirmModal
        open={confirmSignOut}
        title="Sign out?"
        message="Are you sure you want to sign out?"
        confirmLabel="Sign out"
        variant="danger"
        loading={signingOut}
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={async () => {
          setSigningOut(true);
          try {
            await logout();
            setConfirmSignOut(false);
            nav("/");
          } finally {
            setSigningOut(false);
          }
        }}
      />
    </div>
  );
}
