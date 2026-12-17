import { z } from 'zod';
import { isPeriodKey, type PeriodKind } from '../../periods';
import { Uuid } from '../../schemas';
import type { GoalKind } from './types';

export const GOAL_KINDS = ['week', 'month', 'year'] as const satisfies readonly PeriodKind[];

export const GOAL_NUMBER_MESSAGE = 'Use a number from 0 to 999,999,999.99, with up to 2 decimals.';
/** A target or a so-far number: decimal string, up to 9 whole digits and 2 decimals. Not money, but kept as hundredths. */
export const GoalNumber = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/, GOAL_NUMBER_MESSAGE);
export const GoalTarget = GoalNumber.refine((value) => /[1-9]/.test(value), 'The target must be more than zero.');
export const GoalTitle = z.string().trim().min(1, 'Give the goal a title.').max(120);
export const GoalUnit = z.string().trim().max(12);

const GoalKindName = z.enum(GOAL_KINDS);

const PERIOD_MESSAGES = {
  week: 'Use a week like 2026-W50.',
  month: 'Use a month like 2026-12.',
  year: 'Use a year like 2026.',
} as const satisfies Record<GoalKind, string>;

/** Puts an issue on `period` unless it is a key of the goal's kind. */
function checkPeriod(value: { kind: GoalKind; period: string }, ctx: z.RefinementCtx): void {
  if (!isPeriodKey(value.kind, value.period)) {
    ctx.addIssue({ code: 'custom', path: ['period'], message: PERIOD_MESSAGES[value.kind] });
  }
}

const periodShape = { kind: GoalKindName, period: z.string() };

export const GoalsQuery = z.object({ ...periodShape, all: z.literal('1').optional() }).superRefine(checkPeriod);
export type GoalsQuery = z.infer<typeof GoalsQuery>;

export const GoalCreate = z
  .object({
    id: Uuid.optional(),
    ...periodShape,
    title: GoalTitle,
    target: GoalTarget.nullable().optional(),
    unit: GoalUnit.optional(),
    current: GoalNumber.optional(),
  })
  .superRefine((value, ctx) => {
    checkPeriod(value, ctx);
    if (value.target != null) return;
    if (value.unit) ctx.addIssue({ code: 'custom', path: ['unit'], message: 'Add a target first.' });
    if (value.current !== undefined)
      ctx.addIssue({ code: 'custom', path: ['current'], message: 'Add a target first.' });
  });
export type GoalCreate = z.infer<typeof GoalCreate>;

export const GoalPatch = z
  .strictObject({
    title: GoalTitle,
    target: GoalTarget.nullable(),
    unit: GoalUnit,
    current: GoalNumber,
    done: z.boolean(),
    archived: z.boolean(),
  })
  .partial();
export type GoalPatch = z.infer<typeof GoalPatch>;

export const GoalReorder = z.object({ ...periodShape, ids: z.array(Uuid) }).superRefine(checkPeriod);
export type GoalReorder = z.infer<typeof GoalReorder>;
