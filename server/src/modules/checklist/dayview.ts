import type { DayItemView } from '@board/shared';

export type DayItem = {
  id: string;
  createdFor: string;
  text: string;
  completedOn: string | null;
  position: number;
};

/**
 * The checklist of one day. Own items were created for `date`. Carried items were created earlier and are still
 * pending on `date` (open, or ticked on `date` or later); they never appear on a day after `today`. An item counts
 * as done only on the day it was ticked, so it still shows open on the days it was pending.
 */
export function dayView(items: DayItem[], date: string, today: string): DayItemView[] {
  const carriedAllowed = date <= today;
  const own: DayItem[] = [];
  const carried: DayItem[] = [];
  for (const item of items) {
    if (item.createdFor === date) own.push(item);
    else if (carriedAllowed && item.createdFor < date && (item.completedOn === null || item.completedOn >= date)) {
      carried.push(item);
    }
  }
  carried.sort((a, b) => a.createdFor.localeCompare(b.createdFor) || a.position - b.position);
  own.sort((a, b) => a.position - b.position);
  return [...carried, ...own].map((item) => ({
    id: item.id,
    text: item.text,
    done: item.completedOn === date,
    carriedFrom: item.createdFor === date ? null : item.createdFor,
  }));
}
