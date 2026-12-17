// When a period's stored list is filled. Checklist (days) and Expenses (months) both give this toolkit their
// candidates and a store; the rules for past, current and future periods live here once.
import {
  isActiveIn,
  type ListSchedule,
  occurrenceIn,
  type PeriodKind,
  type PeriodState,
  periodState,
} from '@magnetary/shared';

export type ListCandidate = {
  /** The template item a stored row copies; a row is unique per (template item, period). */
  templateItemId: string;
  schedule: ListSchedule;
  /** The later of the template's and the item's start; null while the template is switched off. */
  activeFrom: string | null;
};

export type PeriodListStore<C extends ListCandidate> = {
  kind: PeriodKind;
  /** Every candidate in list order: items not archived, of templates not archived. */
  candidates(): Promise<C[]>;
  /** Stores a row for each candidate that has none in the period (a dropped row counts as one), after the period's
   * other rows, in the given order; idempotent under concurrent calls (unique index, ON CONFLICT DO NOTHING).
   * Returns how many rows it stored. */
  insertMissing(key: string, due: readonly C[]): Promise<number>;
};

export type EnsureMode = 'read' | 'act';
export type EnsureResult<C> = { state: PeriodState; due: C[]; stored: number };

/** The candidates active in the period whose schedule falls in it, in their order. */
export function dueCandidates<C extends ListCandidate>(candidates: readonly C[], kind: PeriodKind, key: string): C[] {
  return candidates.filter(
    (candidate) => isActiveIn(candidate.activeFrom, kind, key) && occurrenceIn(candidate.schedule, key) !== null,
  );
}

/**
 * past: reads and stores nothing. current: stores the missing due rows in either mode. future: 'read' only returns the
 * due candidates (the preview); 'act' stores them too.
 */
export async function ensurePeriod<C extends ListCandidate>(
  store: PeriodListStore<C>,
  key: string,
  today: string,
  mode: EnsureMode,
): Promise<EnsureResult<C>> {
  const state = periodState(store.kind, key, today);
  if (state === 'past') return { state, due: [], stored: 0 };
  const due = dueCandidates(await store.candidates(), store.kind, key);
  if (due.length === 0 || (state === 'future' && mode === 'read')) return { state, due, stored: 0 };
  return { state, due, stored: await store.insertMissing(key, due) };
}
