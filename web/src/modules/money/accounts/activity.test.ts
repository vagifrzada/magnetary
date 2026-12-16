import type { TransactionView, TxKind } from '@magnetary/shared';
import { describe, expect, it } from 'vitest';
import { dayBalances, groupByDay, monthTotals, rowsOfMonth } from './activity';

let counter = 0;

function row(
  date: string,
  amountMinor: number,
  kind: TxKind = amountMinor < 0 ? 'expense' : 'income',
): TransactionView {
  counter += 1;
  return {
    id: `tx-${counter}`,
    accountId: 'acc-usd',
    kind,
    amountMinor,
    currency: 'USD',
    originalAmountMinor: null,
    originalCurrency: null,
    categoryId: null,
    extraCategoryIds: [],
    tagIds: [],
    date,
    note: '',
    transferGroupId: kind === 'transfer' ? 'group-1' : null,
    billId: null,
    billMonth: null,
  };
}

describe('rowsOfMonth', () => {
  it('keeps the rows dated in the month, in the order they came, and nothing at its edges from the next one', () => {
    const rows = [
      row('2026-12-01', -100),
      row('2026-11-30', -200),
      row('2026-12-31', 300),
      row('2027-01-01', -400),
      row('2026-12-15', -500),
    ];

    expect(rowsOfMonth(rows, '2026-12').map((r) => r.date)).toEqual(['2026-12-01', '2026-12-31', '2026-12-15']);
    expect(rowsOfMonth(rows, '2026-11').map((r) => r.date)).toEqual(['2026-11-30']);
    expect(rowsOfMonth(rows, '2026-10')).toEqual([]);
  });

  it('does not take the same month of another year', () => {
    expect(rowsOfMonth([row('2025-12-05', -100), row('2026-12-05', -100)], '2026-12')).toHaveLength(1);
  });
});

describe('monthTotals', () => {
  it('is all zero for a month with no rows', () => {
    expect(monthTotals([])).toEqual({ inMinor: 0, outMinor: 0, netMinor: 0 });
  });

  it('counts money in and out, with out as a positive number, and the net as in less out', () => {
    const totals = monthTotals([row('2026-12-01', 500000), row('2026-12-02', -12050), row('2026-12-03', -4500)]);

    expect(totals).toEqual({ inMinor: 500000, outMinor: 16550, netMinor: 483450 });
  });

  it('counts a transfer in as money in and a transfer out as money out', () => {
    const totals = monthTotals([
      row('2026-12-04', -25000, 'transfer'),
      row('2026-12-04', 10000, 'transfer'),
      row('2026-12-05', -3000, 'to_crypto'),
      row('2026-12-06', 7000, 'from_crypto'),
    ]);

    expect(totals).toEqual({ inMinor: 17000, outMinor: 28000, netMinor: -11000 });
  });

  it('counts a correction either way, by its sign', () => {
    expect(monthTotals([row('2026-12-07', 1999, 'correction')])).toEqual({
      inMinor: 1999,
      outMinor: 0,
      netMinor: 1999,
    });
    expect(monthTotals([row('2026-12-07', -1999, 'correction')])).toEqual({
      inMinor: 0,
      outMinor: 1999,
      netMinor: -1999,
    });
  });

  it('ignores a row of nothing', () => {
    expect(monthTotals([row('2026-12-01', 0, 'correction')])).toEqual({ inMinor: 0, outMinor: 0, netMinor: 0 });
  });

  it('adds integer minor units exactly, with no float drift', () => {
    // 0.1 + 0.2 style sums: ten rows of 10 cents and ten of 20 cents.
    const rows = [...Array(10).fill(10), ...Array(10).fill(20)].map((minor) => row('2026-12-01', minor));

    expect(monthTotals(rows)).toEqual({ inMinor: 300, outMinor: 0, netMinor: 300 });
    expect(Number.isInteger(monthTotals([row('2026-12-01', 1234567890123), row('2026-12-02', -7)]).netMinor)).toBe(
      true,
    );
  });

  it('keeps net equal to in minus out for a mix', () => {
    const rows = [
      row('2026-12-01', 120000),
      row('2026-12-02', -4550),
      row('2026-12-03', -80000, 'transfer'),
      row('2026-12-03', 15, 'correction'),
      row('2026-12-09', -1, 'expense'),
    ];
    const { inMinor, outMinor, netMinor } = monthTotals(rows);

    expect(netMinor).toBe(inMinor - outMinor);
    expect(netMinor).toBe(rows.reduce((sum, r) => sum + r.amountMinor, 0));
  });
});

describe('groupByDay', () => {
  it('is empty without rows', () => {
    expect(groupByDay([])).toEqual([]);
  });

  it('groups rows under their day in the order the days first appear, each day with its net', () => {
    const first = row('2026-12-08', -450);
    const second = row('2026-12-05', -3200);
    const third = row('2026-12-08', 10000, 'income');
    const groups = groupByDay([first, second, third]);

    expect(groups.map((g) => g.date)).toEqual(['2026-12-08', '2026-12-05']);
    expect(groups[0]).toEqual({ date: '2026-12-08', rows: [first, third], netMinor: 9550 });
    expect(groups[1]).toEqual({ date: '2026-12-05', rows: [second], netMinor: -3200 });
  });
});

describe('dayBalances', () => {
  /** The oracle: a day closes with the balance now less every row dated after it. */
  const closing = (rows: TransactionView[], balance: number, day: string) =>
    balance - rows.filter((r) => r.date > day).reduce((sum, r) => sum + r.amountMinor, 0);

  // $1,000.00 now. Dec 3 +$500, Dec 5 -$200, Dec 8 -$100 (today), and an entry dated Dec 10 for later.
  const NOW_BALANCE = 100000;
  const ROWS = [
    row('2026-12-10', 5000),
    row('2026-12-08', -10000),
    row('2026-12-05', -20000),
    row('2026-12-03', 50000),
    row('2026-11-20', 30000),
  ];

  it('runs from the first day of the current month to today, oldest first', () => {
    const days = dayBalances(ROWS, NOW_BALANCE, '2026-12', '2026-12-08');

    expect(days.map((d) => d.day)).toEqual(Array.from({ length: 8 }, (_, i) => `2026-12-0${i + 1}`));
  });

  it('closes each day with today’s balance less every row dated later', () => {
    const days = dayBalances(ROWS, NOW_BALANCE, '2026-12', '2026-12-08');

    for (const { day, balanceMinor } of days) expect(balanceMinor).toBe(closing(ROWS, NOW_BALANCE, day));
    expect(days.map((d) => d.balanceMinor)).toEqual([
      // Dec 1 and 2: before the +500 of Dec 3, so 1000 - (-100 - 200 + 500 + 50) = 750, then the days after it.
      75000, 75000, 125000, 125000, 105000, 105000, 105000, 95000,
    ]);
  });

  it('takes a row dated after today (a later entry) out of today’s closing balance', () => {
    const days = dayBalances(ROWS, NOW_BALANCE, '2026-12', '2026-12-08');

    // The balance now already counts the +$50 dated Dec 10, so the books at the end of Dec 8 were $50 lower.
    expect(days.at(-1)).toEqual({ day: '2026-12-08', balanceMinor: 95000 });
  });

  it('ends today’s month on the balance now when nothing is dated later', () => {
    const rows = ROWS.slice(1);

    expect(dayBalances(rows, NOW_BALANCE, '2026-12', '2026-12-08').at(-1)!.balanceMinor).toBe(NOW_BALANCE);
  });

  it('gives a day with no rows the balance of the day before', () => {
    const days = dayBalances(ROWS, NOW_BALANCE, '2026-12', '2026-12-08');
    const balance = (day: string) => days.find((d) => d.day === day)!.balanceMinor;

    expect(balance('2026-12-04')).toBe(balance('2026-12-03'));
    expect(balance('2026-12-07')).toBe(balance('2026-12-06'));
    expect(balance('2026-12-06')).toBe(balance('2026-12-05'));
  });

  it('adds up several rows of one day', () => {
    const rows = [row('2026-12-03', -1000), row('2026-12-03', -2500), row('2026-12-03', 400)];
    const days = dayBalances(rows, 10000, '2026-12', '2026-12-04');

    expect(days.map((d) => d.balanceMinor)).toEqual([13100, 13100, 10000, 10000]);
  });

  it('is the balance now on every day of an account with no rows', () => {
    const days = dayBalances([], 4200, '2026-12', '2026-12-08');

    expect(days).toHaveLength(8);
    expect(days.every((d) => d.balanceMinor === 4200)).toBe(true);
  });

  it('shows just the first day when today is the first of the month', () => {
    const rows = [row('2026-12-01', -300), row('2026-11-30', 900)];

    expect(dayBalances(rows, 5000, '2026-12', '2026-12-01')).toEqual([{ day: '2026-12-01', balanceMinor: 5000 }]);
  });

  it('draws a past month in full, taking every later row, in later months too, out of its balances', () => {
    const rows = [...ROWS, row('2027-01-02', -7000)];
    // Today is in January 2027; the balance now is what is left after all of it.
    const days = dayBalances(rows, 88000, '2026-12', '2027-01-15');

    expect(days).toHaveLength(31);
    expect(days[0]!.day).toBe('2026-12-01');
    expect(days.at(-1)!.day).toBe('2026-12-31');
    for (const { day, balanceMinor } of days) expect(balanceMinor).toBe(closing(rows, 88000, day));
    // The last of December closes before the January row of -$70.00.
    expect(days.at(-1)!.balanceMinor).toBe(95000);
  });

  it('has 29 days for a February of a leap year and 28 for one that is not', () => {
    expect(dayBalances([], 1, '2028-02', '2028-03-10')).toHaveLength(29);
    expect(dayBalances([], 1, '2027-02', '2027-03-10')).toHaveLength(28);
  });

  it('matches the definition on every day, for transfers and corrections as for expenses', () => {
    const rows = [
      row('2026-12-02', -25000, 'transfer'),
      row('2026-12-02', 1234, 'correction'),
      row('2026-12-06', 900000, 'income'),
      row('2026-12-06', -4999, 'expense'),
      row('2026-12-07', -1, 'to_crypto'),
      row('2026-11-15', 77, 'from_crypto'),
    ];
    const days = dayBalances(rows, 1234567, '2026-12', '2026-12-09');

    expect(days).toHaveLength(9);
    for (const { day, balanceMinor } of days) {
      expect(balanceMinor).toBe(closing(rows, 1234567, day));
      expect(Number.isInteger(balanceMinor)).toBe(true);
    }
  });

  it('does not change the rows it is given', () => {
    const rows = [...ROWS];
    dayBalances(rows, NOW_BALANCE, '2026-12', '2026-12-08');

    expect(rows).toEqual(ROWS);
  });
});
