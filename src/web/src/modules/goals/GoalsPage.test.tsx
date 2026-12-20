import type { GoalView } from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { createQueryClient } from '../../lib/queryClient';
import { deferred, jsonResponse, mockApi, requestsTo, type Route } from '../../test-utils';
import { goal, goalsRoutes } from './goalFixtures';
import { GoalsPage } from './GoalsPage';

// "Now" is Tuesday 2026-12-08, 13:00 in Baku, in week 2026-W50.
const NOW = new Date('2026-12-08T09:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname + search}</output>;
}

const location = () => screen.getByTestId('location').textContent;

const listUrl = (kind: string, period: string) => `GET /api/goals?kind=${kind}&period=${period}&all=1`;

function renderGoals(
  entry = '/goals',
  routes: Record<string, Route> = goalsRoutes('week', '2026-W50', []),
  client = createQueryClient(),
) {
  const fetchMock = mockApi(routes);
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  render(
    <QueryClientProvider client={client}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>
          <MemoryRouter initialEntries={[entry]}>
            <GoalsPage />
            <Where />
          </MemoryRouter>
        </ToastProvider>
      </MotionConfig>
    </QueryClientProvider>,
  );
  return fetchMock;
}

describe('GoalsPage', () => {
  it('opens on This week, Dec 7 – 13, 2026, and asks for 2026-W50 with archived goals', async () => {
    const fetchMock = renderGoals();

    expect(screen.getByRole('heading', { level: 1, name: 'Goals' })).toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: 'Goal period' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'This week' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'This week' })).toHaveClass('bg-ink', 'text-white');
    expect(screen.getByRole('tab', { name: 'This month' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'This month' })).not.toHaveClass('bg-ink');
    expect(screen.getByRole('tab', { name: 'This year' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText('Dec 7 – 13, 2026')).toBeInTheDocument();
    await screen.findByText('No goals for this week yet. Add the first one.');
    expect(requestsTo(fetchMock, listUrl('week', '2026-W50'))).toHaveLength(1);
  });

  it('switches to This month and This year and keeps the tab in ?tab=', async () => {
    const user = userEvent.setup();
    const fetchMock = renderGoals('/goals', {
      ...goalsRoutes('week', '2026-W50', []),
      ...goalsRoutes('month', '2026-12', []),
      ...goalsRoutes('year', '2026', []),
    });

    await user.click(screen.getByRole('tab', { name: 'This month' }));
    expect(screen.getByRole('tab', { name: 'This month' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('December 2026')).toBeInTheDocument();
    expect(location()).toBe('/goals?tab=month');
    await screen.findByText('No goals for this month yet. Add the first one.');
    expect(requestsTo(fetchMock, listUrl('month', '2026-12'))).toHaveLength(1);

    await user.click(screen.getByRole('tab', { name: 'This year' }));
    expect(screen.getByText('2026', { selector: 'h2' })).toBeInTheDocument();
    expect(location()).toBe('/goals?tab=year');
    await screen.findByText('No goals for this year yet. Add the first one.');
    expect(requestsTo(fetchMock, listUrl('year', '2026'))).toHaveLength(1);

    await user.click(screen.getByRole('tab', { name: 'This week' }));
    expect(location()).toBe('/goals');
  });

  it('moves between the tabs with the arrow keys', async () => {
    const user = userEvent.setup();
    renderGoals('/goals', { ...goalsRoutes('week', '2026-W50', []), ...goalsRoutes('month', '2026-12', []) });

    screen.getByRole('tab', { name: 'This week' }).focus();
    await user.keyboard('{ArrowRight}');

    expect(screen.getByRole('tab', { name: 'This month' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'This month' })).toHaveFocus();
    expect(location()).toBe('/goals?tab=month');
  });

  it('steps back and forward a period and drops ?period= on the current one', async () => {
    const user = userEvent.setup();
    renderGoals('/goals', {
      ...goalsRoutes('week', '2026-W49', []),
      ...goalsRoutes('week', '2026-W50', []),
      ...goalsRoutes('week', '2026-W51', []),
    });
    await screen.findByText('No goals for this week yet. Add the first one.');

    await user.click(screen.getByRole('button', { name: 'Previous week' }));
    expect(location()).toBe('/goals?period=2026-W49');
    expect(screen.getByText('Nov 30 – Dec 6, 2026')).toBeInTheDocument();
    expect(screen.getByText('Last week')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next week' }));
    expect(location()).toBe('/goals');
    expect(screen.getByText('Dec 7 – 13, 2026')).toBeInTheDocument();
    expect(screen.getByText('This week', { selector: 'span' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next week' }));
    expect(location()).toBe('/goals?period=2026-W51');
    expect(screen.getByText('Dec 14 – 20, 2026')).toBeInTheDocument();
    expect(screen.getByText('Next week', { selector: 'span' })).toBeInTheDocument();
  });

  it('names the step buttons after the tab', async () => {
    const user = userEvent.setup();
    renderGoals('/goals?tab=month', goalsRoutes('month', '2026-12', []));
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'This year' }));
    expect(screen.getByRole('button', { name: 'Previous year' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next year' })).toBeInTheDocument();
  });

  it.each([
    ['?period=2026-13', 'week', '2026-W50'],
    ['?period=2026-12', 'week', '2026-W50'],
    ['?tab=decade', 'week', '2026-W50'],
    ['?tab=month&period=2026-W50', 'month', '2026-12'],
  ])('shows the current period for %s and asks for no other', async (search, kind, period) => {
    const fetchMock = renderGoals(`/goals${search}`, goalsRoutes(kind as 'week' | 'month', period, []));

    await screen.findByText(/^No goals for this (week|month) yet/);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([listUrl(kind, period).slice(4)]);
  });

  it('opens on 2026-W53, Dec 28, 2026 – Jan 3, 2027, on New Year’s Day 2027', async () => {
    vi.setSystemTime(new Date('2027-01-01T08:00:00Z'));
    const fetchMock = renderGoals('/goals', goalsRoutes('week', '2026-W53', []));

    expect(screen.getByText('Dec 28, 2026 – Jan 3, 2027')).toBeInTheDocument();
    await screen.findByText('No goals for this week yet. Add the first one.');
    expect(requestsTo(fetchMock, listUrl('week', '2026-W53'))).toHaveLength(1);
  });

  it('shows a numeric goal’s progress, percent and bar', async () => {
    renderGoals(
      '/goals',
      goalsRoutes('week', '2026-W50', [
        goal({ title: 'Save', target: '2500.00', current: '1240.50', unit: '$' }),
        goal({ title: 'Run', target: '10000.00', current: '11000.00', unit: '' }),
        goal({ title: 'Just a tick' }),
      ]),
    );

    const save = (await screen.findByText('Save')).closest('li')!;
    expect(within(save).getByText('$1,240.50 of $2,500')).toBeInTheDocument();
    expect(within(save).getByText('49%')).toBeInTheDocument();
    expect(within(save).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '49');
    expect(within(save).getByRole('progressbar')).toHaveAttribute('aria-valuetext', '49%');
    expect(within(save).getByRole('progressbar')).toHaveAttribute('aria-label', 'Save progress');

    const run = screen.getByText('Run').closest('li')!;
    expect(within(run).getByText('11,000 of 10,000')).toBeInTheDocument();
    expect(within(run).getByText('110%')).toBeInTheDocument();
    expect(within(run).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    expect(within(run).getByRole('progressbar')).toHaveAttribute('aria-valuetext', '110%');
    expect(within(run).getByRole('progressbar').firstElementChild).toHaveStyle({ width: '100%' });

    expect(within(screen.getByText('Just a tick').closest('li')!).queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('shows 1 of 3 and the empty lines for this, a past and a future period', async () => {
    const user = userEvent.setup();
    renderGoals('/goals', {
      ...goalsRoutes('week', '2026-W49', []),
      ...goalsRoutes('week', '2026-W50', [
        goal({ title: 'One', done: true }),
        goal({ title: 'Two' }),
        goal({ title: 'Three' }),
        goal({ title: 'Four', archived: true }),
      ]),
      ...goalsRoutes('week', '2026-W51', []),
      ...goalsRoutes('year', '2026', []),
    });

    const region = screen.getByRole('region', { name: 'Goals' });
    expect(await within(region).findByText('1 of 3')).toBeInTheDocument();
    expect(within(region).getByRole('checkbox', { name: 'One' })).toBeChecked();
    expect(within(region).queryByText('Four')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Previous week' }));
    expect(await screen.findByText('No goals were set for that week.')).toBeInTheDocument();
    expect(screen.queryByText(/of \d/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next week' }));
    await user.click(screen.getByRole('button', { name: 'Next week' }));
    expect(await screen.findByText('No goals for next week yet. Add the first one.')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'This year' }));
    expect(await screen.findByText('No goals for this year yet. Add the first one.')).toBeInTheDocument();
  });

  describe('sheets', () => {
    it('puts an Add goal pill under the rows, also when the period has none, and opens the add sheet', async () => {
      const user = userEvent.setup();
      renderGoals('/goals', goalsRoutes('week', '2026-W50', []));

      const add = await screen.findByRole('button', { name: 'Add goal' });
      expect(add).toHaveClass('rounded-full');
      await user.click(add);

      expect(await screen.findByRole('dialog', { name: 'Add goal for this week' })).toBeInTheDocument();
    });

    it('gives each row a 44 px pencil named Edit and the title, which opens that goal’s sheet', async () => {
      const user = userEvent.setup();
      renderGoals(
        '/goals',
        goalsRoutes('week', '2026-W50', [
          goal({ title: 'Read' }),
          goal({ title: 'Save', target: '2500.00', current: '1240.50', unit: '$' }),
        ]),
      );

      const pencil = await screen.findByRole('button', { name: 'Edit Save' });
      expect(pencil).toHaveClass('size-11');
      expect(screen.getByRole('button', { name: 'Edit Read' })).toBeInTheDocument();
      await user.click(pencil);

      const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
      expect(within(dialog).getByLabelText('Title')).toHaveValue('Save');
      expect(within(dialog).getByLabelText('Target (optional)')).toHaveValue('2500');
    });

    it('makes a numeric goal’s progress line a button that names the goal and shows the progress', async () => {
      const user = userEvent.setup();
      renderGoals(
        '/goals',
        goalsRoutes('week', '2026-W50', [
          goal({ title: 'Read' }),
          goal({ title: 'Save', target: '2500.00', current: '1240.50', unit: '$' }),
        ]),
      );

      const progress = await screen.findByRole('button', { name: /^Update progress for Save/ });
      expect(progress).toHaveAccessibleName(expect.stringContaining('$1,240.50 of $2,500'));
      expect(screen.getAllByRole('button', { name: /^Update progress for/ })).toHaveLength(1);
      // A chevron after the percent shows that the line can be tapped.
      expect(progress.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument();
      await user.click(progress);

      const dialog = await screen.findByRole('dialog', { name: 'Update progress' });
      expect(within(dialog).getByLabelText('So far')).toHaveValue('1240.50');
    });
  });

  describe('ticking', () => {
    function serve(initial: GoalView) {
      let current = initial;
      return {
        list: (() => jsonResponse(200, [current])) as Route,
        set: (change: Partial<GoalView>) => {
          current = { ...current, ...change };
        },
        get current() {
          return current;
        },
      };
    }

    it('ticks a goal at once, and puts it back with a toast when saving fails', async () => {
      const user = userEvent.setup();
      const row = goal({ title: 'Read' });
      const server = serve(row);
      const first = deferred();
      const second = deferred();
      const answers = [first, second];
      const fetchMock = renderGoals('/goals', {
        [listUrl('week', '2026-W50')]: server.list,
        [`PATCH /api/goals/${row.id}`]: () => answers.shift()!.promise,
      });
      const box = await screen.findByRole('checkbox', { name: 'Read' });
      expect(box).toHaveAttribute('aria-checked', 'false');

      await user.click(box);
      expect(box).toHaveAttribute('aria-checked', 'true');
      server.set({ done: true });
      first.resolve(jsonResponse(200, server.current));
      await vi.waitFor(() => expect(requestsTo(fetchMock, listUrl('week', '2026-W50'))).toHaveLength(2));
      expect(requestsTo(fetchMock, `PATCH /api/goals/${row.id}`)).toEqual([{ done: true }]);
      expect(screen.getByRole('checkbox', { name: 'Read' })).toHaveAttribute('aria-checked', 'true');

      await user.click(screen.getByRole('checkbox', { name: 'Read' }));
      expect(screen.getByRole('checkbox', { name: 'Read' })).toHaveAttribute('aria-checked', 'false');
      second.resolve(jsonResponse(500, { error: 'unknown' }));
      expect(await screen.findByText('Couldn’t update the goal. Try again.')).toBeInTheDocument();
      expect(requestsTo(fetchMock, `PATCH /api/goals/${row.id}`)).toEqual([{ done: true }, { done: false }]);
      await vi.waitFor(() =>
        expect(screen.getByRole('checkbox', { name: 'Read' })).toHaveAttribute('aria-checked', 'true'),
      );
    });

    it('reloads Home after a tick, so its tile follows', async () => {
      const user = userEvent.setup();
      const row = goal({ title: 'Read' });
      const server = serve(row);
      const fetchMock = renderGoals('/goals', {
        [listUrl('week', '2026-W50')]: server.list,
        [`PATCH /api/goals/${row.id}`]: jsonResponse(200, { ...row, done: true }),
      });

      await user.click(await screen.findByRole('checkbox', { name: 'Read' }));

      await vi.waitFor(() => expect(requestsTo(fetchMock, listUrl('week', '2026-W50'))).toHaveLength(2));
    });

    describe('ticks that overlap', () => {
      const patch = (row: GoalView) => `PATCH /api/goals/${row.id}`;

      function setup(client = createQueryClient()) {
        const rows = [goal({ title: 'Read' }), goal({ title: 'Walk' })];
        const answers = new Map(rows.map((row) => [row.id, deferred()]));
        const fetchMock = renderGoals(
          '/goals',
          {
            ...goalsRoutes('week', '2026-W50', rows),
            ...goalsRoutes('week', '2026-W51', []),
            ...Object.fromEntries(rows.map((row) => [patch(row), () => answers.get(row.id)!.promise])),
          },
          client,
        );
        return { rows, answers, fetchMock };
      }

      const box = (name: string) => screen.getByRole('checkbox', { name });

      it('puts back only the goal that failed, and leaves the other ticked', async () => {
        const user = userEvent.setup();
        const { rows, answers } = setup();
        await user.click(await screen.findByRole('checkbox', { name: 'Read' }));
        await user.click(box('Walk'));
        expect(box('Read')).toHaveAttribute('aria-checked', 'true');
        expect(box('Walk')).toHaveAttribute('aria-checked', 'true');

        answers.get(rows[0]!.id)!.resolve(jsonResponse(500, { error: 'unknown' }));

        expect(await screen.findByText('Couldn’t update the goal. Try again.')).toBeInTheDocument();
        await vi.waitFor(() => expect(box('Read')).toHaveAttribute('aria-checked', 'false'));
        expect(box('Walk')).toHaveAttribute('aria-checked', 'true');
      });

      it('puts every goal back when all of them fail', async () => {
        const user = userEvent.setup();
        const { rows, answers } = setup();
        await user.click(await screen.findByRole('checkbox', { name: 'Read' }));
        await user.click(box('Walk'));

        answers.get(rows[1]!.id)!.resolve(jsonResponse(500, { error: 'unknown' }));
        answers.get(rows[0]!.id)!.resolve(jsonResponse(500, { error: 'unknown' }));

        await vi.waitFor(() => expect(box('Read')).toHaveAttribute('aria-checked', 'false'));
        expect(box('Walk')).toHaveAttribute('aria-checked', 'false');
      });

      it('still shows the toast when a tick fails after the period changed', async () => {
        const user = userEvent.setup();
        const { rows, answers } = setup();
        await user.click(await screen.findByRole('checkbox', { name: 'Read' }));
        await user.click(screen.getByRole('button', { name: 'Next week' }));
        await screen.findByText('No goals for next week yet. Add the first one.');
        expect(screen.queryByRole('checkbox', { name: 'Read' })).not.toBeInTheDocument();

        answers.get(rows[0]!.id)!.resolve(jsonResponse(500, { error: 'unknown' }));

        expect(await screen.findByText('Couldn’t update the goal. Try again.')).toBeInTheDocument();
      });

      it('reloads the list and Home once, after the last tick', async () => {
        const user = userEvent.setup();
        const client = createQueryClient();
        const invalidate = vi.spyOn(client, 'invalidateQueries');
        const { rows, answers, fetchMock } = setup(client);
        const reloads = (key: string) => invalidate.mock.calls.filter(([filters]) => filters?.queryKey?.[0] === key);
        await user.click(await screen.findByRole('checkbox', { name: 'Read' }));
        await user.click(box('Walk'));

        answers.get(rows[0]!.id)!.resolve(jsonResponse(200, { ...rows[0], done: true }));
        await vi.waitFor(() => expect(box('Read')).toHaveAttribute('aria-checked', 'true'));
        await new Promise((done) => setTimeout(done, 20));
        expect(reloads('goals')).toHaveLength(0);
        expect(reloads('home')).toHaveLength(0);
        expect(requestsTo(fetchMock, listUrl('week', '2026-W50'))).toHaveLength(1);

        answers.get(rows[1]!.id)!.resolve(jsonResponse(200, { ...rows[1], done: true }));

        await vi.waitFor(() => expect(requestsTo(fetchMock, listUrl('week', '2026-W50'))).toHaveLength(2));
        expect(reloads('goals')).toHaveLength(1);
        expect(reloads('home')).toHaveLength(1);
      });

      it('does not reload the list when an edit settles while a tick is still waiting', async () => {
        const user = userEvent.setup();
        const row = goal({ title: 'Read' });
        const tick = deferred();
        let patches = 0;
        const fetchMock = renderGoals('/goals', {
          ...goalsRoutes('week', '2026-W50', [row]),
          [patch(row)]: () => (++patches === 1 ? tick.promise : Promise.resolve(jsonResponse(200, row))),
        });
        await user.click(await screen.findByRole('checkbox', { name: 'Read' }));
        await user.click(screen.getByRole('button', { name: 'Edit Read' }));
        const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
        await user.type(within(dialog).getByLabelText('Title'), ' more');
        await user.click(within(dialog).getByRole('button', { name: 'Save goal' }));
        await new Promise((done) => setTimeout(done, 20));

        // The period's saves go one after another: the edit is only sent once the tick is answered.
        expect(requestsTo(fetchMock, patch(row))).toEqual([{ done: true }]);
        expect(requestsTo(fetchMock, listUrl('week', '2026-W50'))).toHaveLength(1);
        expect(box('Read')).toHaveAttribute('aria-checked', 'true');

        tick.resolve(jsonResponse(200, { ...row, done: true }));

        await screen.findByText('Goal saved');
        expect(requestsTo(fetchMock, patch(row))).toEqual([{ done: true }, { title: 'Read more' }]);
        await vi.waitFor(() =>
          expect(requestsTo(fetchMock, listUrl('week', '2026-W50')).length).toBeGreaterThanOrEqual(2),
        );
      });

      it('keeps a goal ticked while another is moved, and reloads once the tick has settled', async () => {
        const user = userEvent.setup();
        const client = createQueryClient();
        const invalidate = vi.spyOn(client, 'invalidateQueries');
        const [read, walk] = [goal({ title: 'Read' }), goal({ title: 'Walk' })];
        const tick = deferred();
        const fetchMock = renderGoals(
          '/goals',
          {
            ...goalsRoutes('week', '2026-W50', [read, walk]),
            [patch(read)]: () => tick.promise,
            [`POST /api/goals/${walk.id}/move`]: jsonResponse(201, goal({ title: 'Walk', period: '2026-W51' })),
          },
          client,
        );
        const invalidated = (key: unknown[]) =>
          invalidate.mock.calls.filter(([filters]) => JSON.stringify(filters?.queryKey) === JSON.stringify(key));
        await user.click(await screen.findByRole('checkbox', { name: 'Read' }));
        await user.click(screen.getByRole('button', { name: 'Edit Walk' }));
        const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
        await user.click(within(dialog).getByRole('button', { name: 'Move to next week' }));
        await new Promise((done) => setTimeout(done, 20));

        // The move waits for the tick, as the period's saves go one after another.
        expect(box('Read')).toHaveAttribute('aria-checked', 'true');
        expect(requestsTo(fetchMock, listUrl('week', '2026-W50'))).toHaveLength(1);
        expect(invalidated(['home'])).toHaveLength(0);

        tick.resolve(jsonResponse(200, { ...read, done: true }));

        await screen.findByText('Moved to next week');
        expect(invalidated(['goals', 'week', '2026-W51'])).toHaveLength(1);
        await vi.waitFor(() =>
          expect(requestsTo(fetchMock, listUrl('week', '2026-W50')).length).toBeGreaterThanOrEqual(2),
        );
        expect(invalidated(['home']).length).toBeGreaterThanOrEqual(2);
      });

      it('reloads another period after an add while a tick on this one is waiting', async () => {
        const user = userEvent.setup();
        const row = goal({ title: 'Read' });
        const fetchMock = renderGoals('/goals', {
          ...goalsRoutes('week', '2026-W50', [row]),
          ...goalsRoutes('week', '2026-W51', []),
          [patch(row)]: () => deferred().promise,
          'POST /api/goals': jsonResponse(201, goal({ title: 'Plan', period: '2026-W51' })),
        });
        await user.click(await screen.findByRole('checkbox', { name: 'Read' }));
        await user.click(screen.getByRole('button', { name: 'Next week' }));
        await user.click(await screen.findByRole('button', { name: 'Add goal' }));
        const dialog = await screen.findByRole('dialog', { name: 'Add goal for next week' });
        await user.type(within(dialog).getByLabelText('Title'), 'Plan');
        await user.click(within(dialog).getByRole('button', { name: 'Add goal' }));

        await vi.waitFor(() => expect(requestsTo(fetchMock, listUrl('week', '2026-W51'))).toHaveLength(2));
      });

      it('reloads once when two ticks settle together', async () => {
        const user = userEvent.setup();
        const client = createQueryClient();
        const invalidate = vi.spyOn(client, 'invalidateQueries');
        const { rows, answers } = setup(client);
        await user.click(await screen.findByRole('checkbox', { name: 'Read' }));
        await user.click(box('Walk'));

        answers.get(rows[0]!.id)!.resolve(jsonResponse(200, { ...rows[0], done: true }));
        answers.get(rows[1]!.id)!.resolve(jsonResponse(200, { ...rows[1], done: true }));

        await vi.waitFor(() =>
          expect(invalidate.mock.calls.filter(([f]) => f?.queryKey?.[0] === 'home')).toHaveLength(1),
        );
        await new Promise((done) => setTimeout(done, 20));
        expect(invalidate.mock.calls.filter(([f]) => f?.queryKey?.[0] === 'goals')).toHaveLength(1);
      });
    });
  });

  it('tags a copy From last week and a moved goal Moved to next week, with month and year words on those tabs', async () => {
    const user = userEvent.setup();
    const tags = (kind: 'week' | 'month' | 'year', period: string) =>
      goalsRoutes(kind, period, [
        goal({ kind, period, title: `Copy ${kind}`, carried: true }),
        goal({ kind, period, title: `Moved ${kind}`, moved: true }),
        goal({ kind, period, title: `Plain ${kind}` }),
      ]);
    renderGoals('/goals', { ...tags('week', '2026-W50'), ...tags('month', '2026-12'), ...tags('year', '2026') });

    const row = async (title: string) => (await screen.findByText(title)).closest('li')!;
    expect(within(await row('Copy week')).getByText('From last week')).toBeInTheDocument();
    expect(within(await row('Moved week')).getByText('Moved to next week')).toBeInTheDocument();
    expect(within(await row('Plain week')).queryByText(/last week|next week/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'This month' }));
    expect(within(await row('Copy month')).getByText('From last month')).toBeInTheDocument();
    expect(within(await row('Moved month')).getByText('Moved to next month')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'This year' }));
    expect(within(await row('Copy year')).getByText('From last year')).toBeInTheDocument();
    expect(within(await row('Moved year')).getByText('Moved to next year')).toBeInTheDocument();
  });

  it('never shows the previous period’s goals while the next one loads', async () => {
    const user = userEvent.setup();
    const next = deferred();
    renderGoals('/goals', {
      ...goalsRoutes('week', '2026-W50', [goal({ title: 'This week’s goal' })]),
      [listUrl('week', '2026-W51')]: () => next.promise,
    });
    await screen.findByText('This week’s goal');

    await user.click(screen.getByRole('button', { name: 'Next week' }));

    expect(screen.queryByText('This week’s goal')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Goals' })).toHaveAttribute('aria-busy', 'true');
    next.resolve(jsonResponse(200, []));
    expect(await screen.findByText('No goals for next week yet. Add the first one.')).toBeInTheDocument();
  });

  it('offers to try again when the goals do not load', async () => {
    const user = userEvent.setup();
    let fail = true;
    renderGoals('/goals', {
      [listUrl('week', '2026-W50')]: () => (fail ? jsonResponse(500, { error: 'unknown' }) : jsonResponse(200, [])),
    });

    expect(await screen.findByText('Couldn’t load these goals.')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('No goals for this week yet. Add the first one.')).toBeInTheDocument();
  });
});
