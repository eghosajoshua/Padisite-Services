/**
 * 404 page.
 */
import { Link, useNavigate } from "react-router-dom";
import { Button } from "../components/ui";

const SHORTCUTS = [
  { to: "/", label: "Home" },
  { to: "/domains", label: "Domains" },
  { to: "/hosting", label: "Hosting" },
  { to: "/find-request", label: "Find my request" },
];

export default function NotFound() {
  const nav = useNavigate();
  return (
    <div className="relative mx-auto flex min-h-[65vh] max-w-2xl flex-col items-center justify-center overflow-hidden px-4 py-16 text-center">
      {/* Oversized backdrop numerals */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 grid place-items-center"
      >
        <span className="select-none font-display text-[11rem] font-extrabold leading-none tracking-tighter text-brand-soft sm:text-[17rem]">
          404
        </span>
      </div>

      <div className="relative">
        <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.14em] text-brand-dark shadow-sm">
          <span
            aria-hidden
            className="h-1.5 w-1.5 rounded-full bg-signal shrink-0"
          />
          Error 404
        </span>
        <h1 className="mt-5 font-display text-3xl font-extrabold leading-tight sm:text-5xl">
          This page took a wrong turn
        </h1>
        <p className="mx-auto mt-4 max-w-md text-base leading-7 text-mute">
          The page you're looking for doesn't exist, or it has moved. Check the
          address, or head back to something that does.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link to="/">
            <Button>Home</Button>
          </Link>
          <Button variant="secondary" onClick={() => nav(-1)}>
            Go back
          </Button>
        </div>
        <nav
          aria-label="Helpful links"
          className="mt-10 flex flex-wrap justify-center gap-2"
        >
          {SHORTCUTS.map((s) => (
            <Link
              key={s.to}
              to={s.to}
              className="rounded-full border border-line bg-surface/80 px-4 py-2 text-sm font-semibold backdrop-blur transition-colors hover:bg-brand-soft"
            >
              {s.label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
