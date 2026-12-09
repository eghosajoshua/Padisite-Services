import { copyText } from "../lib/clipboard";
import { useToast } from "../context/ToastContext";

export function CopyReference({
  reference,
  className = "",
}: {
  reference?: string | null;
  className?: string;
}) {
  const toast = useToast();
  if (!reference) return null;

  return (
    <button
      type="button"
      className={`inline-flex items-center gap-1 rounded-sm hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${className}`}
      title="Copy reference"
      aria-label={`Copy reference ${reference}`}
      onClick={async (event) => {
        event.stopPropagation();
        const ok = await copyText(reference);
        toast(
          ok ? "success" : "error",
          ok ? "Reference copied" : "Could not copy the reference",
        );
      }}
    >
      <span>{reference}</span>
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="8" y="8" width="12" height="12" rx="2" />
        <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
      </svg>
    </button>
  );
}
