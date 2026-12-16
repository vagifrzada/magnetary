/** A transaction's note on a soft chip in full-strength text, so it stands out from the gray details beside it. */
export function NoteChip({ children }: { children: string }) {
  return (
    <span className="flex max-w-full min-w-0 items-center gap-1 rounded-full bg-mist px-2 py-0.5 text-xs font-medium text-ink">
      <svg
        width="12"
        height="12"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0"
      >
        <path d="M4.5 3.5h11a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H9l-3.5 3v-3h-1a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Z" />
      </svg>
      <span className="truncate">{children}</span>
    </span>
  );
}
