import type { GOAL_KINDS } from './schemas';

export type GoalKind = (typeof GOAL_KINDS)[number];

export type GoalView = {
  id: string;
  kind: GoalKind;
  period: string;
  title: string;
  /** '2500.00'; null for a goal that is only ticked. */
  target: string | null;
  /** So far, '1240.50'; '0.00' without a target. */
  current: string;
  /** '' when none. */
  unit: string;
  done: boolean;
  archived: boolean;
  /** Copied into the next period. */
  moved: boolean;
  /** A copy from the previous period. */
  carried: boolean;
};
