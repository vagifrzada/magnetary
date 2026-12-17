import { useId, useState, type ReactNode } from 'react';
import { useT } from '../lib/i18n';
import { messages } from './messages';

type ArchivedGroupProps = {
  count: number;
  /** What the fold is called; "Archived" ("Arxivdə") unless the rows are hidden for another reason. */
  label?: string;
  /** Spaces the list items, for rows that are tiles of their own. */
  listClassName?: string;
  /** The archived rows (list items); they are only rendered while the group is open. */
  children: ReactNode;
};

/** The "Archived (n)" fold under a list: closed until opened, and a real button for the keyboard. */
export function ArchivedGroup({ count, label, listClassName, children }: ArchivedGroupProps) {
  const t = useT(messages);
  const [open, setOpen] = useState(false);
  const listId = useId();

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
        className="flex min-h-12 w-full items-center gap-2 px-1 text-left text-base font-semibold text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className={`size-4 shrink-0 text-teal transition-transform ${open ? 'rotate-90' : ''}`}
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
        {`${label ?? t.archived} (${count})`}
      </button>
      <ul id={listId} hidden={!open} className={listClassName}>
        {open && children}
      </ul>
    </div>
  );
}
