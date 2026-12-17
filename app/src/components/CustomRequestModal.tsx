/**
 * Custom-request modal (same form and API as the home page modal) that can be opened
 * with pre-filled details, e.g. from the PadiSite Mail promo page.
 */
import { useEffect, useState, type FormEvent } from "react";
import { Button, Input, Modal, Textarea } from "./ui";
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
  IconSend,
  IconSparkle,
  IconUser,
} from "./icons";
import { api, ApiError } from "../api/client";
import { CopyReference } from "./CopyReference";

export type CustomRequestValues = {
  name: string;
  email: string;
  phone: string;
  projectName: string;
  projectType: string;
  description: string;
  referenceUrls: string;
  budget: string;
  timeline: string;
};

const EMPTY: CustomRequestValues = {
  name: "",
  email: "",
  phone: "",
  projectName: "",
  projectType: "Business website",
  description: "",
  referenceUrls: "",
  budget: "",
  timeline: "",
};

const DEFAULT_TYPES = [
  "Business website",
  "E-commerce website",
  "Portfolio website",
  "Booking website",
  "Marketplace / platform",
  "Redesign",
  "Other",
];

export function CustomRequestModal({
  open,
  onClose,
  initial,
  extraProjectTypes = [],
  badge = "Custom website",
  heading = "Tell us what you want to build",
  intro = "We review your details, send a personal quote, then share a secure payment link.",
  descriptionLabel = "Describe the website you need",
  descriptionPlaceholder = "Pages, features, the style you want (or the name of one you like), who it's for…",
  projectNameLabel = "Project name",
  submitLabel = "Request a custom quote",
}: {
  open: boolean;
  onClose: () => void;
  /** Values to pre-fill every time the modal opens. */
  initial?: Partial<CustomRequestValues>;
  /** Extra project-type chips shown before the standard ones. */
  extraProjectTypes?: string[];
  badge?: string;
  heading?: string;
  intro?: string;
  descriptionLabel?: string;
  descriptionPlaceholder?: string;
  projectNameLabel?: string;
  submitLabel?: string;
}) {
  const [form, setForm] = useState<CustomRequestValues>({
    ...EMPTY,
    ...initial,
  });
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{
    kind: "success" | "error";
    message: string;
    reference?: string;
  } | null>(null);

  // Re-apply the pre-filled values every time the modal is opened.
  useEffect(() => {
    if (open) {
      setForm({ ...EMPTY, ...initial });
      setFields({});
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (field: keyof CustomRequestValues, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setFields((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setResult(null);
    setFields({});
    try {
      const res = await api<{ reference: string; message: string }>(
        "/development-requests",
        { method: "POST", body: form },
      );
      setResult({
        kind: "success",
        message: res.message,
        reference: res.reference,
      });
      onClose();
      setForm({ ...EMPTY, ...initial });
    } catch (error) {
      const apiError = error as ApiError;
      setFields(apiError.fields ?? {});
      setResult({ kind: "error", message: apiError.message });
      if (apiError.fields) {
        window.setTimeout(() => {
          document.querySelector<HTMLElement>(`[aria-invalid="true"]`)?.focus();
        }, 0);
      }
    } finally {
      setBusy(false);
    }
  };

  const types = [...extraProjectTypes, ...DEFAULT_TYPES];

  return (
    <>
      {open && (
        <Modal title="" onClose={() => !result && onClose()} wide>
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
              <IconSparkle size={13} /> {badge}
            </p>
            <h2 className="relative mt-3 max-w-lg font-display text-2xl font-extrabold leading-tight tracking-tight sm:text-[1.9rem]">
              {heading}
            </h2>
            <p className="relative mt-2 max-w-md text-sm leading-6 text-white/80">
              {intro}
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

          <form className="space-y-5" onSubmit={submit}>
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
                  error={fields.name}
                  value={form.name}
                  onChange={(e) => update("name", e.target.value)}
                />
                <Input
                  label="Email address"
                  icon={<IconMail size={16} />}
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                  error={fields.email}
                  value={form.email}
                  onChange={(e) => update("email", e.target.value)}
                />
                <Input
                  className="sm:col-span-2"
                  label="Phone / WhatsApp (optional)"
                  icon={<IconPhone size={16} />}
                  maxLength={30}
                  autoComplete="tel"
                  value={form.phone}
                  onChange={(e) => update("phone", e.target.value)}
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
                  label={projectNameLabel}
                  icon={<IconPen size={16} />}
                  required
                  maxLength={150}
                  error={fields.projectName}
                  value={form.projectName}
                  onChange={(e) => update("projectName", e.target.value)}
                />
                <div role="radiogroup" aria-label="Project type">
                  <p className="mb-1.5 text-sm font-semibold">Project type</p>
                  <div className="flex flex-wrap gap-2">
                    {types.map((t) => {
                      const on = form.projectType === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => update("projectType", t)}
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
                    value={form.budget}
                    onChange={(e) => update("budget", e.target.value)}
                  />
                  <Input
                    label="Timeline (optional)"
                    icon={<IconClock size={16} />}
                    placeholder="e.g. 3 weeks"
                    maxLength={100}
                    value={form.timeline}
                    onChange={(e) => update("timeline", e.target.value)}
                  />
                </div>
                <Input
                  label="Reference website URLs (optional)"
                  icon={<IconLink size={16} />}
                  placeholder="Sites you like, separated by commas"
                  maxLength={2000}
                  value={form.referenceUrls}
                  onChange={(e) => update("referenceUrls", e.target.value)}
                />
                <Textarea
                  label={descriptionLabel}
                  rows={6}
                  maxLength={6000}
                  placeholder={descriptionPlaceholder}
                  error={fields.description}
                  hint={`${form.description.length}/6000`}
                  value={form.description}
                  onChange={(e) => update("description", e.target.value)}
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
                loading={busy}
                disabled={
                  !form.name.trim() ||
                  !form.email.trim() ||
                  !form.projectName.trim()
                }
              >
                <IconSend size={16} />
                {submitLabel}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {result && (
        <Modal title="" onClose={() => setResult(null)}>
          <div
            className="space-y-4 text-center"
            role="status"
            aria-live="polite"
          >
            <div
              className={`mx-auto grid h-14 w-14 place-items-center rounded-full ${
                result.kind === "success"
                  ? "bg-emerald-500/15 text-emerald-600"
                  : "bg-red-500/15 text-red-600"
              }`}
            >
              {result.kind === "success" ? (
                <IconCheck size={28} />
              ) : (
                <span className="text-2xl font-extrabold leading-none">!</span>
              )}
            </div>
            <h3 className="font-display text-xl font-extrabold">
              {result.kind === "success"
                ? "Request sent"
                : "Something went wrong"}
            </h3>
            <p className="text-sm text-mute">{result.message}</p>
            {result.reference && (
              <p className="rounded-xl bg-paper px-3 py-2 text-sm">
                Reference:{" "}
                <CopyReference
                  reference={result.reference}
                  className="font-mono font-bold"
                />
              </p>
            )}
            <Button className="w-full" onClick={() => setResult(null)}>
              {result.kind === "success" ? "Done" : "Back to the form"}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
