/**
 * Shopping cart page.
 */
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { IconEdit, IconLock, IconTrash } from "../../components/icons";
import { useCart } from "../../context/CartContext";
import { useCartQuote } from "../../hooks/useCartQuote";
import {
  Alert,
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  Skeleton,
} from "../../components/ui";
import { QuoteLine, Totals } from "../../components/QuoteLines";
import { Thumb } from "../../components/WebsiteCard";
import { money } from "../../lib/format";

const KIND_LABEL: Record<string, string> = {
  website: "Website",
  domain: "Domain",
  hosting: "Hosting",
};

export default function Cart() {
  const cart = useCart();
  const nav = useNavigate();
  // Discount codes are applied at checkout, so the cart is always priced without one.
  const { quote, error, badKeys, loading } = useCartQuote(cart.items, "");
  const [confirmClear, setConfirmClear] = useState(false);
  const blocked = Object.keys(badKeys).length > 0 || !!error;

  if (!cart.items.length)
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <EmptyState
          title="Your cart is empty"
          body="Browse websites, domains, or hosting and add something to your cart."
          action={
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
              <Link to="/">
                <Button>Home</Button>
              </Link>
              <Link to="/domains">
                <Button variant="secondary">Browse domains</Button>
              </Link>
              <Link to="/hosting">
                <Button variant="secondary">Browse hosting</Button>
              </Link>
            </div>
          }
        />
      </div>
    );

  return (
    <div className="mx-auto w-full max-w-6xl overflow-x-clip px-4 py-6 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold sm:text-3xl">
            Your cart{" "}
            <span className="ml-1 align-middle rounded-full bg-brand-soft px-2.5 py-1 text-sm font-bold text-brand-dark">
              {cart.items.length} {cart.items.length === 1 ? "item" : "items"}
            </span>
          </h1>
        </div>
        <Button
          variant="dangerSoft"
          onClick={() => setConfirmClear(true)}
          aria-label="Clear all items from cart"
        >
          <IconTrash size={16} /> Clear all
        </Button>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4">
          {cart.items.map((it) => {
            const detailPath =
              it.kind === "domain"
                ? "/domains"
                : it.kind === "hosting"
                  ? "/hosting"
                  : it.categorySlug
                    ? `/${it.categorySlug}/${it.slug}`
                    : `/uncathegorized/${it.slug}`;
            const line = quote?.lines.find(
              (_: any, i: number) => cart.items[i]?.key === it.key,
            );
            return (
              <article
                key={it.key}
                className={`overflow-hidden rounded-xl border bg-surface shadow-card ${badKeys[it.key] ? "border-red-300" : "border-line/60"}`}
              >
                <div className="flex gap-4 p-4 sm:p-5">
                  <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl border border-line sm:h-24 sm:w-36">
                    <Thumb src={it.thumbnail} name={it.name} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <span className="inline-block rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-brand-dark">
                          {KIND_LABEL[it.kind]}
                        </span>
                        <Link
                          to={detailPath}
                          className="mt-1 line-clamp-2 break-words font-display text-lg font-bold leading-snug hover:text-brand"
                        >
                          {line?.templateName ?? it.name}
                        </Link>
                      </div>
                      {line && (
                        <p className="shrink-0 font-display text-lg font-extrabold">
                          {money(line.lineTotal, quote.currency)}
                        </p>
                      )}
                    </div>
                    {badKeys[it.key] && (
                      <div className="mt-2">
                        <Alert>{badKeys[it.key]}</Alert>
                      </div>
                    )}
                  </div>
                </div>

                <div className="border-t border-line/60 bg-paper/60 px-4 py-3 sm:px-5">
                  {line ? (
                    <QuoteLine line={line} currency={quote.currency} />
                  ) : (
                    <Skeleton className="h-12" />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1 border-t border-line/60 px-2 py-2 sm:gap-2 sm:px-4">
                  <Link to={`${detailPath}?edit=${it.key}`}>
                    <Button
                      variant="ghost"
                      className="!min-h-[40px] !px-3 sm:!px-5"
                    >
                      <IconEdit size={16} /> Edit options
                    </Button>
                  </Link>
                  <Button
                    variant="ghost"
                    className="!min-h-[40px] !px-3 text-red-700 hover:!bg-red-50 hover:!text-red-700 sm:!px-5"
                    onClick={() => cart.remove(it.key)}
                  >
                    <IconTrash size={16} /> Remove
                  </Button>
                </div>
              </article>
            );
          })}
        </div>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          <Card className="space-y-5 !p-5 sm:!p-6">
            <h2 className="text-xl font-bold">Order summary</h2>

            <div className="border-t border-line pt-4">
              {quote ? (
                <Totals quote={quote} showSubtotal />
              ) : loading ? (
                <Skeleton className="h-24" />
              ) : null}
            </div>

            {error && !Object.keys(badKeys).length && (
              <Alert>{error.message}</Alert>
            )}

            <Button
              className="w-full !min-h-[52px] text-base"
              disabled={!quote || blocked || !!error}
              onClick={() => nav("/checkout")}
            >
              <IconLock size={16} /> Continue to checkout
            </Button>
            <p className="text-center text-xs text-mute">
              Have a discount code? You can apply it at checkout.
            </p>
            {blocked && (
              <p className="text-center text-xs text-mute">
                Remove unavailable items to continue.
              </p>
            )}
          </Card>
        </aside>
      </div>

      <ConfirmModal
        open={confirmClear}
        title="Clear your cart?"
        message={`This will remove all ${cart.items.length} ${cart.items.length === 1 ? "item" : "items"} and any applied discount code from your cart.`}
        confirmLabel="Clear all"
        variant="danger"
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => {
          cart.clear();
          setConfirmClear(false);
        }}
      />
    </div>
  );
}
