/**
 * Sidebar layout shared by /account and /admin (responsive drawer on mobile).
 */
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { Logo } from "../components/Logo";
import { ThemeToggle } from "../components/ThemeToggle";
import { IconLogout, IconMoon, IconSun } from "../components/icons";
import { useTheme } from "../context/ThemeContext";
import { ConfirmModal } from "../components/ui";
import { useAuth } from "../context/AuthContext";

export interface NavItem {
  to: string;
  label: string;
  end?: boolean;
}
export interface NavGroup {
  label: string;
  items: NavItem[];
}

function NavIcon({ to }: { to: string }) {
  let paths: string[];

  if (to === "/account" || to === "/admin") {
    paths = ["M3 3h7v7H3V3Zm11 0h7v7h-7V3ZM3 14h7v7H3v-7Zm11 0h7v7h-7v-7Z"];
  } else if (to.includes("purchases")) {
    paths = ["M5 8h14l-1 12H6L5 8Z", "M9 8V6a3 3 0 0 1 6 0v2"];
  } else if (to.includes("hosting")) {
    paths = ["M4 4h16v6H4V4Zm0 10h16v6H4v-6Z", "M7 7h.01M7 17h.01"];
  } else if (to.includes("domains") || to.includes("domain-plans")) {
    paths = [
      "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z",
      "M2 12h20",
      "M12 2c2.5 2.7 3.8 6 3.8 10S14.5 19.3 12 22c-2.5-2.7-3.8-6-3.8-10S9.5 4.7 12 2Z",
    ];
  } else if (
    to.includes("services") ||
    to.includes("requests") ||
    to.includes("templates") ||
    to.includes("website")
  ) {
    paths = ["M8 9l-4 3 4 3", "m16 9 4 3-4 3", "m14 5-4 14"];
  } else if (to.includes("rate-card")) {
    paths = ["M4 4h16v16H4V4Z", "M4 9h16", "M9 9v11", "M13 13.5h4M13 17h3"];
  } else if (to.includes("orders")) {
    paths = ["M6 2h12v20H6V2Z", "M9 7h6M9 11h6M9 15h4"];
  } else if (to.includes("customers")) {
    paths = [
      "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2",
      "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-3.87",
      "M16 3.13a4 4 0 0 1 0 7.75",
    ];
  } else if (to.includes("invoices")) {
    paths = ["M6 2h9l3 3v17H6V2Z", "M14 2v4h4", "M9 10h6M9 14h6M9 18h4"];
  } else if (to.includes("emails")) {
    paths = ["M3 5h18v14H3V5Z", "m3 6 9 7 9-7"];
  } else if (to.includes("categories")) {
    paths = ["M3 6h7l2 2h9v12H3V6Z"];
  } else if (to.includes("coupons") || to.includes("discounts")) {
    paths = [
      "M3 5h18v5a3 3 0 0 0 0 6v5H3v-5a3 3 0 0 0 0-6V5Z",
      "M9 9l6 6",
      "M9 15h.01M15 9h.01",
    ];
  } else if (to.includes("settings")) {
    paths = [
      "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",
      "M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-1.42 1.42-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.04 1.56V20h-2v-.48A1.7 1.7 0 0 0 12.36 18a1.7 1.7 0 0 0-1.88.34l-.06.06-1.42-1.42.06-.06A1.7 1.7 0 0 0 9.4 15a1.7 1.7 0 0 0-1.56-1.04H7v-2h.84A1.7 1.7 0 0 0 9.4 10.92a1.7 1.7 0 0 0-.34-1.88l-.06-.06L10.42 7.56l.06.06a1.7 1.7 0 0 0 1.88.34A1.7 1.7 0 0 0 13.4 6.4V6h2v.4a1.7 1.7 0 0 0 1.04 1.56 1.7 1.7 0 0 0 1.88-.34l.06-.06 1.42 1.42-.06.06a1.7 1.7 0 0 0-.34 1.88A1.7 1.7 0 0 0 21 11.96v2h-.04A1.7 1.7 0 0 0 19.4 15Z",
    ];
  } else {
    paths = ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z"];
  }

  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      {paths.map((path) =>
        path.includes("a") || path.includes("Z") ? (
          <path key={path} d={path} />
        ) : (
          <path key={path} d={path} />
        ),
      )}
    </svg>
  );
}

/** Shared responsive shell for the customer dashboard and the admin dashboard. */
export function DashboardLayout({
  title,
  items,
  groups,
}: {
  title: string;
  items?: NavItem[];
  groups?: NavGroup[];
}) {
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const link = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-[48px] items-center gap-3 rounded-xl px-4 text-[15px] font-semibold transition-all duration-200 ${isActive ? "bg-white/20 text-white shadow-sm" : "text-white/95 hover:bg-white/10 hover:text-white"}`;

  const sidebar = (
    <div className="relative isolate flex h-full min-h-0 flex-col overflow-hidden rounded-xl bg-gradient-to-br from-[#0E6B63] to-[#0A524C] text-white shadow-card">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-16 -top-20 -z-10 h-52 w-52 rounded-full bg-white/10 shrink-0"
      />
      <div className="flex h-20 items-center px-7">
        <Logo on="dark" />
      </div>
      <Link
        to="/"
        className="mx-4 mb-5 inline-flex min-h-11 items-center gap-2 rounded-full border border-white/30 px-4 text-sm font-semibold text-white transition-colors hover:border-white/40 hover:bg-white/10 hover:text-white"
      >
        <svg
          width="17"
          height="17"
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M8 4 3 10l5 6M4 10h13"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Home
      </Link>
      <p className="px-7 pb-2 text-xs font-bold uppercase tracking-wider text-white/85">
        {title}
      </p>
      <nav
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 "
        aria-label={title}
        onClick={() => setOpen(false)}
      >
        {groups ? (
          groups.map((group, index) => (
            <section
              key={group.label}
              className={index ? "border-t border-white/25 pt-4" : ""}
            >
              <p className="px-4 pb-2 text-sm font-bold text-white/85">
                {group.label}
              </p>
              <div className="space-y-1">
                {group.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={link}
                  >
                    <NavIcon to={item.to} />
                    <span>{item.label}</span>
                  </NavLink>
                ))}
              </div>
            </section>
          ))
        ) : (
          <div className="space-y-1">
            {items?.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={link}
              >
                <NavIcon to={item.to} />
                <span>{item.label}</span>
              </NavLink>
            ))}
          </div>
        )}
      </nav>
      <div className="relative mx-4 border-t border-white/25 py-3">
        <div className="flex items-center gap-2.5 px-1 pb-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-xs font-bold text-[#0A524C]">
            {(user?.name ?? user?.email ?? "?").slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-[13px] font-bold text-white">
              {user?.name ?? user?.email}
            </p>
            {user?.name && (
              <p className="truncate text-[11px] text-white/85">{user.email}</p>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={toggle}
            aria-pressed={theme === "dark"}
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            title={theme === "dark" ? "Light mode" : "Dark mode"}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/30 text-white transition-colors hover:border-white/40 hover:bg-white/10 hover:text-white"
          >
            {theme === "dark" ? <IconSun size={17} /> : <IconMoon size={17} />}
          </button>
          <button
            type="button"
            onClick={() => setConfirmSignOut(true)}
            className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-red-400/50 bg-red-600 text-sm font-semibold text-white transition-colors hover:bg-red-700"
          >
            <IconLogout size={16} />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[296px_1fr] print:block">
      <aside className="sticky top-0 hidden h-[100dvh] p-4 lg:block print:!hidden">
        {sidebar}
      </aside>
      <div className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface px-3 lg:hidden print:!hidden">
        <button
          aria-label="Open menu"
          aria-expanded={open}
          onClick={() => setOpen(true)}
          className="grid h-11 w-11 place-items-center rounded-xl border border-line bg-surface shadow-sm shrink-0"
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
        <ThemeToggle className="ml-auto !h-10 !w-10" />
        <Link
          to="/"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-line bg-surface shadow-sm px-3 text-sm font-semibold text-ink hover:border-brand/40 hover:bg-brand-soft"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M8 4 3 10l5 6M4 10h13"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Store
        </Link>
      </div>
      {open && (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="absolute inset-0 animate-fade-in bg-black/50"
            onClick={() => setOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-80 max-w-[88%] animate-slide-in p-3">
            {sidebar}
          </div>
        </div>
      )}
      <main
        data-dashboard
        className="min-w-0 overflow-x-clip p-3 sm:p-6 lg:py-6 lg:pl-4 lg:pr-8 print:p-0"
      >
        <div className="mx-auto max-w-6xl animate-fade-in">
          <Outlet />
        </div>
      </main>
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
