import { roundHalfAwayFromZero, type CategoryView } from '@magnetary/shared';
import { describe, expect, it } from 'vitest';
import {
  billsSplit,
  biggestExpenses,
  calendarChart,
  categoryChart,
  incomeChart,
  monthsChart,
  paceChart,
} from '../src/modules/expenses/analytics/charts';
import { toSpendPoints, type SpendPoint } from '../src/modules/expenses/analytics/points';
import { createRateBook } from '../src/modules/money/fx/ratebook';
import type { ExpenseRow } from '../src/modules/money/public';

const rates = createRateBook([{ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 }]);

let counter = 0;

/** A USD point of `minor` cents on `date`; `extra` replaces any field. */
function point(date: string, minor: number, extra: Partial<SpendPoint> = {}): SpendPoint {
  counter += 1;
  return {
    id: `p${String(counter).padStart(3, '0')}`,
    accountId: 'usd',
    categoryId: null,
    amountMinor: minor,
    currency: 'USD',
    date,
    note: '',
    billId: null,
    monthBillId: null,
    minor,
    ...extra,
  };
}

function category(id: string, name: string, extra: Partial<CategoryView> = {}): CategoryView {
  return {
    id,
    name,
    kind: 'expense',
    limitMinor: null,
    limitCurrency: null,
    position: 0,
    archived: false,
    ...extra,
  };
}

describe('toSpendPoints', () => {
  it('converts each row into the display currency at its own date and keeps the row', () => {
    const row: ExpenseRow = {
      id: 'a',
      accountId: 'azn',
      categoryId: 'c',
      amountMinor: 3400,
      currency: 'AZN',
      date: '2026-12-04',
      note: 'Headphones',
      billId: null,
      monthBillId: null,
    };
    expect(toSpendPoints([row], rates, 'USD')).toEqual([{ ...row, minor: 2000 }]);
    expect(toSpendPoints([row], rates, 'AZN')).toEqual([{ ...row, minor: 3400 }]);
  });
});

describe('paceChart', () => {
  it('paces the current month with a projection and the same day last month', () => {
    const points = [
      point('2026-10-30', 777), // older than last month: never counted
      point('2026-11-02', 500),
      point('2026-11-08', 700),
      point('2026-11-09', 900), // after the same day last month
      point('2026-12-01', 1000),
      point('2026-12-03', 2000),
      point('2026-12-08', 3000),
    ];
    const pace = paceChart(points, '2026-12', '2026-12-08', 'current');
    expect(pace.thisMonth).toEqual([1000, 1000, 3000, 3000, 3000, 3000, 3000, 6000]);
    expect(pace.lastMonth).toHaveLength(30);
    expect(pace.lastMonth.slice(0, 3)).toEqual([0, 500, 500]);
    expect(pace.lastMonth[29]).toBe(2100);
    expect(pace).toMatchObject({
      spentMinor: 6000,
      projectedMinor: roundHalfAwayFromZero((6000 * 31) / 8),
      comparedTo: '2026-11-08',
      lastMonthToDateMinor: 1200,
    });
  });

  it('paces a past month in full with no projection, against the whole month before', () => {
    const points = [
      point('2026-10-01', 300),
      point('2026-10-31', 500),
      point('2026-11-05', 1000),
      point('2026-11-30', 2000),
      point('2026-12-03', 999), // after the month
    ];
    const pace = paceChart(points, '2026-11', '2026-11-30', 'past');
    expect(pace.thisMonth).toHaveLength(30);
    expect(pace.thisMonth[29]).toBe(3000);
    expect(pace.lastMonth).toHaveLength(31);
    expect(pace).toMatchObject({
      spentMinor: 3000,
      projectedMinor: null,
      comparedTo: '2026-10-31',
      lastMonthToDateMinor: 800,
    });
  });

  it('gives zeros, not NaN, on the 1st of a month with nothing spent', () => {
    expect(paceChart([], '2027-01', '2027-01-01', 'current')).toMatchObject({
      spentMinor: 0,
      projectedMinor: 0,
      thisMonth: [0],
      comparedTo: '2026-12-01',
      lastMonthToDateMinor: 0,
    });
    expect(paceChart([], '2026-03', '2026-03-31', 'current').comparedTo).toBe('2026-02-28');
  });

  it('refuses an asOf that is outside the month, so two months can never be mixed', () => {
    expect(() => paceChart([], '2026-12', '2026-11-30', 'current')).toThrow(/2026-12/);
    expect(() => paceChart([], '2026-11', '2026-12-01', 'past')).toThrow(/2026-11/);
  });
});

describe('categoryChart', () => {
  it('ranks categories by spend, names a missing category Uncategorized and flags one over its limit in the limit’s currency', () => {
    const categories = [
      category('shop', 'Shopping', { limitMinor: 10000, limitCurrency: 'AZN' }),
      category('food', 'Groceries', { limitMinor: 10000, limitCurrency: 'AZN' }),
      category('idle', 'Transportation'),
    ];
    const inMonth = [
      point('2026-12-02', 6000, { categoryId: 'shop' }), // 102 ₼ against 100 ₼
      point('2026-12-03', 5000, { categoryId: 'food' }), // 85 ₼ against 100 ₼
      point('2026-12-04', 1000),
      point('2026-12-05', 1000),
    ];
    expect(categoryChart(inMonth, categories, rates, '2026-12-08')).toEqual([
      { categoryId: 'shop', name: 'Shopping', spentMinor: 6000, over: true },
      { categoryId: 'food', name: 'Groceries', spentMinor: 5000, over: false },
      { categoryId: null, name: 'Uncategorized', spentMinor: 2000, over: false },
    ]);
  });
});

describe('categoryChart over a limit', () => {
  it('flags a category that has spent exactly its limit, and never an archived one', () => {
    const categories = [
      category('shop', 'Shopping', { limitMinor: 10000, limitCurrency: 'AZN' }),
      category('old', 'Old hobby', { limitMinor: 1000, limitCurrency: 'AZN', archived: true }),
    ];
    const inMonth = [
      point('2026-12-02', 5882, { categoryId: 'shop', currency: 'AZN', amountMinor: 10000 }), // exactly 100 ₼
      point('2026-12-03', 5000, { categoryId: 'old' }),
    ];
    expect(categoryChart(inMonth, categories, rates, '2026-12-08')).toEqual([
      { categoryId: 'shop', name: 'Shopping', spentMinor: 5882, over: true },
      { categoryId: 'old', name: 'Old hobby', spentMinor: 5000, over: false },
    ]);
  });
});

describe('monthsChart', () => {
  it('totals each of six months, empty ones at zero', () => {
    const months = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
    const points = [
      point('2026-07-31', 100),
      point('2026-09-01', 200),
      point('2026-09-30', 300),
      point('2026-12-08', 400),
      point('2026-06-30', 999),
    ];
    expect(monthsChart(points, months)).toEqual([
      { month: '2026-07', spentMinor: 100 },
      { month: '2026-08', spentMinor: 0 },
      { month: '2026-09', spentMinor: 500 },
      { month: '2026-10', spentMinor: 0 },
      { month: '2026-11', spentMinor: 0 },
      { month: '2026-12', spentMinor: 400 },
    ]);
  });
});

describe('calendarChart', () => {
  it('totals each day through asOf and finds the costliest weekday on average', () => {
    const inMonth = [
      point('2026-12-01', 2000), // Tuesday
      point('2026-12-03', 3500), // Thursday
      point('2026-12-08', 6000), // Tuesday
    ];
    expect(calendarChart(inMonth, '2026-12', '2026-12-08')).toEqual({
      days: [2000, 0, 3500, 0, 0, 0, 0, 6000],
      costliest: { weekday: 2, averageMinor: 4000 },
    });
  });

  it('rounds the average half away from zero', () => {
    const inMonth = [point('2026-12-01', 1), point('2026-12-08', 2)]; // Tuesdays: 3 / 2 = 1.5
    expect(calendarChart(inMonth, '2026-12', '2026-12-08').costliest).toEqual({ weekday: 2, averageMinor: 2 });
  });

  it('gives a tie to the earlier weekday', () => {
    const inMonth = [point('2026-12-02', 700), point('2026-12-03', 700)]; // Wednesday, Thursday
    expect(calendarChart(inMonth, '2026-12', '2026-12-07').costliest).toEqual({ weekday: 3, averageMinor: 700 });
  });

  it('has no costliest weekday when nothing was spent, and one zero on the 1st', () => {
    expect(calendarChart([], '2026-12', '2026-12-08')).toEqual({ days: [0, 0, 0, 0, 0, 0, 0, 0], costliest: null });
    expect(calendarChart([], '2027-01', '2027-01-01')).toEqual({ days: [0], costliest: null });
  });

  it('picks the costliest weekday by its exact average, not by the rounded one', () => {
    // Tuesdays Dec 1 and 8 average 1.5 (which rounds to 2); the one Wednesday, Dec 2, averages 2.
    const inMonth = [point('2026-12-01', 1), point('2026-12-08', 2), point('2026-12-02', 2)];
    expect(calendarChart(inMonth, '2026-12', '2026-12-08').costliest).toEqual({ weekday: 3, averageMinor: 2 });
  });

  it('can name Sunday', () => {
    expect(calendarChart([point('2026-12-06', 900)], '2026-12', '2026-12-08').costliest).toEqual({
      weekday: 7,
      averageMinor: 900,
    });
  });

  it('has one day for each day of a past month, in a 28, 29 and 31 day month', () => {
    expect(calendarChart([], '2027-02', '2027-02-28').days).toHaveLength(28);
    expect(calendarChart([], '2028-02', '2028-02-29').days).toHaveLength(29);
    const december = calendarChart([point('2026-12-31', 5)], '2026-12', '2026-12-31');
    expect(december.days).toHaveLength(31);
    expect(december.days[30]).toBe(5);
  });

  it('ignores points after asOf and outside the month', () => {
    const inMonth = [point('2026-12-05', 100), point('2026-12-09', 900), point('2026-11-30', 800)];
    expect(calendarChart(inMonth, '2026-12', '2026-12-08').days).toEqual([0, 0, 0, 0, 100, 0, 0, 0]);
  });
});

describe('billsSplit', () => {
  it('splits bill payments from everything else', () => {
    const inMonth = [
      point('2026-12-01', 10000, { monthBillId: 'row-1' }),
      point('2026-12-02', 750, { monthBillId: 'row-2' }),
      point('2026-12-03', 4000),
      point('2026-12-04', 1000, { billId: 'old-bill' }),
    ];
    expect(billsSplit(inMonth)).toEqual({ billsMinor: 10750, otherMinor: 5000 });
    expect(billsSplit([])).toEqual({ billsMinor: 0, otherMinor: 0 });
  });
});

describe('incomeChart', () => {
  it('pairs income with spending per month', () => {
    const months = ['2026-10', '2026-11', '2026-12'];
    const points = [point('2026-10-05', 300), point('2026-12-01', 400), point('2026-12-02', 100)];
    const income = [
      { date: '2026-10-31', minor: 5000 },
      { date: '2026-12-01', minor: 7000 },
      { date: '2026-12-15', minor: 1000 },
      { date: '2026-09-30', minor: 999 },
    ];
    expect(incomeChart(points, income, months)).toEqual([
      { month: '2026-10', incomeMinor: 5000, spentMinor: 300 },
      { month: '2026-11', incomeMinor: 0, spentMinor: 0 },
      { month: '2026-12', incomeMinor: 8000, spentMinor: 500 },
    ]);
  });
});

describe('incomeChart across a year boundary', () => {
  it('pairs November, December and January', () => {
    const months = ['2026-11', '2026-12', '2027-01'];
    const points = [point('2026-12-31', 200), point('2027-01-01', 300)];
    const income = [
      { date: '2026-12-31', minor: 1000 },
      { date: '2027-01-01', minor: 4000 },
    ];
    expect(incomeChart(points, income, months)).toEqual([
      { month: '2026-11', incomeMinor: 0, spentMinor: 0 },
      { month: '2026-12', incomeMinor: 1000, spentMinor: 200 },
      { month: '2027-01', incomeMinor: 4000, spentMinor: 300 },
    ]);
  });
});

describe('biggestExpenses', () => {
  const categoryNames = new Map([['food', 'Groceries']]);
  const accountNames = new Map([
    ['usd', 'Cash USD'],
    ['azn', 'Kapital AZN'],
  ]);

  it('lists the five largest expenses in the display currency with their own amount, titled by note, then category', () => {
    const inMonth = [
      point('2026-12-04', 20000, {
        id: 'a',
        accountId: 'azn',
        amountMinor: 34000,
        currency: 'AZN',
        note: ' Headphones ',
      }),
      point('2026-12-02', 4000, { id: 'b', categoryId: 'food', note: '' }),
      point('2026-12-03', 3000, { id: 'c' }),
      point('2026-12-05', 100, { id: 'd' }),
      point('2026-12-06', 200, { id: 'e' }),
      point('2026-12-07', 300, { id: 'f' }),
    ];
    const biggest = biggestExpenses(inMonth, categoryNames, accountNames);
    expect(biggest.map((e) => e.transactionId)).toEqual(['a', 'b', 'c', 'f', 'e']);
    expect(biggest[0]).toEqual({
      transactionId: 'a',
      title: 'Headphones',
      categoryName: null,
      date: '2026-12-04',
      accountName: 'Kapital AZN',
      amountMinor: 20000,
      nativeMinor: 34000,
      nativeCurrency: 'AZN',
    });
    expect(biggest[1]).toMatchObject({ title: 'Groceries', categoryName: 'Groceries', accountName: 'Cash USD' });
    expect(biggest[2]).toMatchObject({ title: 'Expense', categoryName: null });
  });

  it('breaks ties by the later date, then the smaller id', () => {
    const inMonth = [
      point('2026-12-02', 500, { id: 'b' }),
      point('2026-12-02', 500, { id: 'a' }),
      point('2026-12-03', 500, { id: 'z' }),
    ];
    expect(biggestExpenses(inMonth, categoryNames, accountNames).map((e) => e.transactionId)).toEqual(['z', 'a', 'b']);
    expect(biggestExpenses(inMonth, categoryNames, accountNames, 2)).toHaveLength(2);
  });

  it('orders equal ids by code point, not by locale', () => {
    const inMonth = [point('2026-12-02', 500, { id: 'a' }), point('2026-12-02', 500, { id: 'B' })];
    expect(biggestExpenses(inMonth, categoryNames, accountNames).map((e) => e.transactionId)).toEqual(['B', 'a']);
  });
});
