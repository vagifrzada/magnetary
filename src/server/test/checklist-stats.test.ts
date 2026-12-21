import type { DaySchedule, HabitStats } from '@magnetary/shared';
import { describe, expect, it } from 'vitest';
import { checklistStats, streakTile, type StatsInput, type StatsRow } from '../src/modules/checklist/stats';

const TODAY = '2026-12-21'; // a Monday

function row(date: string, patch: Partial<StatsRow> = {}): StatsRow {
  return {
    createdFor: date,
    completedOn: null,
    templateItemId: 'h1',
    dropped: false,
    archived: false,
    subItems: [],
    tickedDay: null,
    tickedMinute: null,
    ...patch,
  };
}

const done = (date: string, patch: Partial<StatsRow> = {}) => row(date, { completedOn: date, ...patch });

function input(rows: StatsRow[], schedule: DaySchedule = { kind: 'none' }): StatsInput {
  return {
    templates: [{ id: 't1', name: 'Routine', schedule, endsOn: null }],
    habits: [{ id: 'h1', templateId: 't1', text: 'Read book', position: 0, endsOn: null }],
    rows,
    today: TODAY,
  };
}

function habit(rows: StatsRow[], kind: 'week' | 'month' | 'year' = 'month', period = '2026-12'): HabitStats {
  const view = checklistStats(input(rows), kind, period);
  expect(view.habits).toHaveLength(1);
  return view.habits[0]!;
}

const cell = (h: HabitStats, date: string) => h.days.find((day) => day.date === date)!;

// Dec 12–14 done, 15 removed from the day, 16 never opened, 17–20 done.
const history = [
  done('2026-12-12'),
  done('2026-12-13'),
  done('2026-12-14'),
  row('2026-12-15', { dropped: true }),
  done('2026-12-17'),
  done('2026-12-18'),
  done('2026-12-19'),
  done('2026-12-20'),
];

describe('checklistStats', () => {
  it('counts a never-opened day as a miss and a removed one as rest', () => {
    const h = habit(history);
    expect(cell(h, '2026-12-15').state).toBe('rest');
    expect(cell(h, '2026-12-16').state).toBe('miss');
    expect(cell(h, '2026-12-11').state).toBe('none');
    expect(h.currentStreak).toBe(4);
    expect(h.bestStreak).toBe(4);
    // Counted: 12, 13, 14, 16, 17, 18, 19, 20 (the rest day and today are left out); 7 done.
    expect(h.doneRate).toBeCloseTo(7 / 8);
  });

  it('keeps a streak across a rest day', () => {
    const h = habit([done('2026-12-18'), row('2026-12-19', { dropped: true }), done('2026-12-20')]);
    expect(h.currentStreak).toBe(2);
  });

  it('leaves today out until it is done', () => {
    const open = habit([...history, row(TODAY)]);
    expect(cell(open, TODAY).state).toBe('pending');
    expect(open.currentStreak).toBe(4);
    expect(open.doneRate).toBeCloseTo(7 / 8);

    const ticked = habit([...history, done(TODAY)]);
    expect(cell(ticked, TODAY).state).toBe('done');
    expect(ticked.currentStreak).toBe(5);
    expect(ticked.bestStreak).toBe(5);
  });

  it('gives partial credit by leaf sub-items and lets it break the streak', () => {
    const subItems = [
      { text: 'News', done: true },
      { text: 'Mail', done: false, subItems: [{ text: 'Work', done: true }, { text: 'Home', done: false }] },
    ];
    const h = habit([done('2026-12-18'), row('2026-12-19', { subItems }), done('2026-12-20')]);
    expect(cell(h, '2026-12-19')).toEqual({ date: '2026-12-19', state: 'partial', credit: 2 / 3 });
    expect(h.currentStreak).toBe(1);
  });

  it('counts a ticked row as done even when it was removed or archived', () => {
    const h = habit([done('2026-12-19', { dropped: true }), done('2026-12-20', { archived: true })]);
    expect(cell(h, '2026-12-19').state).toBe('done');
    expect(cell(h, '2026-12-20').state).toBe('done');
    expect(h.currentStreak).toBe(2);
  });

  it('skips days the schedule does not fill', () => {
    // Weekdays only: Fri 18 done, the weekend not due, Mon 21 (today) open.
    const view = checklistStats(input([done('2026-12-17'), done('2026-12-18')], { kind: 'weekdays' }), 'month', '2026-12');
    const h = view.habits[0]!;
    expect(cell(h, '2026-12-19').state).toBe('not_due');
    expect(cell(h, '2026-12-20').state).toBe('not_due');
    expect(h.currentStreak).toBe(2);
  });

  it('treats a scheduled day with no row as a day the template was not filling', () => {
    // Daily: done 12–14, archived 15–18 (the job filled nothing), restored and done 19–20.
    const rows = [done('2026-12-12'), done('2026-12-13'), done('2026-12-14'), done('2026-12-19'), done('2026-12-20')];
    const h = checklistStats(input(rows, { kind: 'daily' }), 'month', '2026-12').habits[0]!;
    expect(cell(h, '2026-12-16').state).toBe('not_due');
    expect(h.doneRate).toBe(1);
    expect(h.currentStreak).toBe(5);
    // A filled day left unticked is still a miss.
    const missed = checklistStats(input([...rows, row('2026-12-17')], { kind: 'daily' }), 'month', '2026-12');
    expect(cell(missed.habits[0]!, '2026-12-17').state).toBe('miss');
  });

  it('gives a past period the same longest streak as the Home tile', () => {
    const view = checklistStats(input(history), 'month', '2026-11');
    expect(view.habits).toEqual([]);
    expect(view.summary.longestStreak).toBe(streakTile(input(history)).habits[0]!.current);
  });

  it('stops a habit from the day it was deleted', () => {
    const base = input(history);
    const view = checklistStats(
      { ...base, habits: [{ ...base.habits[0]!, endsOn: '2026-12-17' }] },
      'month',
      '2026-12',
    );
    const h = view.habits[0]!;
    expect(cell(h, '2026-12-17').state).toBe('none');
    expect(cell(h, '2026-12-16').state).toBe('miss');
    expect(streakTile({ ...base, habits: [{ ...base.habits[0]!, endsOn: '2026-12-17' }] }).habits).toEqual([]);
  });

  it('scores a carried one-off only on the day it is ticked', () => {
    const oneOff = row('2026-12-15', { templateItemId: null, completedOn: '2026-12-18' });
    const view = checklistStats({ ...input([oneOff]), habits: [], templates: [] }, 'month', '2026-12');
    const score = (date: string) => view.days.find((day) => day.date === date)!.score;
    expect(score('2026-12-15')).toBe(0);
    expect(score('2026-12-16')).toBeNull();
    expect(score('2026-12-17')).toBeNull();
    expect(score('2026-12-18')).toBe(1);
    expect(view.summary.perfectDays).toBe(1);
  });

  it('scores a day by credit and averages the days before today', () => {
    const subItems = [{ text: 'a', done: true }, { text: 'b', done: false }];
    const rows = [
      done('2026-12-14'),
      row('2026-12-14', { templateItemId: null, subItems }),
      done('2026-12-15'),
      done(TODAY),
    ];
    const view = checklistStats(input(rows), 'week', '2026-W51');
    const day = (date: string) => view.days.find((d) => d.date === date)!;
    expect(view.days).toHaveLength(7);
    expect(day('2026-12-14').score).toBeCloseTo(0.75);
    expect(day('2026-12-15').score).toBe(1);
    expect(day('2026-12-16').score).toBeNull();
    expect(view.summary.average).toBeCloseTo(0.875);
    expect(view.summary.bestWeekday).toBe(2);
    expect(view.summary.worstWeekday).toBe(1);
    const thisWeek = checklistStats(input(rows), 'week', '2026-W52');
    expect(thisWeek.days[0]).toEqual({ date: TODAY, score: 1, inProgress: true });
    expect(thisWeek.summary.average).toBeNull();
    expect(thisWeek.summary.previousAverage).toBeCloseTo(0.875);
  });

  it('returns empty cells for a week still to come', () => {
    const view = checklistStats(input(history), 'week', '2026-W53');
    expect(view.from).toBe('2026-12-28');
    expect(view.to).toBe('2027-01-03');
    expect(view.habits[0]!.days.every((day) => day.state === 'none')).toBe(true);
    expect(view.habits[0]!.doneRate).toBeNull();
    expect(view.days.every((day) => day.score === null)).toBe(true);
    expect(view.summary.average).toBeNull();
  });

  it('gives the year one cell per ISO week', () => {
    const view = checklistStats(input(history), 'year', '2026');
    const h = view.habits[0]!;
    expect(h.days).toEqual([]);
    expect(h.weeks[0]!.week).toBe('2026-W01');
    expect(h.weeks.at(-1)!.week).toBe('2026-W53');
    expect(h.weeks.find((w) => w.week === '2026-W50')!.rate).toBeCloseTo(1); // Dec 12–13
    expect(h.weeks.find((w) => w.week === '2026-W01')!.rate).toBeNull();
  });

  it('counts tick hours only for ticks made on the day they count for', () => {
    const rows = [
      done('2026-12-17', { tickedDay: '2026-12-17', tickedMinute: 7 * 60 + 30 }),
      done('2026-12-18', { tickedDay: '2026-12-18', tickedMinute: 8 * 60 }),
      done('2026-12-19', { tickedDay: '2026-12-20', tickedMinute: 60 }),
    ];
    const view = checklistStats(input(rows), 'month', '2026-12');
    expect(view.hours).toHaveLength(24);
    expect(view.hours[7]).toBe(1);
    expect(view.hours[8]).toBe(1);
    expect(view.hours[1]).toBe(0);
    expect(view.habits[0]!.usualMinute).toBe(7 * 60 + 30);
  });

  it('hides a deleted habit with nothing counted in the period', () => {
    const base = input([row('2026-12-12', { dropped: true }), row('2026-12-13', { dropped: true })]);
    const deleted = { ...base, habits: [{ ...base.habits[0]!, endsOn: '2026-12-14' }] };
    expect(checklistStats(deleted, 'month', '2026-12').habits).toEqual([]);
    // A habit still in use stays, even with nothing counted yet.
    expect(checklistStats(base, 'month', '2026-12').habits).toHaveLength(1);
  });

  it('lists no habit that never landed on a list', () => {
    expect(checklistStats(input([]), 'month', '2026-12').habits).toEqual([]);
    expect(streakTile(input([])).habits).toEqual([]);
  });
});

describe('streakTile', () => {
  it('agrees with the page and sorts by the current streak', () => {
    const base = input(history);
    const tile = streakTile({
      ...base,
      habits: [...base.habits, { id: 'h2', templateId: 't1', text: 'Plan', position: 1, endsOn: null }],
      rows: [...history, done('2026-12-20', { templateItemId: 'h2' })],
    });
    expect(tile).toEqual({
      date: TODAY,
      habits: [
        { templateItemId: 'h1', text: 'Read book', current: 4, best: 4 },
        { templateItemId: 'h2', text: 'Plan', current: 1, best: 1 },
      ],
    });
  });
});
