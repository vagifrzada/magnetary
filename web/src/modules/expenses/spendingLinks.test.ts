import type { TransactionView } from '@magnetary/shared';
import { describe, expect, it } from 'vitest';
import { incomeHref, matchesType, readDay, readType, spendingHref } from './spendingLinks';

describe('spendingHref', () => {
  it('is the month alone when no filter is set', () => {
    expect(spendingHref({ month: '2026-12' })).toBe('/expenses?month=2026-12');
  });

  it('adds each filter that is set, in a fixed order after the month', () => {
    expect(spendingHref({ month: '2026-12', day: '2026-12-06' })).toBe('/expenses?month=2026-12&day=2026-12-06');
    expect(spendingHref({ month: '2026-12', category: 'cat-food' })).toBe('/expenses?month=2026-12&category=cat-food');
    expect(spendingHref({ month: '2026-12', type: 'bill' })).toBe('/expenses?month=2026-12&type=bill');
    expect(spendingHref({ month: '2026-12', type: 'everyday' })).toBe('/expenses?month=2026-12&type=everyday');
    expect(spendingHref({ month: '2026-12', day: '2026-12-06', tx: 'tx-1' })).toBe(
      '/expenses?month=2026-12&day=2026-12-06&tx=tx-1',
    );
    expect(spendingHref({ month: '2026-12', day: '2026-12-06', category: 'cat-food', type: 'bill', tx: 'tx-1' })).toBe(
      '/expenses?month=2026-12&day=2026-12-06&category=cat-food&type=bill&tx=tx-1',
    );
  });

  it('leaves out a filter that is empty, and encodes an id that needs it', () => {
    expect(spendingHref({ month: '2026-12', day: '', category: '', tx: '' })).toBe('/expenses?month=2026-12');
    expect(spendingHref({ month: '2026-12', category: 'a b&c' })).toBe('/expenses?month=2026-12&category=a+b%26c');
  });

  it('opens the expenses that have no category with category=none', () => {
    expect(spendingHref({ month: '2026-12', category: 'none' })).toBe('/expenses?month=2026-12&category=none');
  });
});

describe('incomeHref', () => {
  it('opens the month’s income on Transactions', () => {
    expect(incomeHref('2026-11')).toBe('/transactions?month=2026-11&kind=income');
  });
});

describe('readDay', () => {
  it('keeps a real day of the month shown', () => {
    expect(readDay('2026-12-06', '2026-12')).toBe('2026-12-06');
    expect(readDay('2026-12-31', '2026-12')).toBe('2026-12-31');
    expect(readDay('2028-02-29', '2028-02')).toBe('2028-02-29');
  });

  it('drops a day of another month', () => {
    expect(readDay('2026-11-30', '2026-12')).toBeNull();
    expect(readDay('2027-12-06', '2026-12')).toBeNull();
  });

  it('drops a day that does not exist, without throwing', () => {
    expect(readDay('2026-12-32', '2026-12')).toBeNull();
    expect(readDay('2026-12-00', '2026-12')).toBeNull();
    expect(readDay('2026-02-29', '2026-02')).toBeNull();
    expect(readDay('2026-04-31', '2026-04')).toBeNull();
  });

  it('drops anything that is not written as a day', () => {
    for (const raw of [null, '', '2026-12', '2026-12-6', '2026-12-06x', 'soon', '2026-12-']) {
      expect(readDay(raw, '2026-12')).toBeNull();
    }
  });
});

describe('readType', () => {
  it('reads bill and everyday', () => {
    expect(readType('bill')).toBe('bill');
    expect(readType('everyday')).toBe('everyday');
  });

  it('reads nothing else', () => {
    for (const raw of [null, '', 'Bill', 'bills', 'other', 'all']) expect(readType(raw)).toBeNull();
  });
});

describe('matchesType', () => {
  const row = (billId: string | null) => ({ billId }) as TransactionView;

  it('lets every row through without a type', () => {
    expect(matchesType(row('bill-1'), null)).toBe(true);
    expect(matchesType(row(null), null)).toBe(true);
  });

  it('takes a row with a billId as a bill and one without as everyday', () => {
    expect(matchesType(row('bill-1'), 'bill')).toBe(true);
    expect(matchesType(row(null), 'bill')).toBe(false);
    expect(matchesType(row('bill-1'), 'everyday')).toBe(false);
    expect(matchesType(row(null), 'everyday')).toBe(true);
  });
});
