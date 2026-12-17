import type { GoalKind, GoalView } from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { createQueryClient } from '../../lib/queryClient';
import { deferred, jsonResponse, mockApi, requestsTo, type Route } from '../../test-utils';
import { goal } from './goalFixtures';
import { GoalList } from './GoalList';
import { goalsUrl } from './hooks';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T09:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const PERIODS = { week: '2026-W50', month: '2026-12', year: '2026' } as const;

/** The list route of a period that a test changes, as the server would. */
function serve(kind: GoalKind, initial: GoalView[]) {
  let goals = initial;
  return {
    route: (() => jsonResponse(200, goals)) as Route,
    set(next: GoalView[]) {
      goals = next;
    },
  };
}

function renderList(routes: Record<string, Route>, kind: GoalKind = 'week') {
  const fetchMock = mockApi(routes);
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>
          <GoalList kind={kind} period={PERIODS[kind]} today="2026-12-08" />
        </ToastProvider>
      </MotionConfig>
    </QueryClientProvider>,
  );
  return fetchMock;
}

const LIST = `GET ${goalsUrl('week', PERIODS.week)}`;
const REORDER = 'POST /api/goals/reorder';
const patch = (item: GoalView) => `PATCH /api/goals/${item.id}`;
const move = (item: GoalView) => `POST /api/goals/${item.id}/move`;
const titles = () => screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-label') ?? box.textContent);
const rowOf = (title: string) => screen.getByText(title).closest('li')!;

const READ = goal({ title: 'Oxu' });
const SAVE = goal({ title: 'Şəki səfərinə qənaət', target: '2500.00', current: '1240.50', unit: '$' });
const RUN = goal({ title: 'Ağrısız qaçış' });

describe('GoalList: the add sheet', () => {
  it.each([
    ['week', 'Add goal for this week'],
    ['month', 'Add goal for this month'],
    ['year', 'Add goal for this year'],
  ] as const)('names the period it adds to on the %s tab', async (kind, heading) => {
    const user = userEvent.setup();
    renderList({ [`GET ${goalsUrl(kind, PERIODS[kind])}`]: serve(kind, []).route }, kind);

    await user.click(await screen.findByRole('button', { name: 'Add goal' }));

    const dialog = await screen.findByRole('dialog', { name: heading });
    expect(within(dialog).getByRole('button', { name: 'Add goal' })).toBeInTheDocument();
  });
});

describe('GoalList: reordering', () => {
  it('saves a new order with Move down, sending only the active goals', async () => {
    const user = userEvent.setup();
    const archived = goal({ title: 'Old', archived: true });
    const server = serve('week', [SAVE, READ, RUN, archived]);
    const fetchMock = renderList({
      [LIST]: server.route,
      [REORDER]: () => {
        server.set([READ, SAVE, RUN, archived]);
        return jsonResponse(204);
      },
    });

    const group = await screen.findByRole('group', { name: 'Şəki səfərinə qənaət' });
    await user.click(within(group).getByRole('button', { name: 'Move down' }));

    await waitFor(() =>
      expect(requestsTo(fetchMock, REORDER)).toEqual([
        { kind: 'week', period: '2026-W50', ids: [READ.id, SAVE.id, RUN.id] },
      ]),
    );
    await waitFor(() => expect(requestsTo(fetchMock, LIST)).toHaveLength(2));
    expect(titles()).toEqual(['Oxu', 'Şəki səfərinə qənaət', 'Ağrısız qaçış']);
  });

  it('puts the old order back and says so when saving the order fails', async () => {
    const user = userEvent.setup();
    const server = serve('week', [SAVE, READ, RUN]);
    renderList({ [LIST]: server.route, [REORDER]: jsonResponse(400, { error: 'invalid_reorder' }) });

    const group = await screen.findByRole('group', { name: 'Şəki səfərinə qənaət' });
    await user.click(within(group).getByRole('button', { name: 'Move down' }));

    expect(await screen.findByText('Couldn’t save the order. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(titles()).toEqual(['Şəki səfərinə qənaət', 'Oxu', 'Ağrısız qaçış']));
  });

  it('puts back the order from before the first of two overlapping saves when the last one fails', async () => {
    const user = userEvent.setup();
    const first = deferred();
    const second = deferred();
    const answers = [first, second];
    const server = serve('week', [SAVE, READ, RUN]);
    const fetchMock = renderList({ [LIST]: server.route, [REORDER]: () => answers.shift()!.promise });

    const down = async () =>
      within(await screen.findByRole('group', { name: 'Şəki səfərinə qənaət' })).getByRole('button', {
        name: 'Move down',
      });
    await user.click(await down());
    await user.click(await down());
    expect(titles()).toEqual(['Oxu', 'Ağrısız qaçış', 'Şəki səfərinə qənaət']);

    first.resolve(jsonResponse(204));
    second.resolve(jsonResponse(400, { error: 'invalid_reorder' }));

    expect(await screen.findByText('Couldn’t save the order. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(titles()).toEqual(['Şəki səfərinə qənaət', 'Oxu', 'Ağrısız qaçış']));
    expect(requestsTo(fetchMock, REORDER)).toHaveLength(2);
  });
});

describe('GoalList: reordering over a tick', () => {
  it('puts back only the order when saving it fails, and keeps a tick that landed meanwhile', async () => {
    const user = userEvent.setup();
    const reorder = deferred();
    const tick = deferred();
    const server = serve('week', [SAVE, READ, RUN]);
    renderList({ [LIST]: server.route, [REORDER]: () => reorder.promise, [patch(READ)]: () => tick.promise });

    const group = await screen.findByRole('group', { name: 'Şəki səfərinə qənaət' });
    await user.click(within(group).getByRole('button', { name: 'Move down' }));
    expect(titles()).toEqual(['Oxu', 'Şəki səfərinə qənaət', 'Ağrısız qaçış']);
    await user.click(screen.getByRole('checkbox', { name: 'Oxu' }));
    expect(screen.getByRole('checkbox', { name: 'Oxu' })).toHaveAttribute('aria-checked', 'true');

    reorder.resolve(jsonResponse(400, { error: 'invalid_reorder' }));

    expect(await screen.findByText('Couldn’t save the order. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(titles()).toEqual(['Şəki səfərinə qənaət', 'Oxu', 'Ağrısız qaçış']));
    expect(screen.getByRole('checkbox', { name: 'Oxu' })).toHaveAttribute('aria-checked', 'true');
  });
});

describe('GoalList: moving to the next period', () => {
  it('moves an unfinished goal to next week from its sheet', async () => {
    const user = userEvent.setup();
    const server = serve('week', [SAVE, READ]);
    const fetchMock = renderList({
      [LIST]: server.route,
      [move(SAVE)]: () => {
        server.set([{ ...SAVE, moved: true }, READ]);
        return jsonResponse(201, goal({ title: SAVE.title, period: '2026-W51', carried: true }));
      },
    });

    await user.click(await screen.findByRole('button', { name: `Edit ${SAVE.title}` }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
    await user.click(within(dialog).getByRole('button', { name: 'Move to next week' }));

    expect(await within(screen.getByRole('status')).findByText('Moved to next week')).toBeInTheDocument();
    expect(requestsTo(fetchMock, move(SAVE))).toEqual([undefined]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(within(rowOf(SAVE.title)).getByText('Moved to next week')).toBeInTheDocument());
  });

  it('turns Save, Move and Archive off while the move is waiting', async () => {
    const user = userEvent.setup();
    const answer = deferred();
    renderList({ [LIST]: serve('week', [READ]).route, [move(READ)]: () => answer.promise });

    await user.click(await screen.findByRole('button', { name: 'Edit Oxu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
    await user.click(within(dialog).getByRole('button', { name: 'Move to next week' }));

    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Archive goal' })).toBeDisabled());
    expect(within(dialog).getByRole('button', { name: 'Move to next week' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Save goal' })).toBeDisabled();
    answer.resolve(jsonResponse(500, { error: 'unknown' }));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Archive goal' })).toBeEnabled());
    expect(within(dialog).getByRole('button', { name: 'Move to next week' })).toBeEnabled();
    expect(within(dialog).getByRole('button', { name: 'Save goal' })).toBeEnabled();
  });

  it('says so, and keeps the sheet open, when the move fails', async () => {
    const user = userEvent.setup();
    const server = serve('week', [READ]);
    renderList({ [LIST]: server.route, [move(READ)]: jsonResponse(500, { error: 'unknown' }) });

    await user.click(await screen.findByRole('button', { name: 'Edit Oxu' }));
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Edit goal' })).getByRole('button', {
        name: 'Move to next week',
      }),
    );

    expect(await screen.findByText('Couldn’t move the goal. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Edit goal' })).toBeInTheDocument();
  });

  it('offers no Move for a ticked goal or one already moved', async () => {
    const user = userEvent.setup();
    const ticked = goal({ title: 'Ticked', done: true });
    const moved = goal({ title: 'Moved', moved: true });
    renderList({ [LIST]: serve('week', [ticked, moved, READ]).route });

    for (const title of ['Ticked', 'Moved']) {
      await user.click(await screen.findByRole('button', { name: `Edit ${title}` }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
      expect(within(dialog).getByRole('button', { name: 'Archive goal' })).toBeInTheDocument();
      expect(within(dialog).queryByRole('button', { name: /^Move to next/ })).not.toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    }
  });

  it('keeps a moved goal as history: its box and Archive stay, its progress and fields cannot change', async () => {
    const user = userEvent.setup();
    const moved = { ...SAVE, moved: true };
    const fetchMock = renderList({ [LIST]: serve('week', [moved]).route, [patch(moved)]: jsonResponse(200, moved) });

    await screen.findByRole('checkbox', { name: moved.title });
    const row = rowOf(moved.title);
    expect(within(row).getByText('$1,240.50 of $2,500')).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: /^Update progress/ })).not.toBeInTheDocument();

    await user.click(within(row).getByRole('button', { name: `Edit ${moved.title}` }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
    expect(
      within(dialog).getByText('Moved to next week. Update the copy there; this one stays as it was.'),
    ).toBeVisible();
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Save goal' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /^Move to next/ })).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Archive goal' }));
    expect(await screen.findByText('Goal archived')).toBeInTheDocument();
    expect(requestsTo(fetchMock, patch(moved))).toEqual([{ archived: true }]);
  });

  it('names the move by the tab: Move to next month, Move to next year', async () => {
    const user = userEvent.setup();
    for (const kind of ['month', 'year'] as const) {
      const item = goal({ kind, period: PERIODS[kind], title: `Plan ${kind}` });
      renderList({ [`GET ${goalsUrl(kind, PERIODS[kind])}`]: serve(kind, [item]).route }, kind);

      await user.click(await screen.findByRole('button', { name: `Edit Plan ${kind}` }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
      expect(within(dialog).getByRole('button', { name: `Move to next ${kind}` })).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      cleanup();
    }
  });
});

describe('GoalList: archiving', () => {
  it('turns Save, Move and Archive off while archiving is waiting', async () => {
    const user = userEvent.setup();
    const answer = deferred();
    renderList({ [LIST]: serve('week', [READ]).route, [patch(READ)]: () => answer.promise });

    await user.click(await screen.findByRole('button', { name: 'Edit Oxu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
    await user.click(within(dialog).getByRole('button', { name: 'Archive goal' }));

    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Archive goal' })).toBeDisabled());
    expect(within(dialog).getByRole('button', { name: 'Move to next week' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Save goal' })).toBeDisabled();
    answer.resolve(jsonResponse(500, { error: 'unknown' }));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Archive goal' })).toBeEnabled());
    expect(within(dialog).getByRole('button', { name: 'Move to next week' })).toBeEnabled();
    expect(within(dialog).getByRole('button', { name: 'Save goal' })).toBeEnabled();
  });

  it('archives a goal from its sheet and restores it from Archived (1)', async () => {
    const user = userEvent.setup();
    const server = serve('week', [SAVE, READ]);
    const fetchMock = renderList({
      [LIST]: server.route,
      [patch(SAVE)]: () => {
        const archivedNow = requestsTo(fetchMock, patch(SAVE)).at(-1) as { archived: boolean };
        server.set(archivedNow.archived ? [READ, { ...SAVE, archived: true }] : [READ, SAVE]);
        return jsonResponse(200, SAVE);
      },
    });

    await user.click(await screen.findByRole('button', { name: `Edit ${SAVE.title}` }));
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Edit goal' })).getByRole('button', { name: 'Archive goal' }),
    );

    expect(await screen.findByText('Goal archived')).toBeInTheDocument();
    expect(requestsTo(fetchMock, patch(SAVE))).toEqual([{ archived: true }]);
    await waitFor(() => expect(titles()).toEqual(['Oxu']));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: 'Archived (1)' }));
    await user.click(screen.getByRole('button', { name: `Restore ${SAVE.title}` }));

    expect(await screen.findByText('Goal restored')).toBeInTheDocument();
    expect(requestsTo(fetchMock, patch(SAVE))).toEqual([{ archived: true }, { archived: false }]);
    await waitFor(() => expect(titles()).toEqual(['Oxu', 'Şəki səfərinə qənaət']));
    expect(screen.queryByRole('button', { name: 'Archived (1)' })).not.toBeInTheDocument();
  });

  describe('keeps the keyboard in the list', () => {
    /** A list whose PATCH archives or restores the goal it names, as the server would. */
    function archivable(initial: GoalView[]) {
      const server = serve('week', initial);
      let goals = initial;
      const routes: Record<string, Route> = { [LIST]: server.route };
      for (const item of initial) {
        routes[patch(item)] = () => {
          const body = requestsTo(fetchMock, patch(item)).at(-1) as { archived: boolean };
          // An archived goal goes after the active ones; a restored one joins their end.
          const changed = { ...item, archived: body.archived };
          goals = [...goals.filter((other) => other.id !== item.id && !other.archived), changed].concat(
            goals.filter((other) => other.id !== item.id && other.archived),
          );
          server.set(goals);
          return jsonResponse(200, changed);
        };
      }
      const fetchMock = renderList(routes);
      return fetchMock;
    }

    async function archive(user: ReturnType<typeof userEvent.setup>, title: string) {
      await user.click(await screen.findByRole('button', { name: `Edit ${title}` }));
      const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
      await user.click(within(dialog).getByRole('button', { name: 'Archive goal' }));
      await waitFor(() => expect(screen.queryByRole('checkbox', { name: title })).not.toBeInTheDocument());
    }

    it('moves to the next goal’s box after Archive, and to Add goal when none is left', async () => {
      const user = userEvent.setup();
      archivable([READ, RUN]);

      await archive(user, READ.title);
      await waitFor(() => expect(screen.getByRole('checkbox', { name: RUN.title })).toHaveFocus());

      await archive(user, RUN.title);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Add goal' })).toHaveFocus());
    });

    it('moves to the previous goal’s box after the last one is archived', async () => {
      const user = userEvent.setup();
      archivable([READ, RUN]);

      await archive(user, RUN.title);

      await waitFor(() => expect(screen.getByRole('checkbox', { name: READ.title })).toHaveFocus());
    });

    it('moves to the next Restore after Restore, and to Add goal when the group is gone', async () => {
      const user = userEvent.setup();
      const [one, two] = [goal({ title: 'One', archived: true }), goal({ title: 'Two', archived: true })];
      archivable([READ, one, two]);
      await user.click(await screen.findByRole('button', { name: 'Archived (2)' }));

      await user.click(screen.getByRole('button', { name: 'Restore One' }));
      await screen.findByRole('checkbox', { name: 'One' });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Restore Two' })).toHaveFocus());

      await user.click(screen.getByRole('button', { name: 'Restore Two' }));
      await screen.findByRole('checkbox', { name: 'Two' });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Add goal' })).toHaveFocus());
    });
  });

  it('says so when archiving or restoring fails', async () => {
    const user = userEvent.setup();
    const gone = goal({ title: 'Gone', archived: true });
    renderList({
      [LIST]: serve('week', [READ, gone]).route,
      [patch(READ)]: jsonResponse(500, { error: 'unknown' }),
      [patch(gone)]: jsonResponse(500, { error: 'unknown' }),
    });

    await user.click(await screen.findByRole('button', { name: 'Edit Oxu' }));
    await user.click(
      within(await screen.findByRole('dialog', { name: 'Edit goal' })).getByRole('button', { name: 'Archive goal' }),
    );
    expect(await screen.findByText('Couldn’t archive the goal. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Edit goal' })).toBeInTheDocument();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));

    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));
    await user.click(screen.getByRole('button', { name: 'Restore Gone' }));
    expect(await screen.findByText('Couldn’t restore the goal. Try again.')).toBeInTheDocument();
  });

  it('shows the empty line and the Archived group when every goal is archived', async () => {
    const user = userEvent.setup();
    renderList({
      [LIST]: serve('week', [goal({ title: 'One', archived: true }), goal({ title: 'Two', archived: true })]).route,
    });

    expect(await screen.findByText('No goals for this week yet. Add the first one.')).toBeInTheDocument();
    expect(screen.queryByText(/ of \d+/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Archived (2)' }));
    expect(screen.getByText('One')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore Two' })).toBeInTheDocument();
  });
});
