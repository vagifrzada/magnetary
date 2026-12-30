import { monthOf, monthsBack } from '@magnetary/shared';
import type { Preload } from '../types';
import { setupsQuery, tradingMonthQuery, tradingReviewQuery, tradingStatsQuery } from './hooks';

/** Three months of the calendar, the stats, this month's review and the setups. No images: they are large. */
export const preload: Preload = ({ currency, today }) => {
  const month = monthOf(today);
  return [
    ...monthsBack(month, 3).map((each) => tradingMonthQuery(each, currency)),
    tradingStatsQuery('month', month, currency),
    tradingStatsQuery('year', today.slice(0, 4), currency),
    tradingStatsQuery('all', null, currency),
    tradingReviewQuery('month', month, currency),
    setupsQuery(),
  ];
};
