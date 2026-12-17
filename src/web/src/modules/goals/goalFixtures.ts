import type { GoalKind, GoalView } from '@magnetary/shared';
import { jsonResponse, type Route } from '../../test-utils';
import { goalsUrl } from './hooks';

let next = 0;

/** A goal that is only ticked, in the week of 2026-12-08, with every field a test does not care about filled in. */
export function goal(overrides: Partial<GoalView> = {}): GoalView {
  next += 1;
  return {
    id: `00000000-0000-4000-8000-${String(next).padStart(12, '0')}`,
    kind: 'week',
    period: '2026-W50',
    title: `Goal ${next}`,
    target: null,
    current: '0.00',
    unit: '',
    done: false,
    archived: false,
    moved: false,
    carried: false,
    ...overrides,
  };
}

/** The list request of one period, answered with `goals`. */
export function goalsRoutes(kind: GoalKind, period: string, goals: GoalView[]): Record<string, Route> {
  return { [`GET ${goalsUrl(kind, period)}`]: jsonResponse(200, goals) };
}
