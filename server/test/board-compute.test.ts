import type { AccountView, CategoryView, ChecklistItem } from '@board/shared';
import { describe, expect, it } from 'vitest';
import { comingUp, computeLimits, leftToSpend, netWorth } from '../src/board/compute';
import { createRateBook, RatesMissingError } from '../src/fx/ratebook';

const book = createRateBook([{ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 }]);
const TODAY = '2026-12-08';

const categories: CategoryView[] = [
  { id: 'g', name: 'Groceries', kind: 'expense', limitMinor: 50000, limitCurrency: 'AZN', position: 0, archived: false },
  { id: 's', name: 'Subscriptions', kind: 'expense', limitMinor: 5000, limitCurrency: 'USD', position: 1, archived: false },
  { id: 'o', name: 'Other', kind: 'expense', limitMinor: null, limitCurrency: null, position: 2, archived: false },
];

function limited(id: string, over: Partial<CategoryView> = {}): CategoryView {
  return { id, name: id, kind: 'expense', limitMinor: 10000, limitCurrency: 'AZN', position: 0, archived: false, ...over };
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

  it('left to spend sums the remaining amounts in the display currency and keeps negatives', () => {
    expect(leftToSpend(limits, book, 'USD', TODAY)).toBe(3956);
    expect(leftToSpend(limits, book, 'AZN', TODAY)).toBe(8000 - 1275);
  });

  it('left to spend is 0 without limits', () => {
    expect(leftToSpend([], book, 'USD', TODAY)).toBe(0);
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
    const [view] = computeLimits({ categories: [limited('a')], expenses: [], unpaidBills: [], rates: book, today: TODAY });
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
});

describe('leftToSpend', () => {
  const view = (remainingMinor: number, currency: 'USD' | 'AZN') => ({
    categoryId: 'x',
    name: 'x',
    limitMinor: 0,
    currency,
    spentMinor: 0,
    unpaidBillsMinor: 0,
    remainingMinor,
    ratio: 0,
    state: 'ok' as const,
  });

  it('converts every limit into the display currency at today and rounds half away from zero', () => {
    expect(leftToSpend([view(-1000, 'USD'), view(1700, 'AZN')], book, 'AZN', TODAY)).toBe(-1700 + 1700);
    expect(leftToSpend([view(-5, 'AZN')], book, 'USD', TODAY)).toBe(-3);
  });

  it('can be negative as a whole', () => {
    expect(leftToSpend([view(1700, 'AZN'), view(-5000, 'AZN')], book, 'USD', TODAY)).toBe(-1941);
  });
});

describe('comingUp', () => {
  const item = (dueDate: string, paid: boolean, name = dueDate): ChecklistItem => ({
    billId: `bill-${name}`,
    name,
    amountMinor: 1000,
    currency: 'AZN',
    categoryId: 'c',
    accountId: null,
    dueDate,
    paid: paid ? { transactionId: 't', accountId: 'a', amountMinor: -1000, currency: 'AZN', date: dueDate } : null,
  });

  it('keeps unpaid items due within 30 days, marks overdue ones and sorts by due date', () => {
    const result = comingUp(
      [item('2026-12-15', false), item('2026-12-05', false), item('2026-12-01', true), item('2027-01-20', false)],
      TODAY,
    );
    expect(result.map((i) => [i.dueDate, i.overdue])).toEqual([
      ['2026-12-05', true],
      ['2026-12-15', false],
    ]);
  });

  it('includes today and day 30, and leaves out day 31', () => {
    const result = comingUp([item('2027-01-08', false), item('2027-01-07', false), item('2026-12-08', false)], TODAY);
    expect(result.map((i) => [i.dueDate, i.overdue])).toEqual([
      ['2026-12-08', false],
      ['2027-01-07', false],
    ]);
  });

  it('keeps overdue items however old they are', () => {
    expect(comingUp([item('2026-10-01', false)], TODAY).map((i) => i.overdue)).toEqual([true]);
  });

  it('keeps the rest of the checklist item fields', () => {
    const [first] = comingUp([item('2026-12-10', false, 'Internet')], TODAY);
    expect(first).toEqual({ ...item('2026-12-10', false, 'Internet'), overdue: false });
  });

  it('returns nothing for an empty or fully paid checklist', () => {
    expect(comingUp([], TODAY)).toEqual([]);
    expect(comingUp([item('2026-12-10', true)], TODAY)).toEqual([]);
  });

  it('does not change the input order', () => {
    const input = [item('2026-12-15', false), item('2026-12-05', false)];
    comingUp(input, TODAY);
    expect(input.map((i) => i.dueDate)).toEqual(['2026-12-15', '2026-12-05']);
  });
});

describe('netWorth', () => {
  const account = (over: Partial<AccountView>): AccountView => ({
    id: 'a',
    name: 'a',
    type: 'bank',
    currency: 'AZN',
    balanceMinor: 0,
    archived: false,
    ...over,
  });

  it('converts every balance to the display currency and adds the crypto value', () => {
    const accounts = [
      account({ id: '1', currency: 'AZN', balanceMinor: 17000 }),
      account({ id: '2', currency: 'USD', balanceMinor: 3000 }),
      account({ id: '3', type: 'cash', currency: 'AZN', balanceMinor: 1700 }),
    ];
    expect(netWorth(accounts, book, 'USD', TODAY, 0)).toEqual({ totalMinor: 14000, banksMinor: 14000, cryptoMinor: 0 });
    expect(netWorth(accounts, book, 'AZN', TODAY, 0)).toEqual({ totalMinor: 23800, banksMinor: 23800, cryptoMinor: 0 });
    // $100.00 of crypto is 170.00 AZN, and joins the total without touching the banks.
    expect(netWorth(accounts, book, 'USD', TODAY, 10000)).toEqual({ totalMinor: 24000, banksMinor: 14000, cryptoMinor: 10000 });
    expect(netWorth(accounts, book, 'AZN', TODAY, 10000)).toEqual({ totalMinor: 40800, banksMinor: 23800, cryptoMinor: 17000 });
  });

  it('leaves out archived accounts', () => {
    const accounts = [
      account({ id: '1', balanceMinor: 1700 }),
      account({ id: '2', balanceMinor: 99999, archived: true }),
    ];
    expect(netWorth(accounts, book, 'AZN', TODAY, 0).totalMinor).toBe(1700);
  });

  it('keeps negative balances', () => {
    expect(netWorth([account({ balanceMinor: -500 })], book, 'AZN', TODAY, 0).totalMinor).toBe(-500);
  });

  it('is zero with no accounts, without needing any rate', () => {
    expect(netWorth([], createRateBook([]), 'USD', TODAY, 0)).toEqual({ totalMinor: 0, banksMinor: 0, cryptoMinor: 0 });
  });

  it('needs the USD rate for crypto, but only when there is some', () => {
    expect(netWorth([], createRateBook([]), 'AZN', TODAY, 0).cryptoMinor).toBe(0);
    expect(() => netWorth([], createRateBook([]), 'AZN', TODAY, 100)).toThrow(RatesMissingError);
    expect(netWorth([], createRateBook([]), 'USD', TODAY, 100)).toEqual({ totalMinor: 100, banksMinor: 0, cryptoMinor: 100 });
  });

  it('throws RatesMissingError when a needed rate is missing', () => {
    expect(() => netWorth([account({ currency: 'USD', balanceMinor: 100 })], createRateBook([]), 'AZN', TODAY, 0)).toThrow(
      RatesMissingError,
    );
  });
});
