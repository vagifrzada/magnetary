import { z } from 'zod';

// Checklist stats: habits (template items), day scores and tick times for one week, month or year. The counting
// rules are in docs/superpowers/specs/2026-12-21-checklist-stats-design.md.

export const STATS_KINDS = ['week', 'month', 'year'] as const;
export type StatsKind = (typeof STATS_KINDS)[number];

/** `GET /api/checklist/stats?kind=&period=`: a missing period is the current one. */
export const StatsQuery = z.object({ kind: z.enum(STATS_KINDS).default('week'), period: z.string().optional() });

/**
 * How a habit did on one day. `pending`: today, not done yet (left out of rates and streaks). `rest`: removed from that
 * day or archived with it (excused). `not_due`: its schedule skips the day. `none`: before the habit started, after
 * today, or once it was deleted.
 */
export type HabitCellState = 'done' | 'partial' | 'rest' | 'miss' | 'pending' | 'not_due' | 'none';
/** `credit` is 0 to 1: 1 done, a share of the sub-items for partial, 0 otherwise. */
export type HabitDayCell = { date: string; state: HabitCellState; credit: number };
/** The year view: one cell per ISO week with a day in the year; `rate` is null when no day counted. */
export type HabitWeekCell = { week: string; rate: number | null };

export type HabitStats = {
  templateItemId: string;
  templateId: string;
  templateName: string;
  text: string;
  /** Sum of credits over the counted days of the range (done, partial, miss), 0 to 1; null when none counted. */
  doneRate: number | null;
  currentStreak: number;
  bestStreak: number;
  /** The median minute of the day it gets ticked in the range (ticks made on its own day), null without any. */
  usualMinute: number | null;
  /** Every day of the range for a week or a month; empty for a year. */
  days: HabitDayCell[];
  /** Every week of the year for a year; empty otherwise. */
  weeks: HabitWeekCell[];
};

/** One day of the range; `score` is 0 to 1, null when nothing counted that day or it is still to come. */
export type DayScore = { date: string; score: number | null; inProgress: boolean };

export type StatsSummary = {
  /** Mean score of the range's days before today that have one. */
  average: number | null;
  /** The same for the period before. */
  previousAverage: number | null;
  perfectDays: number;
  /** ISO weekday (1 Monday … 7 Sunday); null with fewer than two weekdays to compare. */
  bestWeekday: number | null;
  worstWeekday: number | null;
  longestStreak: number;
};

export type ChecklistStatsView = {
  kind: StatsKind;
  period: string;
  from: string;
  to: string;
  today: string;
  habits: HabitStats[];
  days: DayScore[];
  summary: StatsSummary;
  /** 24 counts: ticks per hour of the day in the range (ticks made on the day they count for). */
  hours: number[];
};
