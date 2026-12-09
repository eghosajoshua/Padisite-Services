/**
 * Public hosting plans and purchase.
 */
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../../api/client";
import { useCart } from "../../context/CartContext";
import { useFetch } from "../../hooks/useFetch";
import { Alert, Button, Card, EmptyState, Skeleton } from "../../components/ui";
import { money } from "../../lib/format";
import {
  ManagedServiceBanner,
  ManagedSteps,
} from "../../components/ManagedService";
import { IconCart, IconCheck, IconServer } from "../../components/icons";

export default function Hosting() {
  const { data, loading, error } = useFetch<{ items: any[] }>("/hosting-plans");
  const cart = useCart();
  const nav = useNavigate();
  const [searchParams] = useSearchParams();
  const editKey = searchParams.get("edit");
  const editing = cart.items.find((item) => item.key === editKey);
  const [selectedId, setSelectedId] = useState("");
  const [quote, setQuote] = useState<any>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  useEffect(() => {
    const plans = data?.items ?? [];
    if (!plans.length) return;
    const preferred =
      editing?.kind === "hosting" ? editing.hostingPlanId : null;
    setSelectedId(
      String(
        plans.some((plan) => plan.id === preferred) ? preferred : plans[0].id,
      ),
    );
  }, [data, editing?.key]);

  useEffect(() => {
    if (!selectedId) {
      setQuote(null);
      return;
    }
    let live = true;
    api("/checkout/quote", {
      method: "POST",
      body: { items: [{ hostingPlanId: Number(selectedId) }] },
    })
      .then((result) => {
        if (live) {
          setQuote(result.quote);
          setQuoteError(null);
        }
      })
      .catch((cause: ApiError) => {
        if (live) {
          setQuote(null);
          setQuoteError(cause.message);
        }
      });
    return () => {
      live = false;
    };
  }, [selectedId]);

  const selected = data?.items.find((plan) => String(plan.id) === selectedId);
  const addToCart = () => {
    if (!selected) return;
    cart.add(
      {
        kind: "hosting",
        hostingPlanId: selected.id,
        name: `Hosting: ${selected.name}`,
        thumbnail: null,
      },
      editing?.kind === "hosting" ? (editKey ?? undefined) : undefined,
    );
  };

  if (loading)
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-10">
        <Skeleton className="h-8 w-64 shrink-0" />
        <Skeleton className="h-64" />
      </div>
    );
  if (error)
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <Alert>{error.message}</Alert>
      </div>
    );
  if (!data?.items.length)
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <EmptyState
          title="No hosting plans available"
          body="Please contact us for hosting options."
          action={
            <Link to="/">
              <Button>Home</Button>
            </Link>
          }
        />
      </div>
    );

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:py-12">
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold sm:text-4xl">Web hosting</h1>
        </div>
      </div>

      <div className="mt-5">
        <ManagedServiceBanner kind="hosting" />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8">
        <section aria-label="Choose a hosting plan">
          <h2 className="mb-3 text-lg font-bold">Choose your plan</h2>
          <div
            role="radiogroup"
            className="overflow-hidden rounded-xl border border-line/70 bg-surface shadow-card"
          >
            {data.items.map((plan) => {
              const on = String(plan.id) === selectedId;
              return (
                <label
                  key={plan.id}
                  className={`relative flex cursor-pointer items-center gap-4 border-b border-line/60 px-4 py-3.5 transition-colors last:border-b-0 sm:px-5 ${on ? "bg-brand-soft" : "hover:bg-paper"}`}
                >
                  {on && (
                    <span
                      aria-hidden
                      className="absolute inset-y-0 left-0 w-1 bg-brand"
                    />
                  )}
                  <input
                    type="radio"
                    name="plan"
                    className="sr-only"
                    checked={on}
                    onChange={() => setSelectedId(String(plan.id))}
                  />
                  <span
                    aria-hidden
                    className={`grid h-5 w-5 shrink-0 place-items-center rounded-full ${on ? "bg-brand text-white" : "border-2 border-line"}`}
                  >
                    {on && <IconCheck size={12} />}
                  </span>
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
                    <IconServer size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-display text-base font-extrabold leading-tight">
                      {plan.name}
                    </span>
                    <span className="text-xs text-mute">
                      Managed by Padisite
                    </span>
                  </span>
                  <span className="shrink-0 font-display text-sm font-bold sm:text-base">
                    {money(plan.price, quote?.currency ?? "USD")}
                  </span>
                </label>
              );
            })}
          </div>
        </section>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          <Card className="space-y-5 !p-5 sm:!p-6">
            <h2 className="text-lg font-bold">Your order</h2>
            {quoteError && <Alert>{quoteError}</Alert>}
            {quote ? (
              <div className="rounded-xl border border-line/70 bg-paper/60 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-mute">
                  Selected
                </p>
                <p className="mt-0.5 font-display text-base font-bold">
                  {quote.lines[0].hosting.name}
                </p>
                <div className="mt-3 flex items-baseline justify-between border-t border-line pt-3">
                  <span className="text-sm text-mute">Total</span>
                  <span className="font-display text-xl font-extrabold">
                    {money(quote.total, quote.currency)}
                  </span>
                </div>
              </div>
            ) : (
              <Skeleton className="h-28" />
            )}
            <div className="flex flex-col gap-2">
              <Button
                className="w-full !min-h-[52px] text-base"
                disabled={!quote}
                onClick={() => {
                  addToCart();
                  nav("/checkout");
                }}
              >
                Place order
              </Button>
              <Button
                variant="secondary"
                className="w-full"
                disabled={!quote}
                onClick={() => {
                  addToCart();
                  nav("/cart");
                }}
              >
                <IconCart size={16} />{" "}
                {editing?.kind === "hosting" ? "Update cart" : "Add to cart"}
              </Button>
            </div>
            <p className="text-center text-xs leading-5 text-mute">
              Provided through a third‑party hosting provider and managed by us.
              You deal only with Padisite.
            </p>
          </Card>
        </aside>
      </div>

      <section className="mt-12">
        <h2 className="mb-4 text-xl font-bold">What happens after you order</h2>
        <ManagedSteps kind="hosting" />
      </section>
    </div>
  );
}
