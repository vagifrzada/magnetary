import { nextPeriod, periodEnd, periodKey, periodStart, previousPeriod } from '@magnetary/shared';
import { formatDay, formatMonthYear } from './format';
import { appLocale, tr } from './i18n';

/** The periods a page can step through by week, month or year (goals, checklist stats). */
export type WeekMonthYear = 'week' | 'month' | 'year';
type ByKind = Record<WeekMonthYear, string>;

const en = {
  thisPeriod: { week: 'This week', month: 'This month', year: 'This year' } as ByKind,
  lastPeriod: { week: 'Last week', month: 'Last month', year: 'Last year' } as ByKind,
  nextPeriod: { week: 'Next week', month: 'Next month', year: 'Next year' } as ByKind,
};
const az: typeof en = {
  thisPeriod: { week: 'Bu həftə', month: 'Bu ay', year: 'Bu il' },
  lastPeriod: { week: 'Keçən həftə', month: 'Keçən ay', year: 'Keçən il' },
  nextPeriod: { week: 'Növbəti həftə', month: 'Növbəti ay', year: 'Növbəti il' },
};
const messages = { en, az };

/** 'Dec 7 – 13, 2026', 'Nov 30 – Dec 6, 2026', 'Dec 28, 2026 – Jan 3, 2027', 'December 2026', '2026'. */
export function formatPeriod(kind: WeekMonthYear, key: string): string {
  if (kind === 'month') return formatMonthYear(key);
  if (kind === 'year') return key;
  const start = periodStart(kind, key);
  const end = periodEnd(kind, key);
  // Azerbaijani puts the year after the whole range ('7 – 13 dek 2026'), English after each end or the last one.
  if (appLocale() === 'az') {
    if (start.slice(0, 4) !== end.slice(0, 4))
      return `${formatDay(start)} ${start.slice(0, 4)} – ${formatDay(end)} ${end.slice(0, 4)}`;
    const startDay = start.slice(0, 7) === end.slice(0, 7) ? String(Number(start.slice(8))) : formatDay(start);
    return `${startDay} – ${formatDay(end)} ${end.slice(0, 4)}`;
  }
  if (start.slice(0, 4) !== end.slice(0, 4))
    return `${formatDay(start)}, ${start.slice(0, 4)} – ${formatDay(end)}, ${end.slice(0, 4)}`;
  const endDay = start.slice(0, 7) === end.slice(0, 7) ? String(Number(end.slice(8))) : formatDay(end);
  return `${formatDay(start)} – ${endDay}, ${end.slice(0, 4)}`;
}

/** 'This week', 'Last week' or 'Next week' (month, year) for the current period and its neighbors; else null. */
export function relativePeriod(kind: WeekMonthYear, key: string, today: string): string | null {
  const t = tr(messages);
  const current = periodKey(kind, today);
  if (key === current) return t.thisPeriod[kind];
  if (key === previousPeriod(kind, current)) return t.lastPeriod[kind];
  if (key === nextPeriod(kind, current)) return t.nextPeriod[kind];
  return null;
}
