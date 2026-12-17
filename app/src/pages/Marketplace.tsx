/**
 * Marketplace home: search, filters, featured websites and the custom-request entry point.
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useFetch } from "../hooks/useFetch";
import {
  EmptyState,
  Pagination,
  Button,
  Input,
  Textarea,
  Modal,
} from "../components/ui";
import {
  IconCheck,
  IconClock,
  IconDollar,
  IconLayout,
  IconLink,
  IconLock,
  IconMail,
  IconPen,
  IconPhone,
  IconSearch,
  IconSend,
  IconSparkle,
  IconUser,
} from "../components/icons";
import { api, ApiError } from "../api/client";
import { WebsiteCard, WebsiteGridSkeleton } from "../components/WebsiteCard";
import { CopyReference } from "../components/CopyReference";
import { DepositNotice } from "../components/DepositNotice";
import { randomSeed } from "../lib/randomSeed";

/** Public catalog of website-development services. */
export default function Marketplace() {
  const [sp, setSp] = useSearchParams();
  const q = sp.get("q") ?? "";
  const category = sp.get("category") ?? "";
  const sort = sp.get("sort") ?? "random";
  const page = Number(sp.get("page") ?? 1);
  const [search, setSearch] = useState(q);
  const listTopRef = useRef<HTMLDivElement>(null);
  const [customForm, setCustomForm] = useState({
    name: "",
    email: "",
    phone: "",
    projectName: "",
    projectType: "Business website",
    description: "",
    referenceUrls: "",
    budget: "",
    timeline: "",
  });
  const [customBusy, setCustomBusy] = useState(false);
  const [customResult, setCustomResult] = useState<{
    kind: "success" | "error";
    message: string;
    reference?: string;
  } | null>(null);
  const [customFields, setCustomFields] = useState<Record<string, string>>({});
  const [customOpen, setCustomOpen] = useState(false);
  const updateCustomField = (field: string, value: string) => {
    setCustomForm((current) => ({ ...current, [field]: value }));
    setCustomFields((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };
  useEffect(() => setSearch(q), [q]);

  const set = (patch: Record<string, string>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) v ? n.set(k, v) : n.delete(k);
    if (!("page" in patch)) n.delete("page");
    setSp(n);
  };
  const qs = new URLSearchParams({
    sort,
    page: String(page),
    limit: "12",
    randomSeed: String(randomSeed),
  });
  if (q) qs.set("q", q);
  if (category) qs.set("category", category);

  const cats = useFetch<{ categories: any[] }>("/categories");
  const list = useFetch<{ items: any[]; total: number; limit: number }>(
    `/templates?${qs}`,
  );
  const filtered = !!(q || category);

  const submitCustomRequest = async (event: FormEvent) => {
    event.preventDefault();
    setCustomBusy(true);
    setCustomResult(null);
    setCustomFields({});
    try {
      const result = await api<{ reference: string; message: string }>(
        "/development-requests",
        {
          method: "POST",
          body: customForm,
        },
      );
      setCustomResult({
        kind: "success",
        message: result.message,
        reference: result.reference,
      });
      setCustomOpen(false);
      setCustomForm({
        name: "",
        email: "",
        phone: "",
        projectName: "",
        projectType: "Business website",
        description: "",
        referenceUrls: "",
        budget: "",
        timeline: "",
      });
    } catch (error) {
      const apiError = error as ApiError;
      setCustomFields(apiError.fields ?? {});
      setCustomResult({ kind: "error", message: apiError.message });
      if (apiError.fields) {
        window.setTimeout(() => {
          document.querySelector<HTMLElement>(`[aria-invalid="true"]`)?.focus();
        }, 0);
      }
    } finally {
      setCustomBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
      <Link
        to="/padi-mail"
        className="group relative mb-5 flex flex-col gap-4 overflow-hidden rounded-xl bg-gradient-to-r from-[#12201F] via-brand-dark to-brand px-5 py-4 text-white shadow-lg transition-all hover:-translate-y-0.5 hover:shadow-xl sm:flex-row sm:items-center sm:justify-between sm:px-7"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute -right-10 -top-16 h-44 w-44 rounded-full bg-white/10 shrink-0"
        />
        <div className="relative flex items-center gap-4">
          <span className="relative grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-yellow-400 text-[#12201F]">
            <IconMail size={22} />
            <span
              aria-hidden
              className="absolute -right-1 -top-1 h-3.5 w-3.5 animate-pulse rounded-full border-2 border-[#12201F] bg-emerald-400"
            />
          </span>
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-yellow-300">
              New · PadiMail
            </p>
            <p className="font-display text-base font-extrabold leading-snug sm:text-lg">
              Own your customer list. Send bulk emails no ban can take away.
            </p>
          </div>
        </div>
        <span className="relative inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 self-start rounded-full bg-yellow-400 px-5 text-sm font-extrabold text-[#12201F] sm:self-auto">
          See PadiMail
          <span
            aria-hidden
            className="transition-transform group-hover:translate-x-1"
          >
            →
          </span>
        </span>
      </Link>
      <section
        className="relative overflow-hidden rounded-xl border border-line/60 bg-surface px-6 py-9 shadow-card sm:px-10 sm:py-12 lg:flex lg:items-center lg:px-14 lg:py-10"
        style={{
          backgroundImage:
            "radial-gradient(circle at 2px 2px, rgb(var(--c-accent) / 0.09) 1.5px, transparent 1.5px), repeating-linear-gradient(135deg, transparent 0 38px, rgb(var(--c-accent) / 0.025) 38px 40px)",
          backgroundSize: "18px 18px, 56px 56px",
        }}
      >
        {/* soft static backdrop */}
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-brand-soft shrink-0"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-20 right-[28%] h-40 w-40 rounded-full bg-signal/15 shrink-0"
        />

        {/* static preview card (desktop only) */}
        <div
          aria-hidden
          className="pointer-events-none absolute right-12 top-1/2 hidden w-[300px] -translate-y-1/2 lg:block xl:right-16"
        >
          <div className="rounded-[26px] border border-line/60 bg-surface p-5 shadow-lg">
            <div className="flex items-center justify-between">
              <div className="h-3 w-24 rounded-full bg-ink/80 shrink-0" />
              <div className="h-6 w-16 rounded-full bg-brand-soft shrink-0" />
            </div>
            <div className="mt-5 flex h-28 items-end gap-1.5">
              {[38, 55, 48, 72, 88, 62, 70, 46, 84, 100].map((h, i) => (
                <div
                  key={i}
                  className="relative h-full flex-1 rounded-full bg-brand-soft"
                >
                  <div
                    className="absolute inset-x-0 bottom-0 rounded-full bg-brand"
                    style={{ height: `${h}%` }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-between">
              <div className="h-2.5 w-14 rounded-full bg-line shrink-0" />
              <div className="h-2.5 w-10 rounded-full bg-line shrink-0" />
            </div>
          </div>
          <span className="absolute -bottom-4 -left-5 grid h-12 w-12 place-items-center rounded-full border-4 border-surface bg-brand text-white shadow-sm shrink-0">
            <IconCheck size={20} />
          </span>
        </div>

        <div className="relative lg:max-w-[56%]">
          <h1 className="text-balance text-4xl font-extrabold leading-[1.04] tracking-[-0.035em] sm:text-5xl lg:text-[3.4rem]">
            Let&rsquo;s build you
            <span className="block bg-gradient-to-r from-brand via-[#1fa396] to-[#3cc4a8] bg-clip-text pb-1 text-transparent">
              a website that fits your business.
            </span>
          </h1>
          <form
            className="mt-7 flex w-full max-w-xl flex-nowrap items-center gap-2 rounded-full border border-line bg-surface p-1.5 shadow-md"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              set({ q: search.trim() });
              requestAnimationFrame(() =>
                listTopRef.current?.scrollIntoView({
                  behavior: "smooth",
                  block: "start",
                }),
              );
            }}
          >
            <div className="w-28 shrink-0 sm:w-32">
              <label htmlFor="marketplace-sort" className="sr-only">
                Sort by
              </label>
              <select
                id="marketplace-sort"
                aria-label="Sort by"
                value={sort}
                onChange={(e) =>
                  set({
                    sort: e.target.value === "random" ? "" : e.target.value,
                  })
                }
                className="min-h-[46px] w-full rounded-full border border-transparent bg-paper px-3 text-sm font-medium"
              >
                <option value="random">Default</option>
                <option value="newest">Newest</option>
                <option value="popular">Most popular</option>
                <option value="price_asc">Price: low to high</option>
                <option value="price_desc">Price: high to low</option>
              </select>
            </div>
            <input
              aria-label="Search styles"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search styles"
              className="min-h-[46px] min-w-0 flex-1 rounded-full border border-transparent bg-transparent px-3 text-base placeholder:text-mute/60 sm:text-sm"
            />
            <Button type="submit" variant="secondary" className="shrink-0 px-5">
              <IconSearch size={16} />
              <span className="hidden sm:inline">Search</span>
            </Button>
          </form>
          <button
            type="button"
            onClick={() => setCustomOpen(true)}
            className="group mt-5 inline-flex items-center gap-2.5 rounded-full border border-signal bg-yellow-400 py-1.5 pl-1.5 pr-4 text-sm font-bold text-[#12201F]  transition-all hover:-translate-y-0.5 hover:border-signal  hover:shadow-[0_10px_24px_-10px_rgba(251,220,128,0.65)]"
          >
            <span className="grid h-8 w-8 place-items-center rounded-full bg-brand text-white shrink-0">
              <IconSend size={15} />
            </span>
            Need something unique? Request a custom website
            <span
              aria-hidden
              className="text-[#12201F] transition-transform group-hover:translate-x-1"
            >
              →
            </span>
          </button>
        </div>
      </section>

      <DepositNotice className="mt-5" />

      {customOpen && (
        <Modal
          title=""
          onClose={() => !customResult && setCustomOpen(false)}
          wide
        >
          <div className="relative -mx-5 -mt-14 mb-6 overflow-hidden bg-gradient-to-br from-brand to-brand-dark px-5 pb-7 pt-10 text-white sm:px-8">
            <div
              aria-hidden
              className="pointer-events-none absolute -right-10 -top-16 h-52 w-52 rounded-full bg-white/10 shrink-0"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -bottom-20 right-24 h-40 w-40 rounded-full bg-white/5 shrink-0"
            />
            <p className="relative inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em]">
              <IconSparkle size={13} /> Custom website
            </p>
            <h2 className="relative mt-3 max-w-lg font-display text-2xl font-extrabold leading-tight tracking-tight sm:text-[1.9rem]">
              Tell us what you want to build
            </h2>
            <p className="relative mt-2 max-w-md text-sm leading-6 text-white/80">
              We review your details, send a personal quote, then share a secure
              payment link.
            </p>
            <ol className="relative mt-6 grid gap-3 sm:grid-cols-3">
              {[
                [IconLayout, "Describe", "your project"],
                [IconMail, "Get a quote", "within a day or two"],
                [IconLock, "Pay securely", "and we start building"],
              ].map(([Ico, t, d]: any, i) => (
                <li key={t} className="flex items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/15 ring-1 ring-inset ring-white/20">
                    <Ico size={17} />
                  </span>
                  <span className="text-xs leading-tight">
                    <span className="block text-[13px] font-bold">
                      {i + 1}. {t}
                    </span>
                    <span className="text-white/70">{d}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>

          <form className="space-y-5" onSubmit={submitCustomRequest}>
            <fieldset className="rounded-xl border border-line bg-paper/50 p-4 sm:p-5">
              <legend className="sr-only">About you</legend>
              <div className="mb-4 flex items-center gap-3">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand shrink-0">
                  <IconUser size={17} />
                </span>
                <div>
                  <h3 className="font-display text-base font-bold leading-tight">
                    About you
                  </h3>
                  <p className="text-xs text-mute">
                    So we know where to send your quote.
                  </p>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Your name"
                  icon={<IconUser size={16} />}
                  required
                  maxLength={100}
                  autoComplete="name"
                  error={customFields.name}
                  value={customForm.name}
                  onChange={(event) =>
                    updateCustomField("name", event.target.value)
                  }
                />
                <Input
                  label="Email address"
                  icon={<IconMail size={16} />}
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                  error={customFields.email}
                  value={customForm.email}
                  onChange={(event) =>
                    updateCustomField("email", event.target.value)
                  }
                />
                <Input
                  className="sm:col-span-2"
                  label="Phone / WhatsApp (optional)"
                  icon={<IconPhone size={16} />}
                  maxLength={30}
                  autoComplete="tel"
                  value={customForm.phone}
                  onChange={(event) =>
                    setCustomForm({ ...customForm, phone: event.target.value })
                  }
                />
              </div>
            </fieldset>

            <fieldset className="rounded-xl border border-line bg-paper/50 p-4 sm:p-5">
              <legend className="sr-only">Your project</legend>
              <div className="mb-4 flex items-center gap-3">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand shrink-0">
                  <IconLayout size={17} />
                </span>
                <div>
                  <h3 className="font-display text-base font-bold leading-tight">
                    Your project
                  </h3>
                  <p className="text-xs text-mute">
                    The more detail, the more accurate the quote.
                  </p>
                </div>
              </div>
              <div className="space-y-4">
                <Input
                  label="Project name"
                  icon={<IconPen size={16} />}
                  required
                  maxLength={150}
                  error={customFields.projectName}
                  value={customForm.projectName}
                  onChange={(event) =>
                    updateCustomField("projectName", event.target.value)
                  }
                />
                <div role="radiogroup" aria-label="Project type">
                  <p className="mb-1.5 text-sm font-semibold">Project type</p>
                  <div className="flex flex-wrap gap-2">
                    {[
                      "Business website",
                      "E-commerce website",
                      "Portfolio website",
                      "Booking website",
                      "Marketplace / platform",
                      "Redesign",
                      "Other",
                    ].map((t) => {
                      const on = customForm.projectType === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() =>
                            setCustomForm({ ...customForm, projectType: t })
                          }
                          className={`min-h-[38px] rounded-full border px-3.5 text-[13px] font-semibold transition-colors ${on ? "border-brand bg-brand text-white" : "border-line bg-surface hover:border-brand/40 hover:bg-brand-soft"}`}
                        >
                          {t}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Budget in USD (optional)"
                    icon={<IconDollar size={16} />}
                    type="text"
                    inputMode="decimal"
                    placeholder="e.g. 500"
                    maxLength={100}
                    value={customForm.budget}
                    onChange={(event) =>
                      setCustomForm({
                        ...customForm,
                        budget: event.target.value,
                      })
                    }
                  />
                  <Input
                    label="Timeline (optional)"
                    icon={<IconClock size={16} />}
                    placeholder="e.g. 3 weeks"
                    maxLength={100}
                    value={customForm.timeline}
                    onChange={(event) =>
                      setCustomForm({
                        ...customForm,
                        timeline: event.target.value,
                      })
                    }
                  />
                </div>
                <Input
                  label="Reference website URLs (optional)"
                  icon={<IconLink size={16} />}
                  placeholder="Sites you like, separated by commas"
                  maxLength={2000}
                  value={customForm.referenceUrls}
                  onChange={(event) =>
                    setCustomForm({
                      ...customForm,
                      referenceUrls: event.target.value,
                    })
                  }
                />
                <Textarea
                  label="Describe the website you need"
                  rows={5}
                  maxLength={6000}
                  placeholder="Pages, features, the style you want (or the name of one you like), who it's for…"
                  error={customFields.description}
                  hint={`${customForm.description.length}/6000`}
                  value={customForm.description}
                  onChange={(event) =>
                    updateCustomField("description", event.target.value)
                  }
                />
              </div>
            </fieldset>

            <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
              <p className="inline-flex items-center gap-1.5 text-xs text-mute">
                <IconLock size={14} /> Your details are only used to prepare
                your quote.
              </p>
              <Button
                type="submit"
                className="w-full sm:w-auto"
                loading={customBusy}
                disabled={
                  !customForm.name.trim() ||
                  !customForm.email.trim() ||
                  !customForm.projectName.trim()
                }
              >
                <IconSend size={16} />
                Request a custom quote
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {customResult && (
        <Modal title="" onClose={() => setCustomResult(null)}>
          <div
            className="space-y-4 text-center"
            role="status"
            aria-live="polite"
          >
            <div
              className={`mx-auto grid h-14 w-14 place-items-center rounded-full ${
                customResult.kind === "success"
                  ? "bg-emerald-500/15 text-emerald-600"
                  : "bg-red-500/15 text-red-600"
              }`}
            >
              {customResult.kind === "success" ? (
                <IconCheck size={28} />
              ) : (
                <span className="text-2xl font-extrabold leading-none">!</span>
              )}
            </div>
            <h3 className="font-display text-xl font-extrabold">
              {customResult.kind === "success"
                ? "Request sent"
                : "Something went wrong"}
            </h3>
            <p className="text-sm text-mute">{customResult.message}</p>
            {customResult.reference && (
              <p className="rounded-xl bg-paper px-3 py-2 text-sm">
                Reference:{" "}
                <CopyReference
                  reference={customResult.reference}
                  className="font-mono font-bold"
                />
              </p>
            )}
            <Button className="w-full" onClick={() => setCustomResult(null)}>
              {customResult.kind === "success" ? "Done" : "Back to the form"}
            </Button>
          </div>
        </Modal>
      )}

      <div
        ref={listTopRef}
        className="mt-9 flex scroll-mt-24 flex-wrap items-end justify-between gap-x-6 gap-y-2"
      >
        <div>
          <h2 className="font-display text-xl font-extrabold tracking-tight sm:text-2xl">
            Browse website styles
          </h2>
          <p className="mt-0.5 text-sm text-mute">
            Pick a look you like and we&rsquo;ll design your site to match it.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCustomOpen(true)}
          className="group hidden items-center gap-1.5 text-sm font-semibold text-brand transition-colors hover:text-brand-dark sm:inline-flex"
        >
          Or start a fully custom build
          <span
            aria-hidden
            className="transition-transform group-hover:translate-x-1"
          >
            →
          </span>
        </button>
      </div>

      {!!cats.data?.categories.length && (
        <div
          className="category-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-2 [mask-image:linear-gradient(to_right,transparent,#000_16px,#000_calc(100%-32px),transparent)] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0 sm:[mask-image:none]"
          role="tablist"
          aria-label="Style categories"
        >
          {[
            { slug: "", name: "All styles", template_count: null },
            ...cats.data.categories,
          ].map((c: any) => {
            const on = category === c.slug;
            return (
              <button
                key={c.slug}
                role="tab"
                aria-selected={on}
                onClick={() => set({ category: c.slug })}
                className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-[13px] font-semibold transition-colors duration-150 ${on ? "border-brand bg-brand text-white" : "border-line bg-surface text-ink/80 hover:border-brand/40 hover:bg-brand-soft hover:text-brand"}`}
              >
                {c.name}
              </button>
            );
          })}
          {filtered && (
            <button
              type="button"
              onClick={() => setSp(new URLSearchParams())}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-full px-3 text-[13px] font-semibold text-red-700 hover:bg-red-50"
            >
              ✕ Clear
            </button>
          )}
        </div>
      )}

      <div className="mt-5" aria-live="polite">
        {list.loading && !list.data ? (
          <WebsiteGridSkeleton />
        ) : list.error ? (
          <EmptyState
            title="Couldn't load websites"
            body={list.error.message}
            action={<Button onClick={list.reload}>Try again</Button>}
          />
        ) : !list.data?.items.length ? (
          filtered ? (
            <EmptyState
              title="No websites match your filters"
              body="Try a different search or category."
              action={
                <Button onClick={() => setSp(new URLSearchParams())}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="No websites published yet"
              body="New websites will appear here as soon as they are published."
            />
          )
        ) : (
          <>
            <div
              className={`grid grid-cols-1 gap-y-14 lg:grid-cols-2 lg:gap-12 ${list.loading ? "opacity-60" : ""}`}
            >
              {list.data.items.map((t, index, items) => {
                const desktopLastRow = items.length - (items.length % 2 || 2);
                return (
                  <div key={t.id} className="relative">
                    <WebsiteCard website={t} />
                    {index < items.length - 1 && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -bottom-[29px] left-0 right-0 h-0.5 rounded-full bg-gray-400/70 lg:hidden"
                      />
                    )}
                    {index < desktopLastRow && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -bottom-[25px] left-0 right-0 hidden h-0.5 rounded-full bg-gray-400/70 lg:block"
                      />
                    )}
                    {index % 2 === 0 && index + 1 < items.length && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -right-[25px] top-0 hidden h-full w-0.5 rounded-full bg-gray-400/70 lg:block"
                      />
                    )}
                  </div>
                );
              })}
            </div>
            <Pagination
              page={page}
              total={list.data.total}
              limit={list.data.limit}
              onPage={(p) => {
                set({ page: String(p) });
                requestAnimationFrame(() =>
                  listTopRef.current?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  }),
                );
              }}
            />
          </>
        )}
      </div>
      <section className="relative mt-12 overflow-hidden rounded-xl bg-gradient-to-br from-brand to-brand-dark px-6 py-9 text-white sm:px-10 sm:py-10">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full bg-white/10 shrink-0"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-24 right-40 hidden h-48 w-48 rounded-full bg-white/5 sm:block shrink-0"
        />
        <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-4">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-white/15 ring-1 ring-inset ring-white/20">
              <IconPen size={22} />
            </span>
            <div>
              <h2 className="font-display text-2xl font-extrabold leading-tight tracking-tight sm:text-[1.7rem]">
                Want a completely different look?
              </h2>
              <p className="mt-1.5 max-w-lg text-sm leading-6 text-white/80">
                Pick any style above and we&rsquo;ll design your site to match,
                or tell us what you have in mind and we&rsquo;ll create
                something entirely new. You&rsquo;ll get a personal quote.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCustomOpen(true)}
            className="group inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-full bg-white px-6 text-sm font-bold text-[#0A524C] shadow-sm transition-colors hover:bg-white/90"
          >
            <IconSend size={16} />
            Request a custom website
            <span
              aria-hidden
              className="transition-transform group-hover:translate-x-1"
            >
              →
            </span>
          </button>
        </div>
      </section>
    </div>
  );
}
