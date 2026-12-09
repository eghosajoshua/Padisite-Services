/**
 * A read-only link with a Copy button. Used for every copyable payment link
 * (custom-request and marketplace initial/final payment links)
 * so they behave and look the same everywhere.
 */
import { Button, Input } from "./ui";
import { useEffect, useRef, useState } from "react";
import { useToast } from "../context/ToastContext";
import { copyText } from "../lib/clipboard";

export function CopyLinkRow({
  label,
  url,
  resolveUrl,
  resolveOnMount = false,
  toastLabel,
  hint,
}: {
  label: string;
  url: string;
  resolveUrl?: () => Promise<string>;
  resolveOnMount?: boolean;
  /** Used in the toast, e.g. "Final payment" -> "Final payment link copied". */
  toastLabel?: string;
  hint?: string;
}) {
  const toast = useToast();
  const [displayUrl, setDisplayUrl] = useState(url);
  const [busy, setBusy] = useState(false);
  const name = toastLabel ?? label;
  const resolveUrlRef = useRef(resolveUrl);
  resolveUrlRef.current = resolveUrl;

  useEffect(() => {
    if (!resolveOnMount || !resolveUrlRef.current) return;
    let active = true;
    setBusy(true);
    resolveUrlRef
      .current()
      .then((nextUrl) => {
        if (active) setDisplayUrl(nextUrl);
      })
      .catch(() => {
        if (active)
          toast("error", `Could not create the ${name.toLowerCase()} link`);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [resolveOnMount, name, toast]);

  return (
    <div>
      <div className="flex items-end gap-2">
        <Input
          label={label}
          className="min-w-0 flex-1"
          value={displayUrl}
          readOnly
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button
          type="button"
          variant="secondary"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const nextUrl = resolveUrl ? await resolveUrl() : displayUrl;
              setDisplayUrl(nextUrl);
              const ok = await copyText(nextUrl);
              toast(
                ok ? "success" : "error",
                ok
                  ? `${name} link copied`
                  : `Could not copy the ${name.toLowerCase()} link`,
              );
            } catch (cause) {
              toast(
                "error",
                cause instanceof Error
                  ? cause.message
                  : `Could not create the ${name.toLowerCase()} link`,
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          Copy
        </Button>
      </div>
      {hint && <p className="mt-1 text-xs text-mute">{hint}</p>}
    </div>
  );
}
