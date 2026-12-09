/**
 * Website detail page with service/hosting/domain options and add to cart.
 */
import { useEffect, useMemo, useState } from "react";
import {
  Link,
  useNavigate,
  useLocation,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { api, ApiError } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import { useCart } from "../../context/CartContext";
import {
  Alert,
  Badge,
  Button,
  Card,
  Check,
  EmptyState,
  Portal,
  Select,
  Skeleton,
} from "../../components/ui";
import { DiscountBadge, Thumb } from "../../components/WebsiteCard";
import { DepositNotice } from "../../components/DepositNotice";
import { money } from "../../lib/format";
import {
  IconCart,
  IconCheck,
  IconChevronDown,
  IconGlobe,
  IconLayout,
  IconLock,
  IconSparkle,
} from "../../components/icons";

const serviceDemoUrl = (value: string) => {
  const url = new URL(value);
  url.searchParams.set("source", "service");
  return url.toString();
};

function IncludedSection({ items }: { items: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="mt-5 rounded-xl border border-line/60 bg-surface p-5 sm:p-7">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="whats-included-panel"
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <span className="flex items-center gap-2.5 text-lg font-bold">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand shrink-0">
            <IconCheck size={18} />
          </span>
          <span className="font-display">What&rsquo;s included</span>
          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-dark">
            {items.length}
          </span>
        </span>
        <span
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line text-mute transition-transform duration-300 ${open ? "rotate-180" : ""}`}
        >
          <IconChevronDown size={18} />
        </span>
      </button>
      <div id="whats-included-panel" className="collapse-grid" data-open={open}>
        <div>
          <ul className="grid gap-x-6 gap-y-2.5 pt-4 sm:grid-cols-2">
            {items.map((f) => (
              <li
                key={f}
                className="flex items-start gap-2.5 text-sm leading-relaxed"
              >
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand text-white">
                  <IconCheck size={12} />
                </span>
                {f}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

export default function WebsiteDetail() {
  const { slug } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const [sp] = useSearchParams();
  const cart = useCart();
  const { data, error, loading } = useFetch<{ template: any }>(
    `/templates/${slug}`,
  );
  const domainPlans = useFetch<{ items: any[] }>("/domain-plans");
  const t = data?.template;

  useEffect(() => {
    if (!t) return;
    const canonicalPath = t.category_slug
      ? `/${t.category_slug}/${t.slug}`
      : `/uncathegorized/${t.slug}`;
    if (location.pathname !== canonicalPath)
      nav(
        { pathname: canonicalPath, search: location.search },
        { replace: true },
      );
  }, [
    t?.id,
    t?.category_slug,
    t?.slug,
    location.pathname,
    location.search,
    nav,
  ]);

  const editKey = sp.get("edit");
  const editing = useMemo(
    () => cart.items.find((i) => i.key === editKey),
    [cart.items, editKey],
  );
  const [hostingId, setHostingId] = useState<number | null>(null);
  const [domainPlanId, setDomainPlanId] = useState<number | null>(null);
  const [ownDomain, setOwnDomain] = useState(false);
  const [quote, setQuote] = useState<any>(null);
  const [qErr, setQErr] = useState<string | null>(null);
  const [img, setImg] = useState(0);
  const [lightbox, setLightbox] = useState(false);
  const [touchStart, setTouchStart] = useState<number | null>(null);

  useEffect(() => {
    if (!t) return;
    const current =
      editing?.kind === "website" && editing.templateId === t.id
        ? editing
        : null;
    if (current) {
      setHostingId(current.hostingPlanId);
    } else {
      setHostingId(t.hosting_plans[0]?.id ?? null);
    }
    setDomainPlanId(
      current?.domainPlanId ?? domainPlans.data?.items[0]?.id ?? null,
    );
    setOwnDomain(current?.ownDomain ?? false);
  }, [t?.id, editing?.key, domainPlans.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const sig = JSON.stringify([hostingId, domainPlanId, ownDomain]);
  useEffect(() => {
    setImg(0);
  }, [slug]);

  useEffect(() => {
    if (!lightbox) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightbox(false);
      if (event.key === "ArrowLeft") {
        setImg((current) => {
          const count = t?.images?.length ?? 0;
          return count ? (current - 1 + count) % count : 0;
        });
      }
      if (event.key === "ArrowRight") {
        setImg((current) => {
          const count = t?.images?.length ?? 0;
          return count ? (current + 1) % count : 0;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [lightbox, t?.images?.length]);

  useEffect(() => {
    if (!t) {
      setQuote(null);
      return;
    }
    let live = true;
    const h = setTimeout(
      () =>
        api("/checkout/quote", {
          method: "POST",
          body: {
            items: [
              {
                templateId: t.id,
                hostingPlanId: hostingId,
                domainPlanId: ownDomain ? null : domainPlanId,
                ownDomain,
              },
            ],
          },
        })
          .then((r) => {
            if (live) {
              setQuote(r.quote);
              setQErr(null);
            }
          })
          .catch((e: ApiError) => {
            if (live) setQErr(e.message);
          }),
      150,
    );
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [t?.id, sig]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading)
    return (
      <div className="mx-auto max-w-6xl space-y-4 px-4 py-8">
        <Skeleton className="h-8 w-64 shrink-0" />
        <Skeleton className="h-96" />
      </div>
    );
  if (error || !t)
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <EmptyState
          title="Website not found"
          body="It may have been unpublished or the link is wrong."
          action={
            <Link to="/">
              <Button>Browse styles</Button>
            </Link>
          }
        />
      </div>
    );

  const line = quote?.lines?.[0];
  const cur = quote?.currency ?? "USD";
  const item = () => ({
    kind: "website" as const,
    templateId: t.id,
    slug: t.slug,
    categorySlug: t.category_slug,
    name: t.name,
    thumbnail: t.images[0]?.path ?? null,
    hostingPlanId: hostingId,
    domainPlanId,
    ownDomain,
  });
  const addToCart = () => {
    cart.add(item(), editing?.key);
    return true;
  };
  const total = quote?.total;

  const panel = (
    <Card className="space-y-6 !p-5 sm:!p-6">
      <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-brand">
            Build this style
          </p>
          <p className="mt-1 text-sm text-mute">
            Choose what to add, then place your order.
          </p>
        </div>
        {total != null && (
          <div className="text-right">
            <p className="text-xs text-mute">Total</p>
            <p className="font-display text-2xl font-extrabold leading-none tracking-tight">
              {money(total, cur)}
            </p>
          </div>
        )}
      </div>
      {t.hosted_setup_price > 0 && (
        <div>
          <h2 className="flex flex-wrap items-center gap-2 text-sm font-bold">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-brand text-xs text-white shrink-0">
              1
            </span>
            Website development
            {t.development_price < t.development_original_price && (
              <DiscountBadge
                type={t.development_discount_type}
                value={t.development_discount_value}
                currency={cur}
              />
            )}
          </h2>
          <p className="mt-2.5 rounded-xl border border-line bg-paper/60 px-4 py-3 text-sm leading-relaxed">
            We will build and customise this website to your requirements.
            <span className="float-right text-right font-semibold">
              {t.development_price < t.development_original_price && (
                <span className="mr-2 text-xs text-mute line-through">
                  {money(t.development_original_price, cur)}
                </span>
              )}
              {money(t.hosted_setup_price, cur)}
            </span>
          </p>
        </div>
      )}

      {t.hosting_plans.length > 0 && (
        <fieldset>
          <legend className="flex items-center gap-2 text-sm font-bold">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-brand text-xs text-white shrink-0">
              2
            </span>
            Hosting{" "}
            <span className="text-xs font-medium text-mute">(optional)</span>
          </legend>
          <p className="mt-1 text-xs leading-5 text-mute">
            Provided by a third-party host and managed for you by us.
          </p>
          <div className="mt-2.5 space-y-2">
            <label
              className={`flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2 transition-colors ${hostingId == null ? "border-brand bg-brand-soft/60" : "border-line hover:border-brand/40"}`}
            >
              <input
                type="radio"
                name="hosting"
                className="h-5 w-5 accent-brand shrink-0"
                checked={hostingId == null}
                onChange={() => setHostingId(null)}
              />
              <span className="text-sm font-medium">
                No hosting, I'll host it myself
              </span>
            </label>
            {t.hosting_plans.map((h: any) => (
              <label
                key={h.id}
                className={`flex min-h-[48px] cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${hostingId === h.id ? "border-brand bg-brand-soft/60" : "border-line hover:border-brand/40"}`}
              >
                <input
                  type="radio"
                  name="hosting"
                  className="mt-1 h-5 w-5 accent-brand shrink-0"
                  checked={hostingId === h.id}
                  onChange={() => {
                    setHostingId(h.id);
                  }}
                />
                <span className="w-full text-sm">
                  <span className="flex justify-between gap-4 font-medium">
                    <span>{h.name}</span>
                    <span>+{money(h.price, cur)}</span>
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {!!domainPlans.data?.items.length && (
        <fieldset className="space-y-3">
          <legend className="flex items-center gap-2 text-sm font-bold">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-brand text-xs text-white shrink-0">
              3
            </span>
            Domain registration
          </legend>
          <p className="-mt-1 text-xs leading-5 text-mute">
            Registered with a third-party registrar and managed for you by us.
          </p>
          {!ownDomain && (
            <Select
              label="Domain extension"
              value={domainPlanId ?? ""}
              onChange={(event) => setDomainPlanId(Number(event.target.value))}
            >
              {domainPlans.data.items.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.tld} · {money(plan.price, cur)} / 1 year
                </option>
              ))}
            </Select>
          )}
          <Check
            checked={ownDomain}
            onChange={setOwnDomain}
            label="I already have a domain name"
            hint="No domain registration fee will be added. We can discuss connecting your domain after purchase."
          />
        </fieldset>
      )}

      <div
        aria-live="polite"
        className="rounded-xl border border-line bg-paper/60 p-4 text-sm"
      >
        <h3 className="mb-3 text-sm font-bold">Your selection</h3>
        {qErr ? (
          <Alert>{qErr}</Alert>
        ) : !line ? (
          <Skeleton className="h-16" />
        ) : (
          <dl className="space-y-1.5">
            {line.services.map((s: any, i: number) => (
              <div
                key={s.id ?? `${s.name}-${i}`}
                className="flex justify-between gap-3"
              >
                <dt>{s.name}</dt>
                <dd>+{money(s.price, cur)}</dd>
              </div>
            ))}
            {line.hosting && (
              <div className="flex justify-between gap-3">
                <dt>
                  {line.hosting.name}
                  {line.hosting.quantity > 1
                    ? ` × ${line.hosting.quantity}`
                    : ""}
                </dt>
                <dd>+{money(line.hosting.price, cur)}</dd>
              </div>
            )}
            {line.domain && (
              <div className="flex justify-between gap-3">
                <dt>{line.domain.name} · 1 year</dt>
                <dd>+{money(line.domain.price, cur)}</dd>
              </div>
            )}
            <div className="mt-2 flex justify-between gap-3 border-t border-line pt-2 text-base font-bold">
              <dt>Total</dt>
              <dd>{money(total, cur)}</dd>
            </div>
          </dl>
        )}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          className="flex-1"
          disabled={!line}
          onClick={() => {
            addToCart();
            nav("/checkout");
          }}
        >
          Place order
          <span aria-hidden>→</span>
        </Button>
        <Button
          variant="secondary"
          className="flex-1"
          disabled={!line}
          onClick={() => {
            addToCart();
            nav("/cart");
          }}
        >
          <IconCart size={16} />
          {editing ? "Update cart" : "Add to cart"}
        </Button>
      </div>
      <p className="flex items-center justify-center gap-1.5 text-xs text-mute">
        <IconLock size={13} /> Secure checkout · we start once your order is
        confirmed
      </p>
    </Card>
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8 lg:pb-8">
      <nav
        className="mb-5 flex flex-wrap items-center gap-1.5 text-sm text-mute"
        aria-label="Breadcrumb"
      >
        <Link to="/" className="font-medium hover:text-brand">
          Home
        </Link>
        {t.category_name && (
          <>
            <span aria-hidden>›</span>
            <Link
              to={`/?category=${t.category_slug}`}
              className="font-medium hover:text-brand"
            >
              {t.category_name}
            </Link>
          </>
        )}
        <span aria-hidden>›</span>
        <span className="font-semibold text-ink">
          {t.display_name ?? t.name}
        </span>
      </nav>
      <div className="grid gap-8 lg:grid-cols-[1fr_400px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
              {t.display_name ?? t.name}
            </h1>
            {t.is_featured && <Badge tone="brand">Featured</Badge>}
            {t.is_popular && <Badge tone="amber">Popular</Badge>}
          </div>
          <p className="mt-3 flex items-start gap-2.5 rounded-xl border border-brand-dark bg-brand-dark px-4 py-3 text-sm leading-relaxed text-white">
            <span className="mt-0.5 text-white">
              <IconSparkle size={16} />
            </span>
            <span>
              <strong className="font-semibold">This is a design style.</strong>{" "}
              <span className="text-white/85">
                We&rsquo;ll build your website to match its look and feel, using
                your own content, branding and domain.
              </span>
            </span>
          </p>
          <DepositNotice className="mt-4" />
          <div
            className="group relative mt-5 overflow-hidden rounded-xl border border-line bg-paper shadow-card"
            onTouchStart={(event) => setTouchStart(event.touches[0].clientX)}
            onTouchEnd={(event) => {
              if (touchStart === null) return;
              const distance = event.changedTouches[0].clientX - touchStart;
              if (Math.abs(distance) > 45) {
                setImg((current) =>
                  distance < 0
                    ? (current + 1) % t.images.length
                    : (current - 1 + t.images.length) % t.images.length,
                );
              }
              setTouchStart(null);
            }}
          >
            <button
              type="button"
              onClick={() => setLightbox(true)}
              className="block aspect-[16/10] w-full"
              aria-label="Open full-screen image gallery"
            >
              <Thumb
                src={t.images[img]?.path}
                name={t.display_name ?? t.name}
                fit="contain"
              />
            </button>

            {t.images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setImg((img - 1 + t.images.length) % t.images.length)
                  }
                  className="absolute left-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-line bg-surface/95 text-xl font-semibold text-ink shadow-md transition hover:scale-105 hover:bg-surface shrink-0"
                  aria-label="Previous screenshot"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => setImg((img + 1) % t.images.length)}
                  className="absolute right-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-line bg-surface/95 text-xl font-semibold text-ink shadow-md transition hover:scale-105 hover:bg-surface shrink-0"
                  aria-label="Next screenshot"
                >
                  ›
                </button>
                <span className="absolute bottom-3 right-3 rounded-full bg-black/70 px-3 py-1 text-xs font-semibold text-white backdrop-blur">
                  {img + 1} / {t.images.length}
                </span>
              </>
            )}
          </div>
          {t.images.length > 1 && (
            <div className="category-scrollbar mt-3 flex gap-2 overflow-x-auto pb-2">
              {t.images.map((im: any, i: number) => (
                <button
                  key={im.id}
                  onClick={() => setImg(i)}
                  aria-label={`Show screenshot ${i + 1}`}
                  aria-current={i === img}
                  className={`relative h-16 w-24 shrink-0 overflow-hidden rounded-lg border-2 bg-surface transition ${i === img ? "border-brand shadow-sm" : "border-transparent opacity-65 hover:opacity-100"}`}
                >
                  <img
                    src={im.path}
                    alt=""
                    className="h-full w-full object-contain"
                  />
                  {i === img && (
                    <span className="absolute inset-x-2 bottom-1 h-0.5 rounded-full bg-brand" />
                  )}
                </button>
              ))}
            </div>
          )}
          {t.demo_url && (
            <a
              href={serviceDemoUrl(t.demo_url)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-full border border-line bg-surface px-5 text-sm font-semibold shadow-sm transition-colors hover:border-brand/40 hover:bg-brand-soft"
            >
              <IconGlobe size={16} /> View live demo ↗
            </a>
          )}

          {t.description && (
            <section className="mt-8 rounded-xl border border-line/60 bg-surface p-5 sm:p-7">
              <h2 className="flex items-center gap-2.5 text-lg font-bold">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand shrink-0">
                  <IconLayout size={18} />
                </span>
                About this style
              </h2>
              <p className="mt-3 whitespace-pre-wrap text-[15px] leading-7 text-ink/85">
                {t.description}
              </p>
            </section>
          )}
          {t.whats_included.length > 0 && (
            <IncludedSection items={t.whats_included} />
          )}
        </div>
        <aside className="lg:sticky lg:top-20 lg:self-start">{panel}</aside>
      </div>

      {lightbox && (
        <Portal>
          <div
            className="fixed inset-0 z-[100] flex flex-col bg-black/90 p-3 backdrop-blur-sm sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label="Image gallery"
            onClick={() => setLightbox(false)}
          >
            <div className="flex items-center justify-between text-white">
              <span className="text-sm font-semibold">
                {img + 1} / {t.images.length}
              </span>
              <button
                type="button"
                onClick={() => setLightbox(false)}
                className="grid h-11 w-11 place-items-center rounded-full border border-white/20 text-2xl leading-none transition hover:bg-white/10 shrink-0"
                aria-label="Close image gallery"
              >
                &times;
              </button>
            </div>

            <div className="relative flex min-h-0 flex-1 items-center justify-center">
              <img
                onClick={(event) => event.stopPropagation()}
                src={t.images[img]?.path}
                alt={`${t.display_name ?? t.name} screenshot ${img + 1}`}
                className="max-h-full max-w-full object-contain shadow-2xl"
              />
              {t.images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setImg((img - 1 + t.images.length) % t.images.length);
                    }}
                    className="absolute left-0 grid h-12 w-12 place-items-center rounded-full border border-white/20 bg-black/30 text-3xl text-white backdrop-blur transition hover:bg-black/50 sm:left-2 shrink-0"
                    aria-label="Previous screenshot"
                  >
                    &#8249;
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setImg((img + 1) % t.images.length);
                    }}
                    className="absolute right-0 grid h-12 w-12 place-items-center rounded-full border border-white/20 bg-black/30 text-3xl text-white backdrop-blur transition hover:bg-black/50 sm:right-2 shrink-0"
                    aria-label="Next screenshot"
                  >
                    &#8250;
                  </button>
                </>
              )}
            </div>

            {t.images.length > 1 && (
              <div className="category-scrollbar mx-auto flex max-w-full gap-2 overflow-x-auto py-3">
                {t.images.map((im: any, i: number) => (
                  <button
                    key={im.id}
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setImg(i);
                    }}
                    aria-label={`Show screenshot ${i + 1}`}
                    aria-current={i === img}
                    className={`h-14 w-20 shrink-0 overflow-hidden rounded-md border-2 transition ${i === img ? "border-white" : "border-transparent opacity-55 hover:opacity-100"}`}
                  >
                    <img
                      src={im.path}
                      alt=""
                      className="h-full w-full object-cover object-left"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </Portal>
      )}
    </div>
  );
}
