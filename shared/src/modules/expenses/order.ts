import type { MonthBillView } from './types';

/** Sorts a month's bills by due date, then name, then id. */
export const byDueDateNameId = (
  a: Pick<MonthBillView, 'id' | 'name' | 'dueDate'>,
  b: Pick<MonthBillView, 'id' | 'name' | 'dueDate'>,
): number =>
  a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
