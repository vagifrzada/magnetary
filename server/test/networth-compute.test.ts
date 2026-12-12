import type { AccountView } from '@magnetary/shared';
import { describe, expect, it } from 'vitest';
import { createRateBook, RatesMissingError } from '../src/modules/money/fx/ratebook';
import { netWorth } from '../src/modules/money/networth/compute';

const book = createRateBook([{ date: '2026-12-01', code: 'USD', aznPerUnit: 1.7 }]);
const TODAY = '2026-12-08';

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
    expect(netWorth(accounts, book, 'USD', TODAY, 10000)).toEqual({
      totalMinor: 24000,
      banksMinor: 14000,
      cryptoMinor: 10000,
    });
    expect(netWorth(accounts, book, 'AZN', TODAY, 10000)).toEqual({
      totalMinor: 40800,
      banksMinor: 23800,
      cryptoMinor: 17000,
    });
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
    expect(netWorth([], createRateBook([]), 'USD', TODAY, 100)).toEqual({
      totalMinor: 100,
      banksMinor: 0,
      cryptoMinor: 100,
    });
  });

  it('throws RatesMissingError when a needed rate is missing', () => {
    expect(() =>
      netWorth([account({ currency: 'USD', balanceMinor: 100 })], createRateBook([]), 'AZN', TODAY, 0),
    ).toThrow(RatesMissingError);
  });
});
