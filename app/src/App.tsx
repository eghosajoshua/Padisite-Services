/**
 * Route table and app shell: public site, customer area (/account), admin area (/admin),
 * maintenance screen and scroll restoration.
 */
import { useEffect } from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from "react-router-dom";
import { PublicLayout } from "./layouts/PublicLayout";
import { DashboardLayout } from "./layouts/DashboardLayout";
import { RequireAuth, RequireStaff } from "./components/guards";
import { useAuth } from "./context/AuthContext";
import { useSettings } from "./context/SettingsContext";
import Marketplace from "./pages/Marketplace";
import PadiMail from "./pages/PadiMail";
import StaticPage from "./pages/StaticPage";
import NotFound from "./pages/NotFound";
import Login from "./pages/auth/Login";
import Register from "./pages/auth/Register";
import ForgotPassword from "./pages/auth/ForgotPassword";
import ResetPassword from "./pages/auth/ResetPassword";
import VerifyEmail from "./pages/auth/VerifyEmail";
import WebsiteDetail from "./pages/shop/WebsiteDetail";
import Domains from "./pages/shop/Domains";
import Hosting from "./pages/shop/Hosting";
import Cart from "./pages/shop/Cart";
import Checkout from "./pages/shop/Checkout";
import CheckoutReturn from "./pages/shop/CheckoutReturn";
import { FindOrder, OrderAccess } from "./pages/shop/OrderAccess";
import DevelopmentRequests from "./pages/account/DevelopmentRequests";
import { DevelopmentRequestDetail } from "./pages/account/DevelopmentRequestDetail";
import HostingDomains from "./pages/account/HostingDomains";
import AccountSettings from "./pages/account/Settings";
import AdminOverview from "./pages/admin/Overview";
import AdminWebsites from "./pages/admin/Websites";
import { AdminCustomerDetail, AdminCustomers } from "./pages/admin/Customers";
import AdminHosting from "./pages/admin/Hosting";
import AdminDomains from "./pages/admin/Domains";
import AdminInvoices from "./pages/admin/Invoices";
import AdminEmails from "./pages/admin/Emails";
import RateCard from "./pages/admin/RateCard";
import WebsiteEditor from "./pages/admin/WebsiteEditor";
import {
  Categories,
  Coupons,
  DomainPlans,
  HostingPlans,
} from "./pages/admin/resources";
import {
  AdminCustomRequestDetail,
  AdminRequests,
} from "./pages/admin/Requests";
import AdminSettings from "./pages/admin/Settings";
import AdminDiscounts from "./pages/admin/Discounts";
import InvoicePayment, { InvoiceSuccess } from "./pages/shop/InvoicePayment";
import Invoices from "./pages/account/Invoices";
import InvoiceDetail from "./pages/account/InvoiceDetail";
import { Logo } from "./components/Logo";

const MAINTENANCE_ACCESS_PATHS = new Set([
  "/login",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/find-request",
  "/request",
  "/request-payment",
  "/checkout/return",
  "/checkout/crypto",
  "/invoice/success",
  "/invoice/crypto",
]);

/** Full-screen splash shown while settings and the session load. */
function LoadingScreen({ name }: { name?: string | null }) {
  return (
    <div
      className="relative grid min-h-screen place-items-center overflow-hidden px-4"
      role="status"
      aria-live="polite"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 h-[380px] w-[380px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-soft blur-3xl"
      />
      <div className="relative flex flex-col items-center text-center">
        <div className="relative grid h-24 w-24 place-items-center shrink-0">
          <span
            aria-hidden
            className="absolute inset-0 animate-ping-soft rounded-full bg-brand/20 motion-reduce:animate-none"
          />
          <span
            aria-hidden
            className="absolute inset-2 rounded-full border-2 border-brand/15"
          />
          <span
            aria-hidden
            className="absolute inset-2 animate-spin rounded-full border-2 border-transparent border-t-brand motion-reduce:animate-none"
          />
          <span className="relative grid h-12 w-12 place-items-center rounded-xl bg-brand font-display text-xl font-extrabold text-white shadow-brand shrink-0">
            {(name ?? "P").trim().charAt(0).toUpperCase() || "P"}
          </span>
        </div>
        <p className="mt-6 font-display text-xl font-extrabold">
          {name ?? "Padisite"}
        </p>
        <div className="mt-4 h-1.5 w-44 overflow-hidden rounded-full bg-brand-soft shrink-0">
          <span className="block h-full w-2/5 animate-load-bar rounded-full bg-brand motion-reduce:animate-none" />
        </div>
        <p className="mt-3 text-sm text-mute">Getting things ready…</p>
      </div>
    </div>
  );
}

function MaintenanceNotice({
  message,
  contactEmail,
  supportInfo,
}: {
  message: string | null;
  contactEmail: string | null;
  supportInfo: string | null;
}) {
  return (
    <main className="relative flex min-h-screen flex-col overflow-hidden px-4 py-8 sm:py-12">
      {/* Soft brand glow behind the card */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/3 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-soft blur-3xl"
      />
      <div className="relative mx-auto w-full max-w-3xl">
        <Logo to="/login" />
      </div>
      <section className="relative mx-auto my-auto w-full max-w-xl rounded-xl border border-line/70 bg-surface p-8 text-center shadow-lg sm:p-12">
        <div className="relative mx-auto mb-6 grid h-20 w-20 place-items-center shrink-0">
          <span
            aria-hidden
            className="absolute inset-0 animate-ping-soft rounded-full bg-brand/20"
          />
          <span className="relative grid h-20 w-20 place-items-center rounded-full bg-brand text-white shadow-brand shrink-0">
            <svg
              width="34"
              height="34"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6Z" />
            </svg>
          </span>
        </div>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand-dark">
          Scheduled maintenance
        </p>
        <h1 className="mt-3 font-display text-3xl font-extrabold leading-tight sm:text-4xl">
          We’ll be back soon.
        </h1>
        <p className="mx-auto mt-4 max-w-md whitespace-pre-wrap text-base leading-7 text-mute">
          {message ||
            "We are making a few improvements. Please check back soon."}
        </p>
        {(contactEmail || supportInfo) && (
          <div className="mt-8 rounded-xl bg-brand-soft/60 px-5 py-4 text-sm text-mute">
            {supportInfo && (
              <p className="whitespace-pre-wrap">{supportInfo}</p>
            )}
            {contactEmail && (
              <a
                className="mt-1 inline-block font-semibold text-brand-dark hover:underline"
                href={`mailto:${contactEmail}`}
              >
                {contactEmail}
              </a>
            )}
          </div>
        )}
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex min-h-11 items-center rounded-xl bg-brand px-5 text-sm font-semibold text-white shadow-brand hover:opacity-90"
          >
            Check again
          </button>
          <Link
            to="/login"
            className="inline-flex min-h-11 items-center rounded-xl border border-line bg-surface px-5 text-sm font-semibold hover:bg-brand-soft"
          >
            Sign in
          </Link>
        </div>
      </section>
      <p className="relative mt-8 text-center text-xs text-mute">
        Thanks for your patience.
      </p>
    </main>
  );
}

/** Customer area navigation: deliberately only three entries. */
const accountNav = [
  { to: "/account", label: "Development requests", end: true },
  { to: "/account/invoices", label: "Invoices" },
  { to: "/account/hosting", label: "Hosting & domains" },
  { to: "/account/settings", label: "Settings" },
];

/** Starts every newly opened page at the top. Keeps the position on back/forward, same-page query changes and #anchors. */
function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    if (type === "POP" || hash) return;
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    document
      .querySelectorAll<HTMLElement>("[data-scroll-root]")
      .forEach((el) => el.scrollTo({ top: 0 }));
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export default function App() {
  alert(
    "This is a demo version of Padisite. Some features may be disabled or limited.",
  );
  const { user, loading: authLoading } = useAuth();
  const settings = useSettings();
  const location = useLocation();
  const adminNavGroups = [
    {
      label: "Operations",
      items: [
        { to: "/admin", label: "Overview", end: true },
        { to: "/admin/requests", label: "Development requests" },
        { to: "/admin/customers", label: "Customers" },
        { to: "/admin/hosting", label: "Hosting registrations" },
        { to: "/admin/domains", label: "Domain registrations" },
        { to: "/admin/invoices", label: "Invoices", end: true },
        { to: "/admin/invoices/create", label: "Create invoice" },
        ...(user?.role === "admin"
          ? [{ to: "/admin/emails", label: "Emails" }]
          : []),
      ],
    },
    {
      label: "Catalog & settings",
      items: [
        { to: "/admin/websites", label: "Websites" },
        { to: "/admin/rate-card", label: "Rate card" },
        { to: "/admin/categories", label: "Categories" },
        { to: "/admin/hosting-plans", label: "Hosting plans" },
        { to: "/admin/domain-plans", label: "Domain plans" },
        { to: "/admin/coupons", label: "Coupons" },
        ...(user?.role === "admin"
          ? [{ to: "/admin/discounts", label: "Discounts" }]
          : []),
        ...(user?.role === "admin"
          ? [{ to: "/admin/settings", label: "Settings" }]
          : []),
      ],
    },
  ];

  const maintenanceAllowed =
    MAINTENANCE_ACCESS_PATHS.has(location.pathname) ||
    location.pathname === "/account" ||
    location.pathname.startsWith("/account/") ||
    location.pathname === "/admin" ||
    location.pathname.startsWith("/admin/");
  const privileged = user?.role === "admin" || user?.role === "staff";

  if (!settings.loaded || authLoading)
    return <LoadingScreen name={settings.site_name} />;

  if (settings.maintenance_mode && !privileged && !maintenanceAllowed)
    return (
      <MaintenanceNotice
        message={settings.maintenance_message}
        contactEmail={settings.contact_email}
        supportInfo={settings.support_info}
      />
    );

  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<Marketplace />} />
          <Route path="padi-mail" element={<PadiMail />} />
          <Route path="domains" element={<Domains />} />
          <Route path="hosting" element={<Hosting />} />
          <Route path=":categorySlug/:slug" element={<WebsiteDetail />} />
          <Route path="cart" element={<Cart />} />
          <Route path="checkout" element={<Checkout />} />
          <Route path="checkout/return" element={<CheckoutReturn />} />
          <Route path="checkout/crypto" element={<CheckoutReturn crypto />} />
          <Route path="request" element={<OrderAccess />} />
          <Route path="find-request" element={<FindOrder />} />
          <Route path="login" element={<Login />} />
          <Route path="register" element={<Register />} />
          <Route path="forgot-password" element={<ForgotPassword />} />
          <Route path="reset-password" element={<ResetPassword />} />
          <Route path="verify-email" element={<VerifyEmail />} />
          <Route path="invoice" element={<InvoicePayment kind="invoice" />} />
          <Route path="invoice/success" element={<InvoiceSuccess />} />
          <Route
            path="invoice/crypto"
            element={<CheckoutReturn invoice crypto />}
          />
          <Route
            path="request-payment"
            element={<InvoicePayment kind="request" />}
          />
          <Route path="terms" element={<StaticPage />} />
          <Route path="privacy" element={<StaticPage />} />
          <Route path="refund-policy" element={<StaticPage />} />
          <Route path="p/:slug" element={<StaticPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>

        <Route element={<RequireAuth />}>
          <Route
            path="account"
            element={<DashboardLayout title="My account" items={accountNav} />}
          >
            <Route index element={<DevelopmentRequests />} />
            <Route
              path="requests/:reference"
              element={<DevelopmentRequestDetail />}
            />
            <Route path="invoices" element={<Invoices />} />
            <Route path="invoices/:id" element={<InvoiceDetail />} />
            <Route path="hosting" element={<HostingDomains />} />
            <Route path="settings" element={<AccountSettings />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Route>

        <Route element={<RequireStaff />}>
          <Route
            path="admin"
            element={<DashboardLayout title="Admin" groups={adminNavGroups} />}
          >
            <Route index element={<AdminOverview />} />
            <Route path="websites" element={<AdminWebsites />} />
            <Route path="websites/:id" element={<WebsiteEditor />} />
            <Route path="rate-card" element={<RateCard />} />
            <Route
              path="templates"
              element={<Navigate to="/admin/websites" replace />}
            />
            <Route path="categories" element={<Categories />} />
            <Route path="requests" element={<AdminRequests />} />
            <Route path="requests/:id" element={<AdminCustomRequestDetail />} />
            <Route path="customers" element={<AdminCustomers />} />
            <Route path="customers/:id" element={<AdminCustomerDetail />} />
            <Route path="hosting" element={<AdminHosting />} />
            <Route path="domains" element={<AdminDomains />} />
            <Route path="invoices" element={<AdminInvoices mode="list" />} />
            <Route path="invoices/:id" element={<InvoiceDetail admin />} />
            <Route
              path="invoices/create"
              element={<AdminInvoices mode="create" />}
            />
            <Route
              path="emails"
              element={user?.role === "admin" ? <AdminEmails /> : <NotFound />}
            />
            <Route path="hosting-plans" element={<HostingPlans />} />
            <Route path="domain-plans" element={<DomainPlans />} />
            <Route path="coupons" element={<Coupons />} />
            <Route
              path="discounts"
              element={
                user?.role === "admin" ? <AdminDiscounts /> : <NotFound />
              }
            />
            <Route
              path="settings"
              element={
                user?.role === "admin" ? <AdminSettings /> : <NotFound />
              }
            />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Route>
      </Routes>
    </>
  );
}
