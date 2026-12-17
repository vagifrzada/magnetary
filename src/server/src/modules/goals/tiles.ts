import {
  fromMinor,
  GOAL_KINDS,
  GOALS_TILES,
  goalPercent,
  periodKey,
  type GoalKind,
  type GoalsWeekTile,
} from '@magnetary/shared';
import { and, eq, isNull, or } from 'drizzle-orm';
import { mine } from '../scope';
import type { TileProvider } from '../types';
import { goals } from './schema';

/** Where a kind wins a tie: the week, then the month, then the year. */
const KIND_RANK = Object.fromEntries(GOAL_KINDS.map((kind, rank) => [kind, rank])) as Record<GoalKind, number>;

/**
 * This week's ticked count, and the unfinished goal with a target that is furthest along among this week's, this
 * month's and this year's. A tie goes to the week, then the month, then the year, then the goal's position.
 */
export const goalsWeekTile: TileProvider<GoalsWeekTile> = {
  id: GOALS_TILES.week,
  async load(_deps, { today, scope }) {
    const week = periodKey('week', today);
    const rows = await scope.db
      .select()
      .from(goals)
      .where(
        and(
          mine(goals, scope),
          isNull(goals.archivedAt),
          or(
            and(eq(goals.kind, 'week'), eq(goals.period, week)),
            and(eq(goals.kind, 'month'), eq(goals.period, periodKey('month', today))),
            and(eq(goals.kind, 'year'), eq(goals.period, periodKey('year', today))),
          ),
        ),
      );

    const thisWeek = rows.filter((row) => row.kind === 'week');
    const furthest = rows
      .filter((row) => !row.done && row.targetHundredths !== null)
      .map((row) => ({ row, percent: goalPercent(fromMinor(row.currentHundredths), fromMinor(row.targetHundredths!)) }))
      .sort(
        (a, b) =>
          b.percent - a.percent ||
          KIND_RANK[a.row.kind as GoalKind] - KIND_RANK[b.row.kind as GoalKind] ||
          a.row.position - b.row.position ||
          a.row.createdAt.getTime() - b.row.createdAt.getTime(),
      )[0];

    return {
      week,
      done: thisWeek.filter((row) => row.done).length,
      total: thisWeek.length,
      furthest: furthest
        ? {
            title: furthest.row.title,
            current: fromMinor(furthest.row.currentHundredths),
            target: fromMinor(furthest.row.targetHundredths!),
            unit: furthest.row.unit,
            percent: furthest.percent,
          }
        : null,
    };
  },
};
