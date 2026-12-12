import type { CategoryView } from '@magnetary/shared';
import { describe, expect, it } from 'vitest';
import { computeLimits } from '../src/modules/expenses/limits';
import { createRateBook } from '../src/modules/money/fx/ratebook';

const book = createRateBook([{ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 }]);
const TODAY = '2026-12-08';

const categories: CategoryView[] = [
  {
    id: 'g',
    name: 'Groceries',
    kind: 'expense',
    limitMinor: 50000,
    limitCurrency: 'AZN',
    position: 0,
    archived: false,
  },
  {
    id: 's',
    name: 'Subscriptions',
    kind: 'expense',
    limitMinor: 5000,
    limitCurrency: 'USD',
    position: 1,
    archived: false,
  },
  { id: 'o', name: 'Other', kind: 'expense', limitMinor: null, limitCurrency: null, position: 2, archived: false },
];

function limited(id: string, over: Partial<CategoryView> = {}): CategoryView {
  return {
    id,
    name: id,
    kind: 'expense',
    limitMinor: 10000,
    limitCurrency: 'AZN',
    position: 0,
    archived: false,
    ...over,
  };
}

describe('computeLimits', () => {
  const limits = computeLimits({
    categories,
    expenses: [
      { categoryId: 'g', amountMinor: 42000, currency: 'AZN', date: '2026-12-03' },
      { categoryId: 's', amountMinor: 8500, currency: 'AZN', date: '2026-12-04' },
      { categoryId: 'o', amountMinor: 999, currency: 'AZN', date: '2026-12-04' },
    ],
    unpaidBills: [{ categoryId: 's', amountMinor: 750, currency: 'USD' }],
    rates: book,
    today: TODAY,
  });

  it('covers only categories with a limit and reports spent, remaining and state', () => {
    expect(limits.map((l) => [l.categoryId, l.spentMinor, l.remainingMinor, l.state])).toEqual([
      ['g', 42000, 8000, 'warn'],
      ['s', 5000, -750, 'over'],
    ]);
  });

  it('returns the whole view: name, limit, currency, unpaid bills and ratio', () => {
    expect(limits).toEqual([
      {
        categoryId: 'g',
        name: 'Groceries',
        limitMinor: 50000,
        currency: 'AZN',
        spentMinor: 42000,
        unpaidBillsMinor: 0,
        remainingMinor: 8000,
        ratio: 0.84,
        state: 'warn',
      },
      {
        categoryId: 's',
        name: 'Subscriptions',
        limitMinor: 5000,
        currency: 'USD',
        spentMinor: 5000,
        unpaidBillsMinor: 750,
        remainingMinor: -750,
        ratio: 1,
        state: 'over',
      },
    ]);
  });

  it('orders limits by category position, not by input order', () => {
    const result = computeLimits({
      categories: [limited('b', { position: 5 }), limited('a', { position: 1 }), limited('c', { position: 3 })],
      expenses: [],
      unpaidBills: [],
      rates: book,
      today: TODAY,
    });
    expect(result.map((l) => l.categoryId)).toEqual(['a', 'c', 'b']);
  });

  it('skips archived categories', () => {
    const result = computeLimits({
      categories: [limited('a'), limited('b', { archived: true })],
      expenses: [{ categoryId: 'b', amountMinor: 500, currency: 'AZN', date: '2026-12-02' }],
      unpaidBills: [],
      rates: book,
      today: TODAY,
    });
    expect(result.map((l) => l.categoryId)).toEqual(['a']);
  });

  it('skips an income category even when it has a limit', () => {
    const result = computeLimits({
      categories: [limited('salary', { kind: 'income', position: 0 }), limited('food', { position: 1 })],
      expenses: [],
      unpaidBills: [],
      rates: book,
      today: TODAY,
    });
    expect(result.map((l) => l.categoryId)).toEqual(['food']);
  });

  it('shows a category with a limit and no spending as untouched', () => {
    const [view] = computeLimits({
      categories: [limited('a')],
      expenses: [],
      unpaidBills: [],
      rates: book,
      today: TODAY,
    });
    expect(view).toMatchObject({ spentMinor: 0, unpaidBillsMinor: 0, remainingMinor: 10000, ratio: 0, state: 'ok' });
  });

  it('converts each expense into the limit currency at its own date', () => {
    const rates = createRateBook([
      { date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 },
      { date: '2026-12-05', code: 'USD', aznPerUnit: 1.8 },
    ]);
    const [view] = computeLimits({
      categories: [limited('a', { limitMinor: 100000, limitCurrency: 'USD' })],
      expenses: [
        { categoryId: 'a', amountMinor: 17000, currency: 'AZN', date: '2026-12-04' },
        { categoryId: 'a', amountMinor: 18000, currency: 'AZN', date: '2026-12-05' },
      ],
      unpaidBills: [],
      rates,
      today: TODAY,
    });
    // 17000 / 1.7 = 10000 and 18000 / 1.8 = 10000; at a single rate one of them would be off.
    expect(view!.spentMinor).toBe(20000);
  });

  it('converts a foreign-currency expense into an AZN limit', () => {
    const [view] = computeLimits({
      categories: [limited('a')],
      expenses: [{ categoryId: 'a', amountMinor: 1000, currency: 'USD', date: '2026-12-02' }],
      unpaidBills: [],
      rates: book,
      today: TODAY,
    });
    expect(view!.spentMinor).toBe(1700);
  });

  it('converts unpaid bills at today', () => {
    const rates = createRateBook([
      { date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 },
      { date: '2026-12-08', code: 'USD', aznPerUnit: 2 },
    ]);
    const [view] = computeLimits({
      categories: [limited('a')],
      expenses: [],
      unpaidBills: [{ categoryId: 'a', amountMinor: 1000, currency: 'USD' }],
      rates,
      today: TODAY,
    });
    expect(view).toMatchObject({ unpaidBillsMinor: 2000, remainingMinor: 8000 });
  });

  it('ignores expenses and bills of categories without a limit', () => {
    const result = computeLimits({
      categories,
      expenses: [{ categoryId: 'o', amountMinor: 999, currency: 'AZN', date: '2026-12-04' }],
      unpaidBills: [{ categoryId: 'o', amountMinor: 100, currency: 'AZN' }],
      rates: book,
      today: TODAY,
    });
    expect(result.map((l) => l.categoryId)).toEqual(['g', 's']);
    expect(result.every((l) => l.spentMinor === 0 && l.unpaidBillsMinor === 0)).toBe(true);
  });

  it('ignores expenses of categories that are not in the list', () => {
    const [view] = computeLimits({
      categories: [limited('a')],
      expenses: [{ categoryId: 'zzz', amountMinor: 999, currency: 'AZN', date: '2026-12-04' }],
      unpaidBills: [],
      rates: book,
      today: TODAY,
    });
    expect(view!.spentMinor).toBe(0);
  });

  it('is warn from 80% and over from 100% of the limit', () => {
    const run = (spent: number) =>
      computeLimits({
        categories: [limited('a')],
        expenses: [{ categoryId: 'a', amountMinor: spent, currency: 'AZN', date: '2026-12-02' }],
        unpaidBills: [],
        rates: book,
        today: TODAY,
      })[0]!.state;
    expect([run(7999), run(8000), run(9999), run(10000)]).toEqual(['ok', 'warn', 'warn', 'over']);
  });

  it('counts unpaid bills in the remaining amount but not in the state or ratio', () => {
    const [view] = computeLimits({
      categories: [limited('a')],
      expenses: [{ categoryId: 'a', amountMinor: 1000, currency: 'AZN', date: '2026-12-02' }],
      unpaidBills: [{ categoryId: 'a', amountMinor: 12000, currency: 'AZN' }],
      rates: book,
      today: TODAY,
    });
    expect(view).toMatchObject({ remainingMinor: -3000, ratio: 0.1, state: 'ok' });
  });

  it('keeps a negative remaining amount when spending goes over the limit', () => {
    const [view] = computeLimits({
      categories: [limited('a')],
      expenses: [{ categoryId: 'a', amountMinor: 12500, currency: 'AZN', date: '2026-12-02' }],
      unpaidBills: [],
      rates: book,
      today: TODAY,
    });
    expect(view).toMatchObject({ remainingMinor: -2500, ratio: 1.25, state: 'over' });
  });

  it('pins the ratio of a zero limit: 0 with nothing spent, 1 once anything is spent', () => {
    const run = (spent: number) =>
      computeLimits({
        categories: [limited('a', { limitMinor: 0 })],
        expenses: spent ? [{ categoryId: 'a', amountMinor: spent, currency: 'AZN', date: '2026-12-02' }] : [],
        unpaidBills: [],
        rates: book,
        today: TODAY,
      })[0]!;
    expect([run(0).ratio, run(0).state]).toEqual([0, 'ok']);
    expect([run(500).ratio, run(500).state]).toEqual([1, 'over']);
  });

  it('lets planned expenses lower what is left, converted at their date, without counting as spent', () => {
    const [view] = computeLimits({
      categories: [limited('a', { limitMinor: 10000 })],
      expenses: [{ categoryId: 'a', amountMinor: 3000, currency: 'AZN', date: '2026-12-03' }],
      planned: [
        { categoryId: 'a', amountMinor: 2000, currency: 'AZN', date: '2026-12-20' },
        { categoryId: 'a', amountMinor: 1000, currency: 'USD', date: '2026-12-21' },
        { categoryId: 'x', amountMinor: 9999, currency: 'AZN', date: '2026-12-22' },
      ],
      unpaidBills: [{ categoryId: 'a', amountMinor: 500, currency: 'AZN' }],
      rates: book,
      today: TODAY,
    });
    expect(view).toMatchObject({
      spentMinor: 3000,
      unpaidBillsMinor: 500,
      remainingMinor: 10000 - 3000 - 500 - 2000 - 1700,
      ratio: 0.3,
      state: 'ok',
    });
  });
});
