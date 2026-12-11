import { describe, expect, it } from 'vitest';
import {
  GoalCreate,
  GoalNumber,
  GoalPatch,
  GoalReorder,
  GoalsQuery,
  goalPercent,
  GOAL_NUMBER_MESSAGE,
} from '../src/modules/goals';

const uuid = '0b6f3a7e-2c4d-4e1f-9a8b-1c2d3e4f5a6b';
const week = { kind: 'week', period: '2026-W50', title: 'Run' };

const issuesOf = (
  schema: { safeParse(value: unknown): { success: boolean; error?: { issues: unknown[] } } },
  value: unknown,
) => schema.safeParse(value).error?.issues ?? [];

describe('GoalNumber', () => {
  it.each([
    ['2500', true],
    ['1240.5', true],
    ['0', true],
    ['999999999.99', true],
    ['-5', false],
    ['1000000000', false],
    ['1.234', false],
    ['1e3', false],
    ['', false],
  ])('GoalNumber %s → %s', (value, valid) => {
    expect(GoalNumber.safeParse(value).success).toBe(valid);
  });

  it('says what a number looks like', () => {
    expect(issuesOf(GoalNumber, '-5')).toMatchObject([{ message: GOAL_NUMBER_MESSAGE }]);
  });
});

describe('GoalCreate', () => {
  it('refuses a zero target', () => {
    const result = GoalCreate.safeParse({ ...week, target: '0' });
    expect(result.success).toBe(false);
    expect(result.error?.issues).toMatchObject([{ path: ['target'], message: 'The target must be more than zero.' }]);
  });

  it('accepts 2026-W53 and refuses 2027-W53, 2026-12 on a week, 2026-13 and the day kind', () => {
    expect(GoalCreate.safeParse({ ...week, period: '2026-W53' }).success).toBe(true);
    expect(issuesOf(GoalCreate, { ...week, period: '2027-W53' })).toMatchObject([
      { path: ['period'], message: 'Use a week like 2026-W50.' },
    ]);
    expect(issuesOf(GoalCreate, { ...week, period: '2026-12' })).toMatchObject([
      { path: ['period'], message: 'Use a week like 2026-W50.' },
    ]);
    expect(issuesOf(GoalCreate, { ...week, kind: 'month', period: '2026-13' })).toMatchObject([
      { path: ['period'], message: 'Use a month like 2026-12.' },
    ]);
    expect(issuesOf(GoalCreate, { ...week, kind: 'year', period: '2026-12' })).toMatchObject([
      { path: ['period'], message: 'Use a year like 2026.' },
    ]);
    expect(GoalCreate.safeParse({ ...week, kind: 'day', period: '2026-12-08' }).success).toBe(false);
  });

  it('asks for a target before a unit or a so-far number', () => {
    expect(issuesOf(GoalCreate, { ...week, unit: 'km' })).toMatchObject([
      { path: ['unit'], message: 'Add a target first.' },
    ]);
    expect(issuesOf(GoalCreate, { ...week, current: '3' })).toMatchObject([
      { path: ['current'], message: 'Add a target first.' },
    ]);
    expect(issuesOf(GoalCreate, { ...week, target: null, unit: 'km' })).toMatchObject([
      { path: ['unit'], message: 'Add a target first.' },
    ]);
    expect(GoalCreate.safeParse({ ...week, unit: '' }).success).toBe(true);
    expect(GoalCreate.safeParse({ ...week, target: '10', unit: 'km', current: '3' }).success).toBe(true);
  });

  it('keeps Azerbaijani letters in a title and trims it; refuses an empty or 121-character title', () => {
    const parsed = GoalCreate.parse({ ...week, title: '  Şəki səfərinə qənaət: ğ ı ö ü ç Ə  ' });
    expect(parsed.title).toBe('Şəki səfərinə qənaət: ğ ı ö ü ç Ə');
    expect(issuesOf(GoalCreate, { ...week, title: '   ' })).toMatchObject([
      { path: ['title'], message: 'Give the goal a title.' },
    ]);
    expect(GoalCreate.safeParse({ ...week, title: 'x'.repeat(120) }).success).toBe(true);
    expect(GoalCreate.safeParse({ ...week, title: 'x'.repeat(121) }).success).toBe(false);
  });

  it('trims a unit and refuses one over 12 characters', () => {
    expect(GoalCreate.parse({ ...week, target: '10', unit: ' km ' }).unit).toBe('km');
    expect(GoalCreate.safeParse({ ...week, target: '10', unit: 'x'.repeat(13) }).success).toBe(false);
  });

  it('takes an optional client id', () => {
    expect(GoalCreate.safeParse({ ...week, id: uuid }).success).toBe(true);
    expect(GoalCreate.safeParse({ ...week, id: 'nope' }).success).toBe(false);
  });
});

describe('GoalPatch', () => {
  it('accepts any of the editable fields, a null target included', () => {
    expect(GoalPatch.safeParse({}).success).toBe(true);
    expect(
      GoalPatch.safeParse({ title: 'Run', target: null, unit: 'km', current: '4', done: true, archived: false })
        .success,
    ).toBe(true);
  });

  it('refuses a kind or a period in a patch', () => {
    expect(GoalPatch.safeParse({ kind: 'month' }).success).toBe(false);
    expect(GoalPatch.safeParse({ period: '2026-W51' }).success).toBe(false);
  });
});

describe('GoalsQuery and GoalReorder', () => {
  it('check the period against the kind', () => {
    expect(GoalsQuery.safeParse({ kind: 'week', period: '2026-W50', all: '1' }).success).toBe(true);
    expect(GoalsQuery.safeParse({ kind: 'week', period: '2026-12' }).success).toBe(false);
    expect(GoalsQuery.safeParse({ kind: 'week' }).success).toBe(false);
    expect(GoalReorder.safeParse({ kind: 'month', period: '2026-12', ids: [uuid] }).success).toBe(true);
    expect(GoalReorder.safeParse({ kind: 'month', period: '2026-W50', ids: [uuid] }).success).toBe(false);
  });
});

describe('goalPercent', () => {
  it.each([
    ['1240.50', '2500.00', 49],
    ['0.00', '4.00', 0],
    ['11000.00', '10000.00', 110],
    ['999999999.99', '0.01', 9999999999900],
  ])('%s of %s → %i', (current, target, percent) => {
    expect(goalPercent(current, target)).toBe(percent);
  });
});
