/**
 * Banner and steps explaining that hosting/domains are set up and managed by the team.
 */
import { ReactNode } from "react";
import {
  IconHandshake,
  IconKey,
  IconRefresh,
  IconServer,
  IconGlobe,
} from "./icons";

type Kind = "domain" | "hosting";

const COPY: Record<
  Kind,
  { headline: string; body: string; provider: string; icon: ReactNode }
> = {
  domain: {
    headline: "We’re not a domain registrar. We manage your domain for you.",
    body: "Padisite doesn’t sell domains directly. When you order here, we register the name for you with a trusted third‑party registrar and then take care of it on your behalf, so you never have to deal with a registrar yourself.",
    provider: "a trusted third‑party registrar",
    icon: <IconGlobe size={22} />,
  },
  hosting: {
    headline: "We’re not a hosting company. We manage your hosting for you.",
    body: "Padisite doesn’t run its own servers. When you order here, we set up your plan with a trusted third‑party hosting provider and then manage it on your behalf: setup, connecting your site, renewals and support.",
    provider: "a trusted third‑party hosting provider",
    icon: <IconServer size={22} />,
  },
};

/** Compact explanation that Padisite resells/manages third-party services rather than providing them itself. */
export function ManagedServiceBanner({ kind }: { kind: Kind }) {
  const c = COPY[kind];
  return (
    <div className="flex items-start gap-3 rounded-xl border border-brand-dark bg-brand-dark px-4 py-3 text-white">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/15 text-white">
        {c.icon}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-bold leading-snug">
          <span className="mr-2 text-[11px] font-bold uppercase tracking-wider text-white/75">
            How it works
          </span>
          {c.headline}
        </p>
        <p className="mt-0.5 text-xs leading-5 text-white/85">{c.body}</p>
      </div>
    </div>
  );
}

/** Three-step explanation shown under the plans. */
export function ManagedSteps({ kind }: { kind: Kind }) {
  const steps =
    kind === "domain"
      ? [
          {
            icon: <IconHandshake size={20} />,
            t: "You order from us",
            d: "Pick an extension and pay. We confirm your exact domain name with you by live chat, email or WhatsApp.",
          },
          {
            icon: <IconKey size={20} />,
            t: "We register it for you",
            d: "We buy the domain from a third‑party registrar and set it up in the right place.",
          },
          {
            icon: <IconRefresh size={20} />,
            t: "We manage it",
            d: "Renewals, DNS and connecting it to your website are handled by us. Just ask.",
          },
        ]
      : [
          {
            icon: <IconHandshake size={20} />,
            t: "You order from us",
            d: "Choose a plan and pay. We’ll be in touch to learn what you’re hosting.",
          },
          {
            icon: <IconServer size={20} />,
            t: "We set it up",
            d: "We provision your plan with a third‑party hosting provider and connect your website.",
          },
          {
            icon: <IconRefresh size={20} />,
            t: "We manage it",
            d: "Renewals, changes and support go through us. You don’t need an account with the provider.",
          },
        ];
  return (
    <ol className="grid gap-4 sm:grid-cols-3">
      {steps.map((s, i) => (
        <li
          key={s.t}
          className="rounded-xl border border-brand-dark bg-brand-dark p-5 text-white shadow-card"
        >
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/15 text-white shrink-0">
              {s.icon}
            </span>
            <span className="text-xs font-bold uppercase tracking-wide text-white/75">
              Step {i + 1}
            </span>
          </div>
          <h3 className="mt-3 text-base font-bold">{s.t}</h3>
          <p className="mt-1 text-sm leading-6 text-white/85">{s.d}</p>
        </li>
      ))}
    </ol>
  );
}
