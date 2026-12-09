/**
 * Design-system primitives: Button, Input, Card, Badge, Modal, Table, PageTitle, StatCard, etc.
 */
import { createPortal } from "react-dom";
import * as I from "../icons";
import {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  forwardRef,
  useId,
  useState,
} from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "dangerSoft";
const variants: Record<Variant, string> = {
  primary: "bg-signal text-[#12201F] shadow-sm enabled:hover:bg-signal",
  secondary:
    "bg-surface text-ink border border-line shadow-sm enabled:hover:border-signal/40 enabled:hover:bg-signal/10",
  ghost: "text-ink hover:bg-signal/10 hover:text-brand-dark",
  danger: "bg-red-700 text-white shadow-sm enabled:hover:bg-red-800",
  dangerSoft:
    "border border-red-200 bg-red-50 text-red-700 enabled:hover:border-red-300 enabled:hover:bg-red-100",
};

export function Button({
  variant = "primary",
  loading,
  className = "",
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  loading?: boolean;
}) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-full px-5 min-h-[44px] text-sm font-semibold transition-all duration-200 active:translate-y-0 active:scale-[.98] disabled:opacity-60 disabled:shadow-none disabled:cursor-not-allowed ${variants[variant]} ${className}`}
    >
      {loading && (
        <span
          aria-hidden
          className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent shrink-0"
        />
      )}
      {children}
    </button>
  );
}

export const Input = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & {
    label: string;
    error?: string;
    hint?: string;
    inputClassName?: string;
    icon?: ReactNode;
  }
>(function Input(
  {
    label,
    error,
    hint,
    className = "",
    inputClassName = "",
    icon,
    type = "text",
    ...rest
  },
  ref,
) {
  const id = useId();
  const [passwordVisible, setPasswordVisible] = useState(false);
  const isPassword = type === "password";
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">
        {label}
      </label>
      <div className={isPassword || icon ? "relative" : undefined}>
        {icon && (
          <span
            aria-hidden
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mute"
          >
            {icon}
          </span>
        )}
        <input
          ref={ref}
          id={id}
          type={isPassword && passwordVisible ? "text" : type}
          aria-invalid={!!error}
          aria-describedby={error || hint ? `${id}-d` : undefined}
          {...rest}
          className={`w-full rounded-xl border bg-surface px-4 min-h-[48px] text-base sm:text-sm placeholder:text-mute/60 hover:border-ink/25 ${error ? "border-red-500" : "border-line"} ${isPassword ? "pr-12" : ""} ${icon ? "pl-10" : ""} ${inputClassName}`}
        />
        {isPassword && (
          <button
            type="button"
            aria-label={passwordVisible ? "Hide password" : "Show password"}
            aria-pressed={passwordVisible}
            title={passwordVisible ? "Hide password" : "Show password"}
            onClick={() => setPasswordVisible((visible) => !visible)}
            className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded text-mute hover:text-ink shrink-0"
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              {passwordVisible ? (
                <>
                  <path
                    d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                  <path
                    d="M9.9 5.2A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a15.7 15.7 0 0 1-3 3.8M6.2 6.2C3.5 8.1 2 12 2 12s3.6 7 10 7c1 0 1.9-.2 2.8-.5"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </>
              ) : (
                <>
                  <path
                    d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                  />
                  <circle
                    cx="12"
                    cy="12"
                    r="3"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  />
                </>
              )}
            </svg>
          </button>
        )}
      </div>
      {(error || hint) && (
        <p
          id={`${id}-d`}
          className={`mt-1 text-xs ${error ? "text-red-700" : "text-mute"}`}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
});

export const Card = ({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) => (
  <div
    className={`rounded-xl border border-line/60 bg-surface p-4 sm:p-5 ${className}`}
  >
    {children}
  </div>
);

export const Skeleton = ({ className = "" }: { className?: string }) => (
  <div
    aria-hidden
    className={`animate-pulse rounded-md bg-line/70 ${className}`}
  />
);

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-brand/25 bg-surface px-6 py-14 text-center">
      <div
        aria-hidden
        className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-xl bg-brand-soft text-brand shrink-0"
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <path d="M3 9h18M7 6.5h.01M10 6.5h.01" />
        </svg>
      </div>
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-sm text-sm text-mute">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export const Alert = ({
  kind = "error",
  children,
}: {
  kind?: "error" | "success" | "info";
  children: ReactNode;
}) => {
  const c = {
    error: "border-red-300 bg-red-50 text-red-900",
    success: "border-brand/30 bg-brand-soft text-ink",
    info: "border-line bg-paper text-ink",
  }[kind];
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={`animate-slide-down rounded-xl border px-4 py-3 text-sm font-medium ${c}`}
    >
      {children}
    </div>
  );
};

// ---------- additional primitives ----------
import {
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  useEffect,
  useRef,
} from "react";

const BADGE: Record<string, string> = {
  green: "bg-emerald-50 text-emerald-800 border-emerald-200",
  amber: "bg-amber-50 text-amber-800 border-amber-200",
  yellow: "bg-yellow-50 text-yellow-800 border-yellow-200",
  red: "bg-red-50 text-red-800 border-red-200",
  gray: "bg-paper text-mute border-line",
  brand: "bg-brand-soft text-brand-dark border-brand/20",
};
const TONE: Record<string, string> = {
  paid: "green",
  sent: "green",
  active: "green",
  completed: "green",
  published: "green",
  confirmed: "green",
  fulfilled: "green",
  approved: "green",
  pending: "amber",
  sending: "amber",
  in_progress: "amber",
  awaiting_information: "amber",
  awaiting_customer_feedback: "amber",
  initiated: "amber",
  draft: "gray",
  failed: "red",
  expired: "red",
  cancelled: "red",
  suspended: "red",
  archived: "gray",
  featured: "brand",
  unfulfilled: "gray",
};
export const Badge = ({
  children,
  tone,
}: {
  children: ReactNode;
  tone?: keyof typeof BADGE;
}) => {
  const key =
    tone ?? TONE[String(children).toLowerCase().replace(/ /g, "_")] ?? "gray";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize tracking-wide ${BADGE[key]}`}
    >
      <span
        aria-hidden
        className="h-1.5 w-1.5 rounded-full bg-current opacity-80 shrink-0"
      />
      {children}
    </span>
  );
};

export type StatItem = {
  label: string;
  count: number;
  tone?: keyof typeof BADGE;
  /** Filter value this chip selects. Defaults to the label. */
  key?: string;
};

/** Build stat items from a { status: count } map, in the given order. */
export function statItems(
  counts: Record<string, number> | undefined | null,
  keys: string[],
  labels: Record<string, string> = {},
): StatItem[] {
  return keys.map((key) => ({
    key,
    label:
      labels[key] ??
      key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()),
    count: Number(counts?.[key] ?? 0),
    tone: (TONE[key] ?? "gray") as keyof typeof BADGE,
  }));
}

/**
 * Status chips shown directly above an admin table.
 * Read-only by default. Pass `onChange` to make them the status filter: an "All" chip is added first and
 * clicking the active chip again clears the filter. `value` is the selected chip key ("" = all).
 */
export function StatusStats({
  items,
  loading,
  value = "",
  onChange,
  total,
}: {
  items: StatItem[];
  loading?: boolean;
  value?: string;
  onChange?: (key: string) => void;
  /** Count shown on the "All" chip. Defaults to the sum of all chips. */
  total?: number;
}) {
  if (loading)
    return (
      <div className="flex gap-2">
        <Skeleton className="h-9 w-24 !rounded-full shrink-0" />
        <Skeleton className="h-9 w-24 !rounded-full shrink-0" />
        <Skeleton className="h-9 w-24 !rounded-full shrink-0" />
      </div>
    );
  const interactive = !!onChange;
  const all: StatItem[] = interactive
    ? [
        {
          key: "",
          label: "All",
          tone: "brand",
          count: total ?? items.reduce((n, i) => n + i.count, 0),
        },
        ...items,
      ]
    : items;
  const base =
    "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition";
  return (
    <ul
      className="flex flex-wrap gap-2"
      aria-label={interactive ? "Filter by status" : "Status summary"}
    >
      {all.map((i) => {
        const k = i.key ?? i.label;
        const content = (
          <>
            <span
              aria-hidden
              className="h-1.5 w-1.5 rounded-full bg-current shrink-0"
            />
            {i.label}
            <span className="font-display text-sm font-extrabold">
              {i.count}
            </span>
          </>
        );
        if (!interactive)
          return (
            <li
              key={k}
              className={`${base} ${BADGE[i.tone ?? "gray"]} ${i.count === 0 ? "opacity-60" : ""}`}
            >
              {content}
            </li>
          );
        const active = value === k;
        return (
          <li key={k || "__all"}>
            <button
              type="button"
              aria-pressed={active}
              onClick={() => onChange!(active && k !== "" ? "" : k)}
              className={`${base} min-h-9 cursor-pointer ${BADGE[i.tone ?? "gray"]} ${
                active
                  ? "ring-2 ring-brand ring-offset-2 ring-offset-paper shadow-sm"
                  : i.count === 0
                    ? "opacity-60 hover:opacity-100"
                    : "hover:-translate-y-px hover:shadow-sm"
              }`}
            >
              {content}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export const Textarea = ({
  label,
  error,
  hint,
  className = "",
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
  error?: string;
  hint?: string;
}) => {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">
        {label}
      </label>
      <textarea
        id={id}
        {...rest}
        className={`w-full rounded-xl border bg-surface px-4 py-3 text-base placeholder:text-mute/60 hover:border-ink/25 sm:text-sm ${error ? "border-red-500" : "border-line"}`}
      />
      {(error || hint) && (
        <p className={`mt-1 text-xs ${error ? "text-red-700" : "text-mute"}`}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
};

export const Select = ({
  label,
  error,
  className = "",
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label?: string;
  error?: string;
}) => {
  const id = useId();
  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">
          {label}
        </label>
      )}
      <select
        id={id}
        {...rest}
        className={`w-full rounded-xl border bg-surface px-4 min-h-[48px] text-base hover:border-ink/25 sm:text-sm ${error ? "border-red-500" : "border-line"}`}
      >
        {children}
      </select>
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  );
};

/** Compact segmented toggle (2–4 options). Renders as a radio group for assistive tech. */
export function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
  className = "",
}: {
  label?: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; hint?: string }[];
  className?: string;
}) {
  const id = useId();
  return (
    <div
      className={className}
      role="radiogroup"
      aria-labelledby={label ? id : undefined}
    >
      {label && (
        <span id={id} className="mb-1.5 block text-sm font-semibold">
          {label}
        </span>
      )}
      <div className="flex gap-1 rounded-xl border border-line bg-paper p-1">
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              title={o.hint}
              onClick={() => onChange(o.value)}
              className={`min-h-10 flex-1 rounded-lg px-3 text-sm font-semibold transition ${
                on
                  ? "bg-surface text-brand-dark shadow-sm ring-1 ring-brand/30"
                  : "text-mute hover:text-ink"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export const Check = ({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) => (
  <label
    className={`flex min-h-[44px] cursor-pointer items-start gap-3 py-1.5 ${disabled ? "opacity-70" : ""}`}
  >
    <input
      type="checkbox"
      className="mt-1 h-5 w-5 shrink-0 accent-brand"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
    />
    <span className="text-sm">
      <span className="font-medium">{label}</span>
      {hint && <span className="block text-xs text-mute">{hint}</span>}
    </span>
  </label>
);

/** Renders children straight into <body> so no transformed / blurred / clipped ancestor can break `position: fixed`. */
export function Portal({ children }: { children: ReactNode }) {
  if (typeof document === "undefined") return null;
  return createPortal(children, document.body);
}

let scrollLocks = 0;
function lockScroll() {
  if (scrollLocks++ === 0) document.body.style.overflow = "hidden";
}
function unlockScroll() {
  if (--scrollLocks <= 0) {
    scrollLocks = 0;
    document.body.style.overflow = "";
  }
}

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean | "xl";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const key = (e: KeyboardEvent) =>
      e.key === "Escape" && onCloseRef.current();
    document.addEventListener("keydown", key);
    lockScroll();
    return () => {
      document.removeEventListener("keydown", key);
      unlockScroll();
      prev?.focus?.();
    };
  }, []);
  return (
    <Portal>
      <div
        className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-label={title || "Dialog"}
      >
        <div
          className="absolute inset-0 animate-fade-in bg-black/55 backdrop-blur-[3px]"
          onClick={onClose}
        />
        <div
          ref={ref}
          tabIndex={-1}
          className={`relative flex max-h-[88dvh] w-full animate-pop-in flex-col overflow-hidden rounded-xl border border-line/60 bg-surface text-ink shadow-xl outline-none ${wide === "xl" ? "sm:max-w-5xl" : wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`}
        >
          {title ? (
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-5 py-3">
              <h2 className="text-lg font-bold">{title}</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="grid h-10 w-10 place-items-center rounded-xl text-mute transition-colors hover:bg-paper hover:text-ink shrink-0"
              >
                ✕
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="absolute right-3 top-3 z-20 grid h-10 w-10 place-items-center rounded-xl bg-surface/95 text-ink shadow-md transition-colors hover:bg-paper shrink-0"
            >
              ✕
            </button>
          )}
          <div
            className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] ${title ? "pt-4" : "pt-14"}`}
          >
            {children}
          </div>
        </div>
      </div>
    </Portal>
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  variant = "primary",
  loading = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  variant?: Variant;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}) {
  if (!open) return null;
  const close = () => {
    if (!loading) onCancel();
  };
  return (
    <Modal title={title} onClose={close}>
      <p className="text-sm text-mute">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={loading}
          onClick={close}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant={variant}
          loading={loading}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function Pagination({
  page,
  total,
  limit,
  onPage,
}: {
  page: number;
  total: number;
  limit: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  return (
    <nav
      className="mt-6 flex items-center justify-center gap-3"
      aria-label="Pagination"
    >
      <Button
        variant="secondary"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        Previous
      </Button>
      <span className="text-sm text-mute">
        Page {page} of {pages}
      </span>
      <Button
        variant="secondary"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
      >
        Next
      </Button>
    </nav>
  );
}

/** Picks a header icon from the column label so every table gets consistent iconography. */
function headerIcon(label: string): ReactNode {
  const l = label.toLowerCase();
  const rules: [RegExp, (p: { size: number }) => ReactNode][] = [
    [
      /customer|user|assigned|team|owner|recipient/,
      (p) => <I.IconUser {...p} />,
    ],
    [/email|subject/, (p) => <I.IconMail {...p} />],
    [/phone/, (p) => <I.IconPhone {...p} />],
    [
      /date|created|updated|sent|expires|expected|verified|paid on|renew/,
      (p) => <I.IconCalendar {...p} />,
    ],
    [
      /total|price|amount|fee|rate|revenue|paid|charged|fx|currency/,
      (p) => <I.IconDollar {...p} />,
    ],
    [/status|state/, (p) => <I.IconStatus {...p} />],
    [/method|provider|payment/, (p) => <I.IconCard {...p} />],
    [/order|invoice|reference|number|code|#/, (p) => <I.IconReceipt {...p} />],
    [
      /product|website|service|template|description|name|title/,
      (p) => <I.IconLayout {...p} />,
    ],
    [/domain|extension|tld/, (p) => <I.IconGlobe {...p} />],
    [/hosting|plan|server/, (p) => <I.IconServer {...p} />],
    [/categor/, (p) => <I.IconFolder {...p} />],
    [/sales|count|websites|qty|quantity/, (p) => <I.IconHash {...p} />],
    [/reason|message|note/, (p) => <I.IconPen {...p} />],
  ];
  for (const [re, f] of rules) if (re.test(l)) return f({ size: 14 });
  return null;
}

/** Two-tone table: tinted header, alternating light/dark rows, rounded and horizontally scrollable on mobile. */
export const TableWrap = ({ children }: { children: ReactNode }) => (
  <div className="overflow-x-auto rounded-xl border border-line/70 bg-surface shadow-card">
    <table className="two-tone w-full min-w-[640px] border-separate border-spacing-0 text-left text-sm">
      {children}
    </table>
  </div>
);
export const Th = ({
  children,
  className = "",
  icon,
}: {
  children?: ReactNode;
  className?: string;
  icon?: ReactNode;
}) => {
  const ic =
    icon ?? (typeof children === "string" ? headerIcon(children) : null);
  return (
    <th
      className={`whitespace-nowrap border-b border-brand/15 bg-brand-soft px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-brand-dark  ${className}`}
    >
      <span className="inline-flex items-center gap-1.5">
        {ic && <span className="text-brand">{ic}</span>}
        {children}
      </span>
    </th>
  );
};
export const Td = ({
  children,
  className = "",
}: {
  children?: ReactNode;
  className?: string;
}) => (
  <td
    className={`border-b border-line/40 px-4 py-2.5 align-middle ${className}`}
  >
    {children}
  </td>
);

/** Page heading with a tinted icon tile, optional subtitle and right-aligned actions. */
export function PageTitle({
  children,
  icon,
  sub,
  actions,
}: {
  children: ReactNode;
  icon?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
}) {
  const ic =
    icon ?? (typeof children === "string" ? headerIcon(children) : null);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3.5">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand text-white shadow-brand">
          {ic ?? <I.IconSparkle size={20} />}
        </span>
        <div className="min-w-0">
          <h1 className="text-xl font-extrabold leading-tight sm:text-2xl">
            {children}
          </h1>
          {sub && <p className="mt-0.5 max-w-2xl text-sm text-mute">{sub}</p>}
        </div>
      </div>
      {actions}
    </div>
  );
}

/** Dashboard metric tile with an icon. */
export function StatCard({
  label,
  value,
  icon,
  loading,
  tone = "brand",
}: {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  loading?: boolean;
  tone?: "brand" | "amber" | "red";
}) {
  const tones = {
    brand: "bg-brand-soft text-brand",
    amber: "bg-signal text-[#12201F]",
    red: "bg-red-100 text-red-700",
  }[tone];
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-xl border border-line/60 bg-surface p-3 shadow-card sm:gap-3 sm:p-4">
      <span
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl sm:h-12 sm:w-12 ${tones}`}
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate whitespace-nowrap text-xs font-semibold leading-tight text-mute sm:text-sm">
          {label}
        </p>
        {loading ? (
          <Skeleton className="mt-1.5 h-7 w-16 shrink-0" />
        ) : (
          <p className="whitespace-normal break-words font-display text-xl font-extrabold leading-tight tracking-normal sm:text-2xl">
            {value}
          </p>
        )}
      </div>
    </div>
  );
}
