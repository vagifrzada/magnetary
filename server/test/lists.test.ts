import type { ListSchedule, PeriodKind } from '@magnetary/shared';
import { describe, expect, it } from 'vitest';
import { dueCandidates, ensurePeriod, type ListCandidate, type PeriodListStore } from '../src/lists/ensure';

const daily: ListCandidate = { templateItemId: 'daily', schedule: { kind: 'daily' }, activeFrom: '2026-12-08' };
const weekends: ListCandidate = {
  templateItemId: 'weekends',
  schedule: { kind: 'weekends' },
  activeFrom: '2026-12-08',
};
const off: ListCandidate = { templateItemId: 'off', schedule: { kind: 'daily' }, activeFrom: null };
const late: ListCandidate = { templateItemId: 'late', schedule: { kind: 'daily' }, activeFrom: '2026-12-10' };
const dayCandidates = [daily, weekends, off, late];

function fakeStore<C extends ListCandidate>(kind: PeriodKind, candidates: C[], storedCount = 1) {
  const calls: string[] = [];
  const inserted: { key: string; due: readonly C[] }[] = [];
  const store: PeriodListStore<C> = {
    kind,
    async candidates() {
      calls.push('candidates');
      return candidates;
    },
    async insertMissing(key, due) {
      calls.push('insertMissing');
      inserted.push({ key, due });
      return storedCount;
    },
  };
  return { store, calls, inserted };
}

describe('ensurePeriod', () => {
  it('stores the due items of the current period, on a read too', async () => {
    const { store, inserted } = fakeStore('day', dayCandidates, 3);
    const result = await ensurePeriod(store, '2026-12-08', '2026-12-08', 'read');
    expect(inserted).toEqual([{ key: '2026-12-08', due: [daily] }]);
    expect(result).toEqual({ state: 'current', due: [daily], stored: 3 });
  });

  it('never reads or stores a past period, even when acting', async () => {
    const { store, calls } = fakeStore('day', dayCandidates);
    const result = await ensurePeriod(store, '2026-12-07', '2026-12-08', 'act');
    expect(calls).toEqual([]);
    expect(result).toEqual({ state: 'past', due: [], stored: 0 });
  });

  it('previews a future period on a read and stores it when acting', async () => {
    const read = fakeStore('day', dayCandidates);
    expect(await ensurePeriod(read.store, '2026-12-12', '2026-12-08', 'read')).toEqual({
      state: 'future',
      due: [daily, weekends, late],
      stored: 0,
    });
    expect(read.calls).toEqual(['candidates']);

    const act = fakeStore('day', dayCandidates, 3);
    expect(await ensurePeriod(act.store, '2026-12-12', '2026-12-08', 'act')).toEqual({
      state: 'future',
      due: [daily, weekends, late],
      stored: 3,
    });
    expect(act.inserted).toEqual([{ key: '2026-12-12', due: [daily, weekends, late] }]);
  });

  it('stores nothing when no candidate is due', async () => {
    const { store, calls } = fakeStore('day', [off]);
    expect(await ensurePeriod(store, '2026-12-08', '2026-12-08', 'read')).toEqual({
      state: 'current',
      due: [],
      stored: 0,
    });
    expect(calls).toEqual(['candidates']);
  });

  it('rejects a key of the wrong kind', async () => {
    const { store } = fakeStore('day', dayCandidates);
    await expect(ensurePeriod(store, '2026-12', '2026-12-08', 'read')).rejects.toThrow(RangeError);
  });
});

describe('dueCandidates', () => {
  it('leaves out switched-off, not-yet-started and non-matching candidates', () => {
    expect(dueCandidates(dayCandidates, 'day', '2026-12-09')).toEqual([daily]);
    expect(dueCandidates(dayCandidates, 'day', '2026-12-10')).toEqual([daily, late]);
    expect(dueCandidates(dayCandidates, 'day', '2026-12-13')).toEqual([daily, weekends, late]);
    expect(dueCandidates(dayCandidates, 'day', '2026-12-07')).toEqual([]);
  });

  it('works for months: a yearly item is due only in its month', () => {
    const monthly: ListCandidate = {
      templateItemId: 'monthly',
      schedule: { kind: 'monthly', day: 31 } satisfies ListSchedule,
      activeFrom: '2026-12-01',
    };
    const yearly: ListCandidate = {
      templateItemId: 'yearly',
      schedule: { kind: 'yearly', month: 1, day: 1 } satisfies ListSchedule,
      activeFrom: '2026-12-01',
    };
    expect(dueCandidates([monthly, yearly], 'month', '2027-01')).toEqual([monthly, yearly]);
    expect(dueCandidates([monthly, yearly], 'month', '2027-02')).toEqual([monthly]);
  });
});
