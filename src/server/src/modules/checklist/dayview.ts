import type { DayItemView, SubItemView } from '@magnetary/shared';

export type DayItem = {
  id: string;
  createdFor: string;
  text: string;
  completedOn: string | null;
  position: number;
  /** The template item the row was copied from; null for a one-off to-do. */
  templateItemId: string | null;
  subItems?: SubItemView[];
};

/**
 * The checklist of one day. Own items were created for `date`. Carried items were created earlier and are still
 * pending on `date` (open, or ticked on `date` or later); they never appear on a day after `today`. An item counts
 * as done only on the day it was ticked, so it still shows open on the days it was pending. Only one-off to-dos carry:
 * a template to-do stays on its own day.
 */
export function dayView(items: DayItem[], date: string, today: string): DayItemView[] {
  const carriedAllowed = date <= today;
  const own: DayItem[] = [];
  const carried: DayItem[] = [];
  for (const item of items) {
    if (item.createdFor === date) own.push(item);
    else if (
      carriedAllowed &&
      item.templateItemId === null &&
      item.createdFor < date &&
      (item.completedOn === null || item.completedOn >= date)
    ) {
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
    templateItemId: item.templateItemId,
    preview: false,
    ...(item.subItems?.length ? { subItems: item.subItems } : {}),
  }));
}
