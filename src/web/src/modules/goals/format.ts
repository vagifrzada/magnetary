import {
  nextPeriod,
  periodEnd,
  periodKey,
  periodStart,
  previousPeriod,
  type GoalKind,
  type GoalView,
} from '@magnetary/shared';
import { formatDay, formatMonthYear } from '../../lib/format';
import { appLocale, tr } from '../../lib/i18n';
import { messages } from './messages';

/** '2500.00' → '2,500', '1240.50' → '1,240.50': a whole number shows no decimals, any other shows two. */
export function formatGoalNumber(value: string): string {
  const [whole = '0', fraction = ''] = value.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',');
  return /[1-9]/.test(fraction) ? `${grouped}.${fraction.padEnd(2, '0')}` : grouped;
}

/** Units that go before the number; any other unit goes once, at the end. */
export const PREFIX_UNITS = ['$', '€', '£'];

/** '1240.50' with '$' → '$1,240.50'; with 'books' → '1,240.50 books'. */
export function formatGoalAmount(value: string, unit: string): string {
  const number = formatGoalNumber(value);
  if (PREFIX_UNITS.includes(unit)) return `${unit}${number}`;
  return unit === '' ? number : `${number} ${unit}`;
}

/** '$1,240.50 of $2,500', '1 of 4 books': the unit is written once, and a goal without a target shows only so far. */
export function formatGoalProgress({ current, target, unit }: Pick<GoalView, 'current' | 'target' | 'unit'>): string {
  if (target === null) return formatGoalAmount(current, unit);
  const { progressOf } = tr(messages);
  if (PREFIX_UNITS.includes(unit)) return progressOf(formatGoalAmount(current, unit), formatGoalAmount(target, unit));
  return progressOf(formatGoalNumber(current), formatGoalAmount(target, unit));
}

/** 'Dec 7 – 13, 2026', 'Nov 30 – Dec 6, 2026', 'Dec 28, 2026 – Jan 3, 2027', 'December 2026', '2026'. */
export function formatPeriod(kind: GoalKind, key: string): string {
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
export function relativePeriod(kind: GoalKind, key: string, today: string): string | null {
  const t = tr(messages);
  const current = periodKey(kind, today);
  if (key === current) return t.thisPeriod[kind];
  if (key === previousPeriod(kind, current)) return t.lastPeriod[kind];
  if (key === nextPeriod(kind, current)) return t.nextPeriod[kind];
  return null;
}

/** 'Add goal for this week', 'Add goal for next month'; a period further away is named by its dates. */
export function addGoalHeading(kind: GoalKind, key: string, today: string): string {
  const relative = relativePeriod(kind, key, today);
  return tr(messages).addGoalFor(relative === null ? formatPeriod(kind, key) : relative.toLocaleLowerCase(appLocale()));
}

/**
 * What an empty period says: a past one had none; one still to come asks for its first goal, and is named as it
 * relates to today ('this week', 'next month', 'that year').
 */
export function emptyGoalsLine(kind: GoalKind, key: string, today: string): string {
  const t = tr(messages);
  if (periodEnd(kind, key) < today) return t.noGoalsWereSet(t.thatPeriod[kind]);
  const relative = relativePeriod(kind, key, today);
  return t.noGoalsYet(relative === null ? t.thatPeriod[kind] : relative.toLocaleLowerCase(appLocale()));
}
