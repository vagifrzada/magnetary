import { motion, useReducedMotion } from 'motion/react';
import { useId, type ReactNode } from 'react';

type CheckRowProps = {
  checked: boolean;
  onToggle(): void;
  label: string;
  /** Right-aligned detail such as an amount or "Overdue". */
  meta?: ReactNode;
  /** Quiet note under the label, such as "from Dec 7". */
  tag?: string;
  /** Keeps a long label on one line, cut with an ellipsis; the full text is still its accessible name. */
  truncate?: boolean;
  /** A smaller row with a smaller box, for a sub-item under its to-do. */
  compact?: boolean;
};

/** A to-do or bill row: ticking it draws the check, strikes the label through and lets the row settle. */
export function CheckRow({ checked, onToggle, label, meta, tag, truncate = false, compact = false }: CheckRowProps) {
  const reduceMotion = useReducedMotion();
  const labelId = useId();
  const tagId = useId();
  const metaId = useId();
  const hasMeta = meta !== undefined && meta !== null;
  const describedBy = [tag ? tagId : null, hasMeta ? metaId : null].filter(Boolean).join(' ');

  return (
    <motion.button
      layout="position"
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-labelledby={labelId}
      aria-describedby={describedBy || undefined}
      onClick={onToggle}
      className={`flex w-full items-center gap-3 rounded-xl px-2 text-left outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/5 ${
        compact ? 'min-h-10 py-1.5' : 'min-h-12 py-2.5'
      }`}
    >
      <span
        aria-hidden="true"
        className={`relative shrink-0 border-2 border-ink transition-colors duration-200 ${
          compact ? 'size-[18px] rounded-[6px]' : 'size-[22px] rounded-[7px]'
        } ${checked ? 'bg-ink' : ''}`}
      >
        <svg
          viewBox="0 0 20 20"
          fill="none"
          className={`absolute inset-0 size-full ${checked ? 'text-white' : 'text-transparent'}`}
        >
          <motion.path
            d="M5 10.5 8.5 14 15 6.5"
            stroke="currentColor"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={false}
            animate={{ pathLength: checked ? 1 : 0 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
          />
        </svg>
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          id={labelId}
          className={`${compact ? 'text-[15px]' : 'text-base'} transition-colors duration-200 ${truncate ? 'truncate' : ''} ${
            checked ? 'text-ink/72 line-through decoration-ink/72' : 'text-ink'
          }`}
        >
          {label}
        </span>
        {tag && (
          <span id={tagId} className="text-sm text-ink/72">
            {tag}
          </span>
        )}
      </span>
      {hasMeta && (
        <span id={metaId} className="num shrink-0 text-sm text-ink">
          {meta}
        </span>
      )}
    </motion.button>
  );
}
