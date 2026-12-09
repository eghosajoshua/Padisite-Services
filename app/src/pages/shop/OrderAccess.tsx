/**
 * Guest development-request access and email link recovery.
 */
import { FormEvent, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../../api/client";
import { useFetch } from "../../hooks/useFetch";
import {
  Alert,
  Button,
  EmptyState,
  Input,
  Skeleton,
} from "../../components/ui";
import { OrderItems, OrderSummary } from "../../components/OrderView";
import { fieldErr } from "../auth/AuthShell";
import {
  IconClock,
  IconLock,
  IconMail,
  IconSearch,
  IconCheck,
} from "../../components/icons";

/** Secure guest order page opened from an emailed access link. */
export function OrderAccess() {
  const token = useSearchParams()[0].get("token") ?? "";
  const { data, error, loading } = useFetch<{ order: any }>(
    token
      ? `/development-requests/access?token=${encodeURIComponent(token)}`
      : null,
  );
  if (loading)
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-8">
        <Skeleton className="h-28" />
        <Skeleton className="h-40" />
      </div>
    );
  if (!token || error || !data)
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <EmptyState
          title="This link has expired"
          body="Request links can be refreshed by email. Enter the address used for your project."
          action={
            <Link to="/find-request">
              <Button>Get a new link</Button>
            </Link>
          }
        />
      </div>
    );
  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-8">
      <h1 className="text-2xl font-bold">Your development request</h1>
      <OrderSummary order={data.order} />
      {data.order.status === "refunded" ? (
        <Alert kind="info">
          This request has been refunded. Project updates are{" "}
          {data.order.customer_access ? "still enabled" : "disabled"}.
        </Alert>
      ) : data.order.status !== "paid" ? (
        <Alert kind="info">
          This request is {data.order.status}. Work begins after payment is
          confirmed.
        </Alert>
      ) : null}
      <OrderItems order={data.order} />
      <Alert kind="info">
        Want everything in one place? Use the "set a password" email we sent
        you, or{" "}
        <Link className="font-semibold underline" to="/register">
          create an account
        </Link>{" "}
        with the same email.
      </Alert>
    </div>
  );
}

export function FindOrder() {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api("/development-requests/request-access", {
        method: "POST",
        body: { email },
      });
      setDone(true);
    } catch (x) {
      setErr(x as ApiError);
    } finally {
      setBusy(false);
    }
  }
  const points = [
    {
      icon: <IconMail size={18} />,
      t: "Check your inbox",
      d: "We email secure links to your recent development requests.",
    },
    {
      icon: <IconClock size={18} />,
      t: "Links last 72 hours",
      d: "Need another? Come back and request a fresh one.",
    },
    {
      icon: <IconLock size={18} />,
      t: "No password needed",
      d: "The link opens your request directly and safely.",
    },
  ];
  return (
    <div className="mx-auto grid w-full max-w-5xl animate-fade-up items-center gap-8 px-4 py-10 sm:py-16 lg:grid-cols-[1fr_440px] lg:gap-14">
      <div>
        <span className="grid h-14 w-14 place-items-center rounded-xl bg-brand text-white shadow-brand shrink-0">
          <IconSearch size={26} />
        </span>
        <h1 className="mt-5 text-3xl font-extrabold sm:text-4xl">
          Find my development request
        </h1>
        <p className="mt-2 max-w-md text-sm leading-6 text-mute sm:text-base">
          Submitted a request without an account? Enter the email you used and
          we’ll send you a secure link to view your project.
        </p>
        <ul className="mt-7 hidden space-y-4 lg:block">
          {points.map((p) => (
            <li key={p.t} className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
                {p.icon}
              </span>
              <span>
                <span className="block text-sm font-bold">{p.t}</span>
                <span className="text-sm text-mute">{p.d}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-xl border border-line/70 bg-surface p-6 shadow-lg sm:p-8">
        {done ? (
          <div className="text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-100 text-emerald-700 shrink-0">
              <IconCheck size={26} />
            </span>
            <h2 className="mt-4 text-xl font-bold">Check your email</h2>
            <p className="mt-2 text-sm leading-6 text-mute">
              If <b className="text-ink">{email}</b> has purchases, links are on
              their way. They expire in 72 hours.
            </p>
            <Button
              variant="secondary"
              className="mt-5 w-full"
              onClick={() => {
                setDone(false);
                setEmail("");
              }}
            >
              Use a different email
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <div>
              <h2 className="text-lg font-bold">Enter your email</h2>
              <p className="text-sm text-mute">
                The one you used when you submitted your request.
              </p>
            </div>
            {err && !err.fields && <Alert>{err.message}</Alert>}
            <Input
              label="Email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={fieldErr(err, "email")}
              required
            />
            <Button
              type="submit"
              loading={busy}
              className="w-full !min-h-[52px] text-base"
            >
              <IconMail size={18} /> Email me my links
            </Button>
            <p className="text-center text-xs text-mute">
              Have an account?{" "}
              <Link
                to="/login"
                className="font-semibold text-brand hover:underline"
              >
                Sign in
              </Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
