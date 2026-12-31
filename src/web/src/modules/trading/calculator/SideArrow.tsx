import type { TradeSide } from '@magnetary/shared';

/** Where the price has to go: up for a long, down for a short. */
export function SideArrow({ side }: { side: TradeSide }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 shrink-0" fill="none" stroke="currentColor">
      <path
        d={side === 'long' ? 'M4 12l8-8M6 4h6v6' : 'M4 4l8 8M12 6v6H6'}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
