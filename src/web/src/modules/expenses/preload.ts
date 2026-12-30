import { monthOf, monthsBack, nextPeriod } from '@magnetary/shared';
import type { Preload } from '../types';
import { analyticsQuery, billsQuery, monthQuery } from './hooks';

/** Three months of bills and charts, and next month's bills, which may start while the phone is away. */
export const preload: Preload = ({ currency, today }) => {
  const months = monthsBack(monthOf(today), 3);
  return [
    billsQuery(true, currency),
    ...[...months, nextPeriod('month', monthOf(today))].map((month) => monthQuery(month)),
    ...months.map((month) => analyticsQuery(month, currency)),
  ];
};
