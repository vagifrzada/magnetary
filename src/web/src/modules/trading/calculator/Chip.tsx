import type { ReactNode } from 'react';

/** A small shortcut that fills a field; it reaches past its pill, so a finger has 44 px. */
export function Chip({ picked, onPick, children }: { picked: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      onClick={onPick}
      className={`num num-public relative h-8 rounded-full px-2.5 text-xs font-semibold outline-offset-2 after:absolute after:inset-x-0 after:-inset-y-1.5 focus-visible:outline-2 focus-visible:outline-teal ${
        picked ? 'bg-ink text-white' : 'bg-mist text-ink'
      }`}
    >
      {children}
    </button>
  );
}
