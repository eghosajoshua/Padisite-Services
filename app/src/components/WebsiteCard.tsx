/**
 * Marketplace website card and image thumbnail with graceful fallback.
 */
import { Link } from "react-router-dom";
import { Badge } from "./ui";
import { money } from "../lib/format";
import { useSettings } from "../context/SettingsContext";

export function Thumb({
  src,
  name,
  fit,
  className = "",
}: {
  src?: string | null;
  name: string;
  fit?: "contain";
  className?: string;
}) {
  return src ? (
    <img
      src={src}
      alt={`${name} preview`}
      loading="lazy"
      className={`h-full w-full ${fit === "contain" ? "object-contain" : "object-fill"} ${className}`}
    />
  ) : (
    <div
      className={`grid h-full w-full place-items-center bg-brand-soft font-display text-3xl font-bold text-brand ${className}`}
      aria-hidden
    >
      {name.slice(0, 2).toUpperCase()}
    </div>
  );
}

export function DiscountBadge({
  type,
  value,
  currency,
}: {
  type: string;
  value: number;
  currency: string;
}) {
  const label =
    type === "fixed" ? `${money(value, currency)} off` : `${value}% off`;
  return <Badge tone="green">{label}</Badge>;
}

export function WebsiteCard({ website }: { website: any }) {
  const { base_currency } = useSettings();
  const currency = base_currency ?? "USD";
  const hasDiscount =
    website.development_price < website.development_original_price;
  const title = website.display_name ?? website.name;
  return (
    <Link
      to={
        website.category_slug
          ? `/${website.category_slug}/${website.slug}`
          : `/uncathegorized/${website.slug}`
      }
      aria-label={`${title}, ${money(website.development_price, currency)}`}
      className="group relative isolate block aspect-video overflow-hidden rounded-xl bg-paper shadow-card ring-1 ring-line/60 transition-all duration-500 hover:-translate-y-1 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
    >
      <div className="absolute inset-0 bg-ink/5">
        {website.thumbnail ? (
          <img
            src={website.thumbnail}
            alt={`${title} preview`}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.02]"
          />
        ) : (
          <Thumb src={null} name={website.name} />
        )}
      </div>

      {(website.is_featured || website.is_popular || hasDiscount) && (
        <div className="absolute left-3 top-3 flex max-w-[52%] flex-wrap gap-1.5 sm:left-4 sm:top-4">
          {website.is_featured && <Badge tone="green">Featured</Badge>}
          {website.is_popular && <Badge tone="green">Popular</Badge>}
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-5 p-3 py-1 bg-black/40 backdrop-blur-[10px]">
        <div className="">
          <span className="block mb-[-2px] text-xs md:text-sm font-bold uppercase text-green-500 ">
            {website.category_name}
          </span>
          <p className="line-clamp-1 font-bold text-white text-sm  md:text-base  ">
            {title}
          </p>
        </div>
        <div className=" flex flex-col justify-center items-center  gap-0">
          <div className="flex items-center gap-1 mb-[-5px]">
            <span className="font-bold  text-white/70 text-xs">From</span>
            <span className="block font-display text-base md:text-lg font-extrabold text-yellow-400 ">
              {money(website.development_price, currency)}
            </span>
          </div>
          <div className="flex items-center gap-1">
            {hasDiscount && (
              <span className="block text-xs text-gray-200 line-through">
                {money(website.development_original_price, currency)}
              </span>
            )}
            {hasDiscount && (
              <p className="block text-xs  text-green-500">
                -{website.development_discount_value}% off
              </p>
            )}
          </div>
        </div>
      </div>
    </Link>
  );
}

export const WebsiteGridSkeleton = () => (
  <div className="grid grid-cols-1 gap-5 lg:grid-cols-2" aria-busy="true">
    {Array.from({ length: 6 }, (_, i) => (
      <div
        key={i}
        className="relative aspect-video animate-pulse overflow-hidden rounded-xl bg-line/70"
      >
        <div className="absolute inset-y-3 right-3 flex w-[30%] flex-col justify-between rounded-lg bg-white/35 p-3">
          <div className="space-y-2">
            <div className="h-2 w-1/2 rounded bg-white/70" />
            <div className="h-3 w-full rounded bg-white/70" />
            <div className="h-3 w-2/3 rounded bg-white/70" />
          </div>
          <div className="h-6 w-2/3 rounded bg-white/70" />
        </div>
      </div>
    ))}
  </div>
);
