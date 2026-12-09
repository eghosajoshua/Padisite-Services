/**
 * CMS-driven static pages (about, terms, privacy...).
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useFetch } from "../hooks/useFetch";
import { EmptyState, Skeleton } from "../components/ui";

type PageData = {
  slug?: string;
  title: string;
  body: string;
  updated_at?: string | null;
};
type Section = { id: string; num: string; heading: string; paras: string[] };

const OTHER_PAGES = [
  {
    to: "/terms",
    label: "Terms and Conditions",
    note: "The rules for using Padisite.",
  },
  {
    to: "/privacy",
    label: "Privacy Policy",
    note: "How we handle your information.",
  },
  {
    to: "/refund-policy",
    label: "Refund Policy",
    note: "Refunds and cancellations.",
  },
];

/**
 * Legal pages are stored as plain text. Blocks that start with "1. Heading" become numbered sections;
 * anything before the first one is the introduction. Text that doesn't follow that shape still reads fine.
 */
function parseBody(body: string): { intro: string[]; sections: Section[] } {
  const blocks = body
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  const intro: string[] = [];
  const sections: Section[] = [];
  for (const block of blocks) {
    const [first, ...rest] = block.split("\n");
    const m = first.match(/^(\d{1,2})[.)]\s+(.{2,90})$/);
    if (m) {
      sections.push({
        id: `s-${m[1]}`,
        num: m[1],
        heading: m[2].trim(),
        paras: rest.map((l) => l.trim()).filter(Boolean),
      });
    } else if (sections.length) {
      sections[sections.length - 1].paras.push(
        ...block
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean),
      );
    } else {
      intro.push(block.replace(/\n/g, " "));
    }
  }
  return { intro, sections };
}

function formatDate(v?: string | null) {
  if (!v) return null;
  const d = new Date(
    /[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : v.replace(" ", "T") + "Z",
  );
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function Paragraph({ text }: { text: string }) {
  if (/^([-•*])\s+/.test(text)) {
    return (
      <p className="flex gap-3">
        <span
          aria-hidden
          className="mt-[0.7em] h-1.5 w-1.5 shrink-0 rounded-full bg-brand"
        />
        <span>{text.replace(/^([-•*])\s+/, "")}</span>
      </p>
    );
  }
  return <p>{text}</p>;
}

function useActiveSection(ids: string[]) {
  const [active, setActive] = useState(ids[0] ?? "");
  useEffect(() => {
    if (!ids.length || typeof IntersectionObserver === "undefined") return;
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting);
        const first = ids.find((id) => seen.get(id));
        if (first) setActive(first);
      },
      { rootMargin: "-96px 0px -60% 0px" },
    );
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, [ids.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  return [active, setActive] as const;
}

export default function StaticPage() {
  const { slug: paramSlug } = useParams();
  const location = useLocation();
  const slug = paramSlug ?? location.pathname.replace(/^\/+|\/+$/g, "");
  const { data: page, loading, error } = useFetch<PageData>(`/pages/${slug}`);

  const parsed = useMemo(() => parseBody(page?.body ?? ""), [page?.body]);
  const ids = parsed.sections.map((s) => s.id);
  const [active, setActive] = useActiveSection(ids);

  useEffect(() => {
    if (page?.title) document.title = `${page.title} · Padisite`;
  }, [page?.title]);

  const go = (id: string) => {
    setActive(id);
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  if ((error || (!loading && !page)) && !page) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16">
        <EmptyState title="Page not found" body="This page doesn't exist." />
      </div>
    );
  }

  if (loading && !page) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-10">
        <Skeleton className="h-40 rounded-[28px]" />
        <Skeleton className="h-64 rounded-[28px]" />
      </div>
    );
  }

  if (!page) return null;

  const updated = formatDate(page.updated_at);
  const words = (page.body || "").trim().split(/\s+/).filter(Boolean).length;
  const minutes = Math.max(1, Math.round(words / 220));
  const hasBody = !!page.body?.trim();
  const others = OTHER_PAGES.filter((p) => p.to !== `/${slug}`);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
      {/* Header */}
      <header className="relative overflow-hidden rounded-xl bg-gradient-to-br from-brand to-brand-dark px-6 py-10 text-white shadow-card sm:px-10 sm:py-14">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-white/10"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-24 right-32 h-48 w-48 rounded-full bg-white/5"
        />
        <nav
          aria-label="Breadcrumb"
          className="relative text-xs font-semibold text-white/70"
        >
          <Link to="/" className="transition-colors hover:text-white">
            Home
          </Link>
          <span aria-hidden className="mx-2">
            /
          </span>
          <span className="text-white/90">{page.title}</span>
        </nav>
        <p className="relative mt-5 inline-flex rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em]">
          Legal
        </p>
        <h1 className="relative mt-3 max-w-2xl font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
          {page.title}
        </h1>
        {hasBody && (
          <p className="relative mt-3 text-sm text-white/80">
            {updated ? `Last updated ${updated} · ` : ""}
            {minutes} min read
          </p>
        )}
      </header>

      {!hasBody ? (
        <div className="mt-6 rounded-xl border border-line/60 bg-surface p-8 text-center text-sm text-mute shadow-card">
          This page has not been written yet.
        </div>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start">
          {/* Contents */}
          {parsed.sections.length > 1 && (
            <aside className="lg:sticky lg:top-24">
              <nav
                aria-label="On this page"
                className="rounded-[24px] border border-line/60 bg-surface p-3 shadow-card"
              >
                <p className="px-3 pb-2 pt-1 text-[11px] font-bold uppercase tracking-[0.14em] text-mute">
                  On this page
                </p>
                <ol className="flex gap-1 overflow-x-auto pb-1 lg:block lg:space-y-0.5 lg:overflow-visible lg:pb-0">
                  {parsed.sections.map((s) => (
                    <li key={s.id} className="shrink-0">
                      <button
                        type="button"
                        onClick={() => go(s.id)}
                        aria-current={active === s.id ? "true" : undefined}
                        className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[13px] font-semibold transition-colors ${
                          active === s.id
                            ? "bg-brand-soft text-brand"
                            : "text-mute hover:bg-paper hover:text-ink"
                        }`}
                      >
                        <span className="tabular-nums opacity-70">{s.num}</span>
                        <span className="whitespace-nowrap lg:whitespace-normal">
                          {s.heading}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </nav>
            </aside>
          )}

          {/* Content */}
          <article
            className={parsed.sections.length > 1 ? "" : "lg:col-span-2"}
          >
            {parsed.intro.length > 0 && (
              <div className="rounded-xl border border-line/60 bg-brand-soft/60 p-6 text-[15px] leading-7 sm:p-8">
                {parsed.intro.map((t, i) => (
                  <p key={i} className={i ? "mt-3" : ""}>
                    {t}
                  </p>
                ))}
              </div>
            )}

            <div
              className={parsed.intro.length ? "mt-4 space-y-4" : "space-y-4"}
            >
              {parsed.sections.map((s) => (
                <section
                  key={s.id}
                  id={s.id}
                  className="scroll-mt-24 rounded-xl border border-line/60 bg-surface p-6 shadow-card sm:p-8"
                >
                  <div className="flex items-start gap-4">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-sm font-extrabold text-white">
                      {s.num}
                    </span>
                    <h2 className="pt-1 font-display text-lg font-extrabold leading-snug tracking-tight sm:text-xl">
                      {s.heading}
                    </h2>
                  </div>
                  <div className="mt-4 space-y-3 text-[15px] leading-7 text-ink/85 sm:pl-[52px]">
                    {s.paras.map((t, i) => (
                      <Paragraph key={i} text={t} />
                    ))}
                  </div>
                </section>
              ))}
            </div>

            {/* Footer: help + related pages */}
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-line/60 bg-surface p-6 shadow-card">
                <h3 className="font-display text-base font-extrabold">
                  Questions about this page?
                </h3>
                <p className="mt-1 text-sm text-mute">
                  Reach out through the support details on our website and we'll
                  help.
                </p>
                <Link
                  to="/"
                  className="mt-3 inline-block text-sm font-bold text-brand hover:underline"
                >
                  Back to home →
                </Link>
              </div>
              {others.length > 0 && (
                <div className="rounded-xl border border-line/60 bg-surface p-6 shadow-card">
                  <h3 className="font-display text-base font-extrabold">
                    Related policies
                  </h3>
                  <ul className="mt-2 space-y-1.5">
                    {others.map((p) => (
                      <li key={p.to}>
                        <Link
                          to={p.to}
                          className="group flex items-baseline justify-between gap-3 text-sm"
                        >
                          <span className="font-semibold group-hover:text-brand">
                            {p.label}
                          </span>
                          <span className="hidden text-xs text-mute sm:block">
                            {p.note}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </article>
        </div>
      )}
    </div>
  );
}
