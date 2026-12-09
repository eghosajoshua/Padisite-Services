/**
 * Order summary and items cards shared by the customer order page and the guest order-access page.
 */
import { Badge, Card } from "./ui";
import { Thumb } from "./WebsiteCard";
import { money, fmtDateTime, label } from "../lib/format";

export function OrderItems({ order }: { order: any }) {
  if (order.invoice) {
    return (
      <Card>
        <h2 className="font-semibold">Invoice</h2>
        <p className="mt-1 text-sm">{order.invoice.description}</p>
        {order.invoice.template_name && (
          <p className="mt-2 text-sm text-mute">
            Website: {order.invoice.template_name}
          </p>
        )}
        {order.invoice.service_name && (
          <p className="mt-1 text-sm text-mute">
            Service: {order.invoice.service_name}
          </p>
        )}
        {order.invoice.hosting_name && (
          <p className="mt-1 text-sm text-mute">
            Hosting: {order.invoice.hosting_name}
          </p>
        )}
        {order.invoice.domain_name && (
          <p className="mt-1 text-sm text-mute">
            Domain: {order.invoice.domain_name}
          </p>
        )}
        {order.invoice.domain_tld && (
          <p className="mt-1 text-sm text-mute">
            Domain registration: {order.invoice.domain_tld} · 1 year
          </p>
        )}
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      {order.items.map((it: any) => (
        <Card key={it.id}>
          <div className="flex gap-4">
            {it.template_slug && (
              <div className="hidden h-20 w-28 shrink-0 overflow-hidden rounded-lg border border-line sm:block">
                <Thumb src={it.thumbnail} name={it.template_name} />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-lg font-semibold">
                {it.template_name}
              </h3>
              {it.services.length > 0 && (
                <p className="mt-3 text-xs text-mute">
                  Services: {it.services.map((s: any) => s.name).join(", ")}
                </p>
              )}
              {it.domain_name && (
                <p className="mt-1 text-xs text-mute">
                  Domain: {it.domain_name}
                </p>
              )}
              {it.domain_tld && (
                <p className="mt-1 text-xs text-mute">
                  Domain extension: {it.domain_tld} · 1 year
                </p>
              )}
              {it.domain_tld && (
                <p className="mt-2 text-sm text-mute">
                  Registration lasts one year and is not automatically renewed.
                  We’ll confirm your domain name with you after purchase through
                  live chat, email, or WhatsApp.
                </p>
              )}
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

export function OrderSummary({
  order,
  showTotal = true,
}: {
  order: any;
  showTotal?: boolean;
}) {
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs text-mute">Order</p>
          <p className="font-display text-xl font-bold">{order.order_number}</p>
        </div>
        <Badge>
          {order.payment?.status === "partially_refunded"
            ? "partially refunded"
            : label(order.status)}
        </Badge>
      </div>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-mute">Date</dt>
          <dd>{fmtDateTime(order.created_at)}</dd>
        </div>
        <div>
          <dt className="text-mute">Payment method</dt>
          <dd>
            {order.payment
              ? order.payment.provider === "flutterwave"
                ? "Card / bank (Flutterwave)"
                : `Crypto (${order.payment.pay_currency?.toUpperCase() ?? "Cryptocurrency"})`
              : "—"}
          </dd>
        </div>
        {showTotal && (
          <div>
            <dt className="text-mute">Total</dt>
            <dd className="font-semibold">
              {money(order.total, order.currency)}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-mute">Project updates</dt>
          <dd>{order.customer_access ? "Enabled" : "Disabled"}</dd>
        </div>
        {order.refunded_total > 0 && (
          <div>
            <dt className="text-mute">Refunded</dt>
            <dd>{money(order.refunded_total, order.currency)}</dd>
          </div>
        )}
      </dl>
      {order.discount_total > 0 && (
        <p className="mt-2 text-xs text-mute">
          Includes a {money(order.discount_total, order.currency)} discount
          {order.coupon_code ? ` (${order.coupon_code})` : ""}.
        </p>
      )}
    </Card>
  );
}
