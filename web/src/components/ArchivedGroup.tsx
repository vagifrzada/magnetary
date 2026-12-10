import { useId, useState, type ReactNode } from 'react';

type ArchivedGroupProps = {
  count: number;
  /** What the fold is called; "Archived" unless the rows are hidden for another reason. */
  label?: string;
  /** The archived rows (list items); they are only rendered while the group is open. */
  children: ReactNode;
};

/** The "Archived (n)" fold under a list: closed until opened, and a real button for the keyboard. */
export function ArchivedGroup({ count, label = 'Archived', children }: ArchivedGroupProps) {
  const [open, setOpen] = useState(false);
  const listId = useId();

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
        className="flex min-h-12 w-full items-center gap-2 px-2 text-left text-base font-medium text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className={`size-4 shrink-0 text-caspian transition-transform ${open ? 'rotate-90' : ''}`}
        >
          <path
            d="m7 4 6 6-6 6"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {`${label} (${count})`}
      </button>
      <ul id={listId} hidden={!open}>
        {open && children}
      </ul>
    </div>
  );
}
