import { addDays, periodKey } from '@magnetary/shared';
import type { Preload } from '../types';
import { checklistStatsQuery, dayQuery } from './hooks';
import { templatesQuery } from './templates/hooks';

/** How many days ahead can be opened and ticked while the laptop is off. */
const DAYS_AHEAD = 14;

/** Yesterday, today and the days ahead, the templates and the stats of this week and month. */
export const preload: Preload = ({ today }) => [
  ...Array.from({ length: DAYS_AHEAD + 2 }, (_, index) => dayQuery(addDays(today, index - 1))),
  templatesQuery(true),
  checklistStatsQuery('week', periodKey('week', today)),
  checklistStatsQuery('month', periodKey('month', today)),
];
