import type { ChecklistItem } from '@board/shared';
import { describe, expect, it } from 'vitest';
import { comingUp, leftToSpend } from '../src/board/compute';
import { createRateBook } from '../src/modules/money/fx/ratebook';

const book = createRateBook([{ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 }]);
const TODAY = '2026-12-08';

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
