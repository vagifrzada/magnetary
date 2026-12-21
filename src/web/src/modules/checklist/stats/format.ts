import { addDays, type HabitCellState } from '@magnetary/shared';
import { formatWeekdayLong } from '../../../lib/format';

/** 0.875 → '88%'. */
export const percent = (fraction: number) => `${Math.round(fraction * 100)}%`;

/** 450 → '07:30'. */
export function clockTime(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

/** An ISO weekday (1 Monday … 7 Sunday) by name: 2 → 'Tuesday'. */
export const weekdayName = (weekday: number) => formatWeekdayLong(addDays('2026-12-14', weekday - 1));

/** Change in percentage points, with a typographic minus: 0.08 → '+8', -0.05 → '−5'. */
export function signedPoints(change: number): string {
  const points = Math.round(change * 100);
  return points === 0 ? '0' : points > 0 ? `+${points}` : `−${-points}`;
}

/** A share done as one of five fills, 0 (nothing) to 4 (all). */
export function level(fraction: number): 0 | 1 | 2 | 3 | 4 {
  if (fraction >= 1) return 4;
  if (fraction >= 2 / 3) return 3;
  if (fraction >= 1 / 3) return 2;
  return fraction > 0 ? 1 : 0;
}

/** The fill of a score or done rate: teal, lighter for less done. */
export const LEVEL_FILL: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-ink/8',
  1: 'bg-teal/25',
  2: 'bg-teal/45',
  3: 'bg-teal/70',
  4: 'bg-teal',
};

/** How a habit's day looks. Partial days take their fill from the credit, see `habitCellClass`. */
const STATE_CLASS: Record<HabitCellState, string> = {
  done: 'bg-teal',
  partial: '',
  rest: 'bg-track',
  miss: 'ring-[1.5px] ring-inset ring-ink/30',
  pending: 'border-[1.5px] border-dashed border-ink/35',
  not_due: 'bg-ink/4',
  none: '',
};

export function habitCellClass(state: HabitCellState, credit: number): string {
  return state === 'partial' ? LEVEL_FILL[level(credit)] : STATE_CLASS[state];
}
