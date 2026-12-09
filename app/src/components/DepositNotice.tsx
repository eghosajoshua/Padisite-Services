/**
 * Short notice explaining the development deposit / final payment split.
 */
import { useSettings } from "../context/SettingsContext";
import { IconDollar } from "./icons";

export function DepositNotice({ className = "" }: { className?: string }) {
  const { deposit_percent } = useSettings();
  if (!deposit_percent) return null;

  return (
    <aside
      aria-label="Website deposit option"
      className={`flex items-start gap-3 rounded-xl border border-brand-dark bg-brand-dark px-4 py-3.5 text-sm text-white shadow-sm ${className}`}
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/15 text-white">
        <IconDollar size={18} />
      </span>
      <div className="min-w-0">
        <p className="font-bold">
          Start your website with only {deposit_percent}% upfront
        </p>
        <p className="mt-0.5 text-white/85">
          Pay the remaining balance later, or pay in full at checkout.
        </p>
      </div>
    </aside>
  );
}
