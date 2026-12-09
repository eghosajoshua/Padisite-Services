/**
 * Reminder to check spam when an email is expected.
 */
export function SpamFolderNotice() {
  return (
    <div
      role="note"
      className="flex gap-3 rounded-xl border border-signal bg-signal p-4 text-[#12201F]"
    >
      <svg
        aria-hidden="true"
        className="mt-0.5 h-5 w-5 shrink-0 text-[#12201F]"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3.75 6.75h16.5v10.5H3.75zM4.5 7.5 12 13l7.5-5.5"
        />
      </svg>
      <p className="text-sm leading-6">
        <span className="font-semibold">Not in your inbox?</span> Take a quick
        look in your spam or junk folder.
      </p>
    </div>
  );
}
