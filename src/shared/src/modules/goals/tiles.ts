export const GOALS_TILES = { week: 'goals-week' } as const;

export type GoalsWeekTile = {
  /** This week's key, '2026-W50'. */
  week: string;
  done: number;
  /** This week's goals that are not archived. */
  total: number;
  /** The unfinished goal with a target that is furthest along this week, this month or this year. */
  furthest: { title: string; current: string; target: string; unit: string; percent: number } | null;
};
