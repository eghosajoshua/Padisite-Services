/**
 * Cart/checkout quote lines and totals.
 */
import { money } from "../lib/format";

/** Itemised price breakdown of one server-priced cart line. */
export function QuoteLine({ line, currency }: { line: any; currency: string }) {
  return (
    <dl className="space-y-1 text-sm">
      {line.services.map((s: any, i: number) => (
        <div
          key={s.id ?? `${s.name}-${i}`}
          className="flex justify-between gap-3"
        >
          <dt className="min-w-0 break-words text-mute">{s.name}</dt>
          <dd className="shrink-0 text-right">
            {s.price < s.originalPrice && (
              <>
                <span className="mr-2 text-xs text-mute line-through">
                  {money(s.originalPrice, currency)}
                </span>
                <span className="mr-2 text-xs text-brand-dark">
                  {s.discountType === "fixed"
                    ? `${money(s.discountValue, currency)} off`
                    : `${s.discountValue}% off`}
                </span>
              </>
            )}
            +{money(s.price, currency)}
          </dd>
        </div>
      ))}
      {line.hosting && (
        <div className="flex justify-between gap-3">
          <dt className="min-w-0 break-words text-mute">
            {line.hosting.name}
            {line.hosting.quantity > 1 ? ` × ${line.hosting.quantity}` : ""}
          </dt>
          <dd className="shrink-0">+{money(line.hosting.price, currency)}</dd>
        </div>
      )}
      {line.domain && (
        <div className="flex justify-between gap-3">
          <dt className="min-w-0 break-all text-mute">{line.domain.name}</dt>
          <dd className="shrink-0">+{money(line.domain.price, currency)}</dd>
        </div>
      )}
    </dl>
  );
}

export function Totals({
  quote,
  showSubtotal = true,
}: {
  quote: any;
  showSubtotal?: boolean;
}) {
  return (
    <dl className="space-y-1.5 text-sm">
      {showSubtotal && (
        <div className="flex justify-between">
          <dt>Subtotal</dt>
          <dd>{money(quote.subtotal, quote.currency)}</dd>
        </div>
      )}
      {quote.discountTotal > 0 && (
        <div className="flex justify-between text-brand-dark">
          <dt>Coupon {quote.coupon?.code}</dt>
          <dd>−{money(quote.discountTotal, quote.currency)}</dd>
        </div>
      )}
      <div
        className={`flex justify-between pt-2 text-2xl font-bold ${
          showSubtotal ? "border-t border-line" : ""
        }`}
      >
        <dt>Total</dt>
        <dd>{money(quote.total, quote.currency)}</dd>
      </div>
    </dl>
  );
}
