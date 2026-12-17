/**
 * /padi-mail: promotional page that walks business owners from "why email" to a custom
 * bulk-email-software request (opens the shared custom-request modal, pre-filled).
 */
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  IconCheck,
  IconGlobe,
  IconLock,
  IconMail,
  IconRefresh,
  IconSend,
  IconServer,
  IconSparkle,
  IconUsers,
} from "../components/icons";
import { CustomRequestModal } from "../components/CustomRequestModal";
import { WebsiteCard, WebsiteGridSkeleton } from "../components/WebsiteCard";
import { useFetch } from "../hooks/useFetch";

/** Details pre-filled in the request modal so the team instantly knows this is a PadiMail enquiry. */
const PADIMAIL_PROJECT_TYPE = "Bulk email software (PadiMail)";
const PADIMAIL_INITIAL = {
  projectName: "PadiMail - Bulk email software",
  projectType: PADIMAIL_PROJECT_TYPE,
  description:
    "I'd like a quote for PadiMail (bulk email software).\n\nAbout my business:\n\nApproximate number of contacts I have / emails I want to send each month:\n\nAnything specific I need:\n",
};

function IconX({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}

function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">
      {children}
    </p>
  );
}

function SectionTitle({
  eyebrow,
  title,
  body,
  center,
}: {
  eyebrow: string;
  title: ReactNode;
  body?: ReactNode;
  center?: boolean;
}) {
  return (
    <div className={center ? "mx-auto max-w-2xl text-center" : "max-w-xl"}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="mt-2 text-balance font-display text-3xl font-extrabold leading-[1.1] tracking-tight sm:text-4xl">
        {title}
      </h2>
      {body && (
        <p className="mt-3 text-base leading-7 text-mute sm:text-[17px]">
          {body}
        </p>
      )}
    </div>
  );
}

/** Real product screenshot in a device-style frame. `scrollable` lets visitors scroll the full capture. */
function Shot({
  src,
  alt,
  width,
  height,
  scrollable,
  className = "",
  eager,
}: {
  src: string;
  alt: string;
  width: number;
  height: number;
  scrollable?: boolean;
  className?: string;
  eager?: boolean;
}) {
  return (
    <figure className={`relative mx-auto w-full max-w-[380px] ${className}`}>
      <div className="rounded-[2.2rem] border-[7px] border-[#1b2b2a] bg-[#1b2b2a] shadow-xl dark:border-line dark:bg-line">
        <div
          className={`overflow-hidden rounded-[1.7rem] bg-white ${scrollable ? "max-h-[600px] overflow-y-auto overscroll-contain [scrollbar-width:thin]" : "max-h-[520px]"}`}
          tabIndex={scrollable ? 0 : undefined}
          aria-label={scrollable ? `${alt} (scrollable)` : undefined}
        >
          <img
            src={src}
            alt={alt}
            width={width}
            height={height}
            loading={eager ? "eager" : "lazy"}
            className="block h-auto w-full"
          />
        </div>
      </div>
      {scrollable ? (
        <figcaption className="mt-3 text-center text-xs font-semibold text-mute">
          Scroll inside the screen to explore ↓
        </figcaption>
      ) : null}
    </figure>
  );
}

function Check({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand text-white">
        <IconCheck size={14} />
      </span>
      <span className="text-[15px] leading-7">{children}</span>
    </li>
  );
}

const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: "How much does PadiMail cost?",
    a: "Every PadiMail is quoted personally, based on what your business needs. Send the short request form and we'll reply with a price within a day or two. You see the quote first and decide after.",
  },
  {
    q: "Do I need technical skills to use it?",
    a: "No. If you can write a message, you can build an email. The visual editor works like a document, and there's an HTML mode if you ever want full control.",
  },
  {
    q: "How many emails can I send?",
    a: "As many as your sending (SMTP) limits allow. Businesses can send well over 500,000 emails a month, and you can raise your volume as you grow.",
  },
  {
    q: "What if someone doesn't want my emails?",
    a: "Every email can carry an unsubscribe link, and anyone who opts out is skipped automatically in future sends. Your dashboard shows exactly how many were skipped.",
  },
  {
    q: "Can I send any kind of email?",
    a: "Send emails your contacts expect and want: offers, updates, news, restocks. Sending providers can pause an account when mail causes complaints or breaks their rules, so we always recommend writing to people who've agreed to hear from you.",
  },
  {
    q: "Will every email reach the inbox?",
    a: "No one can promise that, and be careful of anyone who does. Delivery depends on your sending setup and the content you send. PadiMail tracks delivery, opens and clicks so you always know how your emails are performing.",
  },
];

export default function PadiMail() {
  const [open, setOpen] = useState(false);
  const websites = useFetch<{ items: any[] }>(
    "/templates?sort=popular&page=1&limit=3",
  );
  const openRequest = () => setOpen(true);

  useEffect(() => {
    const previous = document.title;
    // Runs after the global title effect so this page keeps its own title.
    const t = window.setTimeout(() => {
      document.title = "PadiMail: bulk email software for your business";
    }, 0);
    return () => {
      window.clearTimeout(t);
      document.title = previous;
    };
  }, []);

  const primaryBtn =
    "group inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-full border border-signal bg-yellow-400 px-7 text-[15px] font-extrabold text-[#12201F] shadow-md transition-all hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-10px_rgba(251,220,128,0.8)]";

  return (
    <div className="mx-auto max-w-6xl px-4 pb-4 pt-4 sm:pt-6">
      {/* HERO */}
      <section
        className="relative overflow-hidden rounded-xl border border-line/60 bg-surface px-6 py-10 shadow-card sm:px-10 sm:py-14 lg:px-14"
        style={{
          backgroundImage:
            "radial-gradient(circle at 2px 2px, rgb(var(--c-accent) / 0.09) 1.5px, transparent 1.5px), repeating-linear-gradient(135deg, transparent 0 38px, rgb(var(--c-accent) / 0.025) 38px 40px)",
          backgroundSize: "18px 18px, 56px 56px",
        }}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-brand-soft"
        />
        <div className="relative grid items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-brand-soft px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.14em] text-brand-dark">
              <IconMail size={14} /> PadiMail · Bulk email software
            </p>
            <h1 className="mt-5 text-balance text-4xl font-extrabold leading-[1.04] tracking-[-0.035em] sm:text-5xl lg:text-[3.4rem]">
              Your social media followers aren&rsquo;t yours.
              <span className="block bg-gradient-to-r from-brand via-[#1fa396] to-[#3cc4a8] bg-clip-text pb-1 text-transparent">
                Your email list is.
              </span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-mute sm:text-lg sm:leading-8">
              Pages get restricted. Accounts get banned. Reach disappears
              overnight. PadiMail is your own bulk email platform, so you can
              reach every customer directly, whenever you want, with nothing
              standing in between.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <button type="button" onClick={openRequest} className={primaryBtn}>
                <IconSend size={17} />
                Get my PadiMail
                <span
                  aria-hidden
                  className="transition-transform group-hover:translate-x-1"
                >
                  →
                </span>
              </button>
              <a
                href="#how"
                className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full border border-line bg-surface px-6 text-[15px] font-bold transition-colors hover:border-brand/40 hover:bg-brand-soft"
              >
                See how it works
              </a>
            </div>
            <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[13px] font-semibold text-mute">
              {[
                "Personal quote in a day or two",
                "Secure payment link",
                "Built around your business",
              ].map((t) => (
                <li key={t} className="inline-flex items-center gap-1.5">
                  <span className="text-brand">
                    <IconCheck size={15} />
                  </span>
                  {t}
                </li>
              ))}
            </ul>
          </div>

          <div className="relative">
            <Shot
              src="/padimail/dashboard.webp"
              alt="PadiMail dashboard showing emails sent, delivery rate, open rate and click rate"
              width={1000}
              height={1413}
              eager
            />
            <div className="absolute -left-2 top-14 hidden rounded-2xl border border-line bg-surface px-4 py-3 shadow-lg sm:block lg:-left-8">
              <p className="text-[11px] font-bold uppercase tracking-wider text-mute">
                Open rate
              </p>
              <p className="font-display text-2xl font-extrabold">39%</p>
            </div>
            <div className="absolute -right-2 bottom-24 hidden rounded-2xl border border-line bg-surface px-4 py-3 shadow-lg sm:block lg:-right-6">
              <p className="text-[11px] font-bold uppercase tracking-wider text-mute">
                Delivery rate
              </p>
              <p className="font-display text-2xl font-extrabold text-brand">
                99.6%
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* PROOF STRIP */}
      <section aria-label="PadiMail in numbers" className="mt-5">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ["677,000", "emails sent"],
            ["867,000", "contacts managed"],
            ["99.6%", "delivery rate"],
            ["5.8%", "click rate"],
          ].map(([n, l]) => (
            <div
              key={l}
              className="rounded-xl border border-line/60 bg-surface px-5 py-4 text-center shadow-card"
            >
              <p className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
                {n}
              </p>
              <p className="text-sm text-mute">{l}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-center text-xs text-mute">
          Figures taken from a real PadiMail dashboard.
        </p>
      </section>

      {/* THE RISK */}
      <section className="mt-16 sm:mt-20">
        <SectionTitle
          center
          eyebrow="The problem"
          title="One ban away from starting over."
          body="Thousands of businesses have built their entire customer base on a social media account, then lost it overnight to a ban, a hack or a rule change. No warning, no appeal, no way to contact the people they spent years attracting."
        />
        <div className="mt-10 grid gap-5 md:grid-cols-2">
          <div className="rounded-xl border border-red-500/25 bg-red-500/[0.05] p-6 sm:p-8">
            <p className="inline-flex items-center gap-2 rounded-full bg-red-500/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-red-700 dark:text-red-300">
              Social media · you rent it
            </p>
            <ul className="mt-5 space-y-3.5">
              {[
                "Accounts can be restricted or banned without warning",
                "An algorithm decides which followers see your posts",
                "You can't take your followers with you",
                "Rules and reach change all the time",
              ].map((t) => (
                <li key={t} className="flex items-start gap-3 text-[15px] leading-7">
                  <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-red-600 text-white">
                    <IconX size={13} />
                  </span>
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl border border-brand/30 bg-brand-soft/60 p-6 sm:p-8">
            <p className="inline-flex items-center gap-2 rounded-full bg-brand px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">
              Your email list · you own it
            </p>
            <ul className="mt-5 space-y-3.5">
              {[
                "Nobody can switch your list off",
                "Lands directly in your customer's inbox",
                "You decide what to say, and when",
                "Your contacts stay with you, always",
              ].map((t) => (
                <Check key={t}>{t}</Check>
              ))}
            </ul>
          </div>
        </div>
        <p className="mx-auto mt-8 max-w-2xl text-center font-display text-xl font-extrabold leading-snug sm:text-2xl">
          Use social media to <span className="text-brand">find</span>{" "}
          customers. Use email to <span className="text-brand">keep</span> them.
        </p>
      </section>

      {/* WHY EMAIL PAYS */}
      <section className="mt-16 sm:mt-20">
        <SectionTitle
          center
          eyebrow="Why it pays"
          title="The safest way to keep your customers coming back."
        />
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: <IconUsers size={22} />,
              t: "Reach everyone",
              d: "Every message goes to everyone on your list, not just the small slice an algorithm picks.",
            },
            {
              icon: <IconRefresh size={22} />,
              t: "Turn buyers into regulars",
              d: "Announce new stock, offers and updates to people who already know and trust you.",
            },
            {
              icon: <IconSparkle size={22} />,
              t: "Promote without paying per click",
              d: "Once you have the list, every campaign costs a fraction of running ads again and again.",
            },
            {
              icon: <IconMail size={22} />,
              t: "See what works",
              d: "Track deliveries, opens and clicks, then send more of what your customers respond to.",
            },
          ].map((c) => (
            <div
              key={c.t}
              className="rounded-xl border border-line/60 bg-surface p-6 shadow-card"
            >
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-soft text-brand">
                {c.icon}
              </span>
              <h3 className="mt-4 font-display text-lg font-extrabold leading-tight">
                {c.t}
              </h3>
              <p className="mt-2 text-sm leading-6 text-mute">{c.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* PRODUCT: DASHBOARD */}
      <section className="mt-16 grid items-center gap-10 sm:mt-24 lg:grid-cols-2 lg:gap-16">
        <div>
          <SectionTitle
            eyebrow="Meet PadiMail"
            title="Every email, open and click, in one dashboard."
            body="No guessing. Open PadiMail and see exactly what's sending, what arrived and who's engaging."
          />
          <ul className="mt-6 space-y-3.5">
            <Check>
              <b>Live sending view:</b> see campaigns sending right now and your
              speed per hour and per day.
            </Check>
            <Check>
              <b>Delivery at a glance:</b> sent, queued, failed and delivery
              rate, all in one place.
            </Check>
            <Check>
              <b>Opens and clicks:</b> unique open and click rates for every
              tracked email.
            </Check>
            <Check>
              <b>Organised contacts:</b> keep customers in groups; unsubscribed
              contacts are skipped for you.
            </Check>
            <Check>
              <b>Clear charts:</b> emails per day and the last 24 hours, over 7,
              30 or 90 days.
            </Check>
          </ul>
          <button
            type="button"
            onClick={openRequest}
            className="group mt-8 inline-flex items-center gap-2 text-[15px] font-bold text-brand transition-colors hover:text-brand-dark"
          >
            I want this dashboard
            <span
              aria-hidden
              className="transition-transform group-hover:translate-x-1"
            >
              →
            </span>
          </button>
        </div>
        <Shot
          scrollable
          src="/padimail/dashboard.webp"
          alt="Full PadiMail dashboard with charts of emails per day and the last 24 hours"
          width={1000}
          height={1413}
        />
      </section>

      {/* PRODUCT: EMAIL BUILDER */}
      <section className="mt-16 grid items-center gap-10 sm:mt-24 lg:grid-cols-2 lg:gap-16">
        <Shot
          scrollable
          className="order-2 lg:order-1"
          src="/padimail/email-builder.webp"
          alt="PadiMail email builder with a visual editor, personalisation buttons and a finished promotional email"
          width={1000}
          height={1182}
        />
        <div className="order-1 lg:order-2">
          <SectionTitle
            eyebrow="Email builder"
            title="Emails that look like your brand. No code needed."
            body="Write, style and send professional emails the way you'd write a document, or switch to HTML when you want total control."
          />
          <ul className="mt-6 space-y-3.5">
            <Check>
              <b>Visual editor:</b> headings, lists, links, images and
              call-to-action buttons in a click.
            </Check>
            <Check>
              <b>HTML mode:</b> paste your own design whenever you like.
            </Check>
            <Check>
              <b>Personal touch:</b> greet people by first name, full name or
              email, with a fallback if a name is missing.
            </Check>
            <Check>
              <b>Unsubscribe link built in:</b> add it with one click so every
              email stays respectful and professional.
            </Check>
          </ul>
          <button
            type="button"
            onClick={openRequest}
            className="group mt-8 inline-flex items-center gap-2 text-[15px] font-bold text-brand transition-colors hover:text-brand-dark"
          >
            I want to send emails like this
            <span
              aria-hidden
              className="transition-transform group-hover:translate-x-1"
            >
              →
            </span>
          </button>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section id="how" className="mt-16 scroll-mt-24 sm:mt-24">
        <SectionTitle
          center
          eyebrow="How it works"
          title="From request to first campaign in four steps."
        />
        <ol className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[
            {
              t: "Tell us what you need",
              d: "Tap any “Get my PadiMail” button. The request form opens already filled in for bulk email software. Just add your details.",
            },
            {
              t: "Get your personal quote",
              d: "We review your request and send a clear quote, usually within a day or two.",
            },
            {
              t: "Pay securely, we build",
              d: "Pay through a secure payment link and we set up PadiMail around your business.",
            },
            {
              t: "Start sending",
              d: "Add your contacts, design your first email and press send. Your list is finally yours.",
            },
          ].map((s, i) => (
            <li
              key={s.t}
              className="relative rounded-xl border border-line/60 bg-surface p-6 shadow-card"
            >
              <span className="grid h-11 w-11 place-items-center rounded-full bg-brand font-display text-lg font-extrabold text-white shadow-brand">
                {i + 1}
              </span>
              <h3 className="mt-4 font-display text-lg font-extrabold leading-tight">
                {s.t}
              </h3>
              <p className="mt-2 text-sm leading-6 text-mute">{s.d}</p>
            </li>
          ))}
        </ol>
        <div className="mt-8 flex justify-center">
          <button type="button" onClick={openRequest} className={primaryBtn}>
            <IconSend size={17} />
            Start my request
            <span
              aria-hidden
              className="transition-transform group-hover:translate-x-1"
            >
              →
            </span>
          </button>
        </div>
      </section>

      {/* SCALE */}
      <section className="relative mt-16 overflow-hidden rounded-xl bg-gradient-to-br from-brand to-brand-dark px-6 py-10 text-white sm:mt-24 sm:px-10 sm:py-12">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full bg-white/10"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-24 right-40 hidden h-48 w-48 rounded-full bg-white/5 sm:block"
        />
        <div className="relative grid items-center gap-8 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em]">
              <IconServer size={13} /> Built to scale
            </p>
            <h2 className="mt-3 font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
              Send 500,000+ emails a month if you want to.
            </h2>
            <p className="mt-3 max-w-lg text-[15px] leading-7 text-white/85">
              Start with a few hundred contacts and grow into hundreds of
              thousands. Your volume is set by your sending (SMTP) limits, so
              you can scale at the pace your business does.
            </p>
            <p className="mt-4 max-w-lg text-xs leading-5 text-white/65">
              Good to know: sending providers also set rules on the kind of mail
              they allow and may pause accounts that break them, so we help you
              set up for the email you plan to send.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-3 text-center">
            {[
              ["750", "emails / hour"],
              ["18,000", "emails / day"],
              ["540,000", "in 30 days"],
            ].map(([n, l]) => (
              <div
                key={l}
                className="rounded-xl bg-white/10 px-2 py-4 ring-1 ring-inset ring-white/15"
              >
                <p className="font-display text-xl font-extrabold sm:text-2xl">
                  {n}
                </p>
                <p className="text-[11px] leading-tight text-white/75">{l}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="mt-16 sm:mt-24">
        <SectionTitle
          center
          eyebrow="Questions"
          title="Good questions, straight answers."
        />
        <div className="mx-auto mt-8 max-w-3xl space-y-3">
          {FAQ.map((f) => (
            <details
              key={f.q}
              className="group rounded-xl border border-line/60 bg-surface px-5 shadow-card open:border-brand/40"
            >
              <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 py-3 font-display text-base font-bold [&::-webkit-details-marker]:hidden">
                {f.q}
                <span
                  aria-hidden
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-soft text-brand transition-transform group-open:rotate-45"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </span>
              </summary>
              <p className="pb-5 text-sm leading-7 text-mute">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* NOT FOR EMAIL: WEBSITES */}
      <section className="mt-16 sm:mt-24">
        <div className="rounded-xl border border-line/60 bg-surface p-6 shadow-card sm:p-10">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <SectionTitle
              eyebrow="Not looking for email?"
              title="We build websites too."
              body="Padisite is built around websites. Pick a style you love and we'll design your site to match it, or tell us what you have in mind."
            />
            <Link
              to="/"
              className="group inline-flex shrink-0 items-center gap-1.5 text-sm font-bold text-brand transition-colors hover:text-brand-dark"
            >
              Browse all website styles
              <span
                aria-hidden
                className="transition-transform group-hover:translate-x-1"
              >
                →
              </span>
            </Link>
          </div>
          {websites.loading && !websites.data ? (
            <div className="mt-8">
              <WebsiteGridSkeleton />
            </div>
          ) : websites.data?.items.length ? (
            <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-3">
              {websites.data.items.slice(0, 3).map((w) => (
                <WebsiteCard key={w.id} website={w} />
              ))}
            </div>
          ) : null}
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to="/"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-brand px-5 text-sm font-semibold text-white shadow-brand hover:opacity-90"
            >
              <IconGlobe size={16} /> Browse website styles
            </Link>
            <Link
              to="/domains"
              className="inline-flex min-h-[44px] items-center rounded-full border border-line bg-surface px-5 text-sm font-semibold hover:border-brand/40 hover:bg-brand-soft"
            >
              Domains
            </Link>
            <Link
              to="/hosting"
              className="inline-flex min-h-[44px] items-center rounded-full border border-line bg-surface px-5 text-sm font-semibold hover:border-brand/40 hover:bg-brand-soft"
            >
              Hosting
            </Link>
          </div>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="relative mt-16 overflow-hidden rounded-xl bg-gradient-to-br from-[#12201F] to-brand-dark px-6 py-12 text-center text-white sm:mt-24 sm:px-10 sm:py-16">
        <div
          aria-hidden
          className="pointer-events-none absolute -left-16 -top-20 h-64 w-64 rounded-full bg-white/5"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-24 -right-10 h-64 w-64 rounded-full bg-brand/30"
        />
        <div className="relative mx-auto max-w-2xl">
          <h2 className="text-balance font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
            Don&rsquo;t wait for a ban to build your list.
          </h2>
          <p className="mt-4 text-base leading-7 text-white/80">
            Every day without an email list is a day your customers can slip
            away. Tell us about your business and get a personal PadiMail quote.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <button type="button" onClick={openRequest} className={primaryBtn}>
              <IconSend size={17} />
              Get my PadiMail
              <span
                aria-hidden
                className="transition-transform group-hover:translate-x-1"
              >
                →
              </span>
            </button>
          </div>
          <p className="mt-5 inline-flex items-center justify-center gap-1.5 text-xs text-white/65">
            <IconLock size={13} /> Your details are only used to prepare your
            quote.
          </p>
        </div>
      </section>

      <CustomRequestModal
        open={open}
        onClose={() => setOpen(false)}
        initial={PADIMAIL_INITIAL}
        extraProjectTypes={[PADIMAIL_PROJECT_TYPE]}
        badge="PadiMail · Bulk email software"
        heading="Tell us about your email needs"
        descriptionLabel="Tell us about your business and what you want to send"
        descriptionPlaceholder="Your business, roughly how many contacts you have, how often you want to email them…"
        projectNameLabel="Project name"
        submitLabel="Request my PadiMail quote"
      />
    </div>
  );
}

