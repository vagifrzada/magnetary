import { roundHalfAwayFromZero, type Currency } from '@magnetary/shared';
import { HttpError } from '../../../errors';

export type RateRow = { date: string; code: string; aznPerUnit: number };

export class RatesMissingError extends HttpError {
  constructor(code: string) {
    super(503, 'rates_missing', { code });
  }
}

export type RateBook = {
  /** Converts integer minor units through AZN, rounding half away from zero. */
  convert(minor: number, from: Currency, to: Currency, on: string): number;
};

export function createRateBook(rows: RateRow[]): RateBook {
  const byCode = new Map<string, RateRow[]>();
  for (const row of rows) {
    const list = byCode.get(row.code) ?? [];
    list.push(row);
    byCode.set(row.code, list);
  }
  for (const list of byCode.values()) list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  /** AZN per 1 unit: the latest rate on or before `on`, else the earliest one. */
  function aznPerUnit(code: Currency, on: string): number {
    if (code === 'AZN') return 1;
    const list = byCode.get(code);
    if (!list?.length) throw new RatesMissingError(code);
    let found = list[0];
    for (const row of list) {
      if (row.date > on) break;
      found = row;
    }
    return found.aznPerUnit;
  }

  return {
    convert(minor, from, to, on) {
      if (from === to) return minor;
      return roundHalfAwayFromZero((minor * aznPerUnit(from, on)) / aznPerUnit(to, on));
    },
  };
}
