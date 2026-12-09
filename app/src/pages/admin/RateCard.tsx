/**
 * Printable rate card of services and prices.
 */
import { useRef, useState } from "react";
import { Alert, Button, Check, PageTitle, Skeleton } from "../../components/ui";
import { IconCamera, IconPrinter } from "../../components/icons";
import { useFetch } from "../../hooks/useFetch";
import { useToast } from "../../context/ToastContext";
import { useSettings } from "../../context/SettingsContext";
import {
  downloadElementAsPdf,
  downloadElementAsPng,
} from "../../lib/screenshot";
import { fmtDate, money } from "../../lib/format";

type Category = {
  category_id: number | null;
  name: string;
  description: string | null;
  count: number;
  avg_price: number;
  avg_list_price: number;
  min_price: number;
  max_price: number;
};
type RateCardData = {
  generated_at: string;
  currency: string;
  site_name: string;
  contact_email: string | null;
  general_discount: { type: "percent" | "fixed"; value: number };
  overall: {
    count: number;
    avg_price: number;
    min_price: number;
    max_price: number;
  };
  categories: Category[];
  hosting: {
    id: number;
    name: string;
    description: string | null;
    features: string[];
    price: number;
    period_days: number;
  }[];
  domains: { id: number; tld: string; price: number }[];
};

/** Where customers go to browse styles and request custom quotes. */
const STORE_URL = "padisite.com";

function period(days: number) {
  if (days % 365 === 0) return days === 365 ? "1 year" : `${days / 365} years`;
  if (days % 30 === 0) return days === 30 ? "1 month" : `${days / 30} months`;
  if (days % 7 === 0) return days === 7 ? "1 week" : `${days / 7} weeks`;
  return `${days} days`;
}

/** Small uppercase heading used between rate card sections. */
function H({ children }: { children: string }) {
  return (
    <h2 className="mb-3 border-b-2 border-brand pb-1.5 font-display text-sm font-extrabold uppercase tracking-[0.12em] text-brand-dark">
      {children}
    </h2>
  );
}

export default function RateCard() {
  const toast = useToast();
  const settings = useSettings();
  const { data, loading, error } = useFetch<RateCardData>("/admin/rate-card", {
    cache: false,
  });
  const sheet = useRef<HTMLDivElement>(null);
  const [showExtras, setShowExtras] = useState(true);
  const [capturing, setCapturing] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  const cur = data?.currency ?? settings.base_currency ?? "USD";
  const brand = data?.site_name ?? settings.site_name ?? "Padisite";
  const logo = settings.logo_path ?? settings.logo_dark_path ?? null;

  function print() {
    const previous = document.title;
    document.title = `${brand} rate card`;
    const restore = () => {
      document.title = previous;
      window.removeEventListener("afterprint", restore);
    };
    window.addEventListener("afterprint", restore);
    window.print();
  }

  async function downloadPdf() {
    if (!sheet.current) return;
    setPdfBusy(true);
    try {
      await downloadElementAsPdf(
        sheet.current,
        `rate-card-${new Date().toISOString().slice(0, 10)}.pdf`,
      );
      toast("success", "PDF saved to your downloads.");
    } catch (e) {
      toast(
        "error",
        e instanceof Error ? e.message : "Could not create the PDF.",
      );
    } finally {
      setPdfBusy(false);
    }
  }

  async function screenshot() {
    if (!sheet.current) return;
    setCapturing(true);
    try {
      await downloadElementAsPng(
        sheet.current,
        `rate-card-${new Date().toISOString().slice(0, 10)}.png`,
      );
      toast("success", "Screenshot saved to your downloads.");
    } catch (e) {
      toast(
        "error",
        e instanceof Error ? e.message : "Could not take the screenshot.",
      );
    } finally {
      setCapturing(false);
    }
  }

  // The .com price and the entry hosting plan (first active plan) are added to each category average.
  const comPrice =
    data?.domains.find((d) => d.tld.replace(/^\./, "").toLowerCase() === "com")
      ?.price ?? null;
  const entryHosting = data?.hosting[0] ?? null;
  const hostingPrice = entryHosting?.price ?? null;
  const gd = data?.general_discount;
  const hasStoreDiscount = !!gd && gd.value > 0;

  return (
    <div className="space-y-5">
      <div className="print:hidden">
        <PageTitle
          sub="A shareable price sheet built from your published styles, hosting plans and domain prices. Browse the styles themselves on the store."
          actions={
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                onClick={screenshot}
                loading={capturing}
                disabled={!data}
              >
                <IconCamera size={16} /> Screenshot
              </Button>
              <Button variant="secondary" onClick={print} disabled={!data}>
                <IconPrinter size={16} /> Print
              </Button>
              <Button onClick={downloadPdf} loading={pdfBusy} disabled={!data}>
                <IconPrinter size={16} /> Download PDF
              </Button>
            </div>
          }
        >
          Rate card
        </PageTitle>
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1">
          <Check
            checked={showExtras}
            onChange={setShowExtras}
            label="Show hosting plans and domain prices"
          />
        </div>
      </div>

      {loading && !data ? (
        <Skeleton className="h-[600px]" />
      ) : error ? (
        <Alert>{error.message}</Alert>
      ) : !data ? null : (
        <div
          ref={sheet}
          className="rate-sheet mx-auto w-full max-w-[880px] space-y-7 rounded-xl border border-line/70 p-6 shadow-card sm:p-10"
        >
          {/* Header */}
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
            <div className="flex items-center gap-3">
              {logo && <img src={logo} alt="" className="h-10 w-auto" />}
              <div>
                <p className="font-display text-xl font-extrabold leading-tight">
                  {brand}
                </p>
                <p className="text-xs text-mute">{STORE_URL}</p>
              </div>
            </div>
            <div className="text-right">
              <h1 className="font-display text-3xl font-extrabold leading-none text-brand-dark">
                Rate card
              </h1>
              <p className="mt-1.5 text-xs text-mute">
                Style prices · {cur} · Updated {fmtDate(data.generated_at)}
              </p>
            </div>
          </header>

          {/* Notice */}
          <p className="rounded-lg border border-signal bg-signal px-3 py-2 text-xs leading-snug text-[#12201F]">
            <b>Please note:</b> these prices are for the styles available at{" "}
            {STORE_URL}. For a custom website built from scratch, go to{" "}
            <b>{STORE_URL}</b> for a custom quote, as pricing may differ.
          </p>

          {data.overall.count === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-sm text-mute">
              No published styles with a price yet. Publish a style and it will
              appear here.
            </p>
          ) : (
            <>
              {/* Category averages */}
              <section className="break-inside-avoid">
                <H>Average price by category</H>
                <div className="overflow-hidden rounded-xl border border-line">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="bg-brand-soft text-[11px] font-bold uppercase tracking-wide text-brand-dark">
                        <th className="px-4 py-2.5">Category</th>
                        <th className="px-3 py-2.5 text-right">Average</th>
                        <th className="px-3 py-2.5 text-right">
                          Domain (.com)
                        </th>
                        <th className="px-3 py-2.5 text-right">Hosting</th>
                        <th className="px-4 py-2.5 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.categories.map((c) => (
                        <tr
                          key={c.category_id ?? "none"}
                          className="border-t border-line align-middle"
                        >
                          <td className="px-4 py-3 font-semibold">{c.name}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                            {money(c.avg_price, cur)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-mute">
                            {comPrice == null ? "—" : money(comPrice, cur)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-mute">
                            {hostingPrice == null
                              ? "—"
                              : money(hostingPrice, cur)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-display font-extrabold tabular-nums">
                            {money(
                              c.avg_price +
                                (comPrice ?? 0) +
                                (hostingPrice ?? 0),
                              cur,
                            )}
                          </td>
                        </tr>
                      ))}
                      <tr className="border-t border-line align-middle">
                        <td className="px-4 py-3 font-semibold">Others</td>
                        <td
                          colSpan={4}
                          className="px-4 py-3 text-right text-sm font-semibold text-brand-dark"
                        >
                          Visit {STORE_URL} for a custom quote
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-xs text-mute">
                  Averages are taken across the styles in each category, using
                  the price a customer pays today
                  {hasStoreDiscount ? " (current discounts included)" : ""}.
                  Total = average + .com domain
                  {entryHosting
                    ? ` + ${entryHosting.name} hosting (${period(entryHosting.period_days)})`
                    : ""}
                  .
                </p>
              </section>

              {/* Hosting + domains */}
              {showExtras &&
                (data.hosting.length > 0 || data.domains.length > 0) && (
                  <section className="space-y-5">
                    {data.hosting.length > 0 && (
                      <div className="break-inside-avoid">
                        <H>Hosting plans</H>
                        <div className="overflow-hidden rounded-xl border border-line">
                          <table className="w-full border-collapse text-left text-sm">
                            <thead>
                              <tr className="bg-brand-soft text-[11px] font-bold uppercase tracking-wide text-brand-dark">
                                <th className="px-4 py-2.5">Plan</th>
                                <th className="px-3 py-2.5">Billing period</th>
                                <th className="px-4 py-2.5 text-right">
                                  Price
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {data.hosting.map((h) => (
                                <tr
                                  key={h.id}
                                  className="border-t border-line align-top"
                                >
                                  <td className="px-4 py-3">
                                    <p className="font-semibold">{h.name}</p>
                                    {h.description && (
                                      <p className="text-xs text-mute">
                                        {h.description}
                                      </p>
                                    )}
                                    {h.features.length > 0 && (
                                      <ul className="mt-1.5 grid gap-x-4 gap-y-0.5 text-xs sm:grid-cols-2">
                                        {h.features.map((f, i) => (
                                          <li key={i} className="flex gap-2">
                                            <span
                                              aria-hidden
                                              className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand"
                                            />
                                            {f}
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-3 text-mute">
                                    {period(h.period_days)}
                                  </td>
                                  <td className="whitespace-nowrap px-4 py-3 text-right font-display font-extrabold tabular-nums">
                                    {money(h.price, cur)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                    {data.domains.length > 0 && (
                      <div className="break-inside-avoid">
                        <H>Domain registration · per year</H>
                        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {data.domains.map((d) => (
                            <li
                              key={d.id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-sm"
                            >
                              <span className="font-semibold">{d.tld}</span>
                              <span className="tabular-nums text-mute">
                                {money(d.price, cur)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                )}

              {/* Terms */}
              <section className="break-inside-avoid">
                <H>How pricing works</H>
                <ul className="space-y-1.5 text-xs leading-relaxed text-mute">
                  <li className="flex gap-2">
                    <span
                      aria-hidden
                      className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand"
                    />
                    Each style price is a one-time development fee for building
                    and customising that style.
                  </li>
                  <li className="flex gap-2">
                    <span
                      aria-hidden
                      className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand"
                    />
                    Hosting and domain registration are separate, are listed
                    above, and are renewed at the period shown.
                  </li>
                  <li className="flex gap-2">
                    <span
                      aria-hidden
                      className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand"
                    />
                    Prices are in {cur} and already include any discount running
                    today; they can change without notice.
                  </li>
                  <li className="flex gap-2">
                    <span
                      aria-hidden
                      className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand"
                    />
                    Custom websites built from scratch are not covered by this
                    rate card. Go to {STORE_URL} for a custom quote.
                  </li>
                </ul>
              </section>

              <footer className="border-t border-line pt-4 text-center text-xs text-mute">
                {STORE_URL} · Prices as of {fmtDate(data.generated_at)}
              </footer>
            </>
          )}
        </div>
      )}
    </div>
  );
}
