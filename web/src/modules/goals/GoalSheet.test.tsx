import type { GoalView } from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { createQueryClient } from '../../lib/queryClient';
import { deferred, jsonResponse, mockApi, requestsTo, type Route } from '../../test-utils';
import { goal } from './goalFixtures';
import { GoalSheet } from './GoalSheet';

afterEach(() => {
  vi.unstubAllGlobals();
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function renderSheet(goalToEdit: GoalView | null, routes: Record<string, Route>) {
  const fetchMock = mockApi(routes);
  const onClose = vi.fn();
  const client = createQueryClient();
  const sheet = (shown: GoalView | null) => (
    <QueryClientProvider client={client}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>
          <GoalSheet
            open
            title={shown ? 'Edit goal' : 'Add goal'}
            kind="week"
            period="2026-W50"
            goal={shown}
            onClose={onClose}
          />
        </ToastProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
  const { rerender } = render(sheet(goalToEdit));
  /** The goal as the list hands it over after its cache changed, with the sheet still open. */
  const showGoal = (shown: GoalView) => rerender(sheet(shown));
  return { fetchMock, onClose, showGoal };
}

const ADD = 'POST /api/goals';
const REFRESH_ROUTES = {
  'GET /api/goals?kind=week&period=2026-W50&all=1': jsonResponse(200, []),
};
const created = (overrides: Partial<GoalView> = {}) => jsonResponse(201, goal(overrides));

describe('GoalSheet', () => {
  it('adds a plain goal to the period on screen with a client id and says Goal added', async () => {
    const user = userEvent.setup();
    const { fetchMock, onClose } = renderSheet(null, { [ADD]: created(), ...REFRESH_ROUTES });

    const dialog = await screen.findByRole('dialog', { name: 'Add goal' });
    expect(within(dialog).queryByLabelText('So far')).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Title'), 'Ağrısız qaçış');
    await user.click(within(dialog).getByRole('button', { name: 'Add goal' }));

    expect(await screen.findByText('Goal added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, ADD)).toEqual([
      { id: expect.stringMatching(UUID), kind: 'week', period: '2026-W50', title: 'Ağrısız qaçış' },
    ]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('adds a numeric goal typed with a space and a decimal comma', async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderSheet(null, { [ADD]: created(), ...REFRESH_ROUTES });

    const dialog = await screen.findByRole('dialog', { name: 'Add goal' });
    await user.type(within(dialog).getByLabelText('Title'), 'Şəki səfərinə qənaət');
    await user.type(within(dialog).getByLabelText('Target (optional)'), '2 500');
    await user.type(within(dialog).getByLabelText('Unit (optional)'), '$');
    await user.type(within(dialog).getByLabelText('So far'), '1240,5');
    await user.click(within(dialog).getByRole('button', { name: 'Add goal' }));

    await screen.findByText('Goal added');
    expect(requestsTo(fetchMock, ADD)).toEqual([
      {
        id: expect.stringMatching(UUID),
        kind: 'week',
        period: '2026-W50',
        title: 'Şəki səfərinə qənaət',
        target: '2500.00',
        unit: '$',
        current: '1240.50',
      },
    ]);
  });

  it('counts an empty So far as 0 and an empty Unit as no unit', async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderSheet(null, { [ADD]: created(), ...REFRESH_ROUTES });

    const dialog = await screen.findByRole('dialog', { name: 'Add goal' });
    await user.type(within(dialog).getByLabelText('Title'), 'Oxu');
    await user.type(within(dialog).getByLabelText('Target (optional)'), '4');
    await user.click(within(dialog).getByRole('button', { name: 'Add goal' }));

    await screen.findByText('Goal added');
    expect(requestsTo(fetchMock, ADD)).toEqual([
      expect.objectContaining({ title: 'Oxu', target: '4.00', unit: '', current: '0.00' }),
    ]);
  });

  it('limits the title to 120 characters and the unit to 12', async () => {
    renderSheet(null, {});
    const dialog = await screen.findByRole('dialog', { name: 'Add goal' });
    expect(within(dialog).getByLabelText('Title')).toHaveAttribute('maxlength', '120');
    expect(within(dialog).getByLabelText('Unit (optional)')).toHaveAttribute('maxlength', '12');
    expect(within(dialog).getByLabelText('Target (optional)')).toHaveAttribute('inputmode', 'decimal');
    expect(within(dialog).getByText('A number to reach, like 2500 or 4.')).toBeInTheDocument();
    expect(within(dialog).getByText('Like $ or books.')).toBeInTheDocument();
  });

  it.each([
    ['Target (optional)', '-5', 'Use a number of 0 or more.'],
    ['Target (optional)', '1234567890', 'Use a number under 1,000,000,000.'],
    ['Target (optional)', '1.234', 'Enter a number like 2500 or 12.5.'],
    ['Target (optional)', '0', 'The target must be more than zero.'],
    ['Unit (optional)', 'books', 'Add a target first.'],
    ['Title', '', 'Give the goal a title.'],
  ])('puts %s %j on its field as “%s” and sends nothing', async (label, typed, message) => {
    const user = userEvent.setup();
    const { fetchMock } = renderSheet(null, {});

    const dialog = await screen.findByRole('dialog', { name: 'Add goal' });
    if (label !== 'Title') await user.type(within(dialog).getByLabelText('Title'), 'Goal');
    if (typed !== '') await user.type(within(dialog).getByLabelText(label), typed);
    await user.click(within(dialog).getByRole('button', { name: 'Add goal' }));

    const field = within(dialog).getByLabelText(label);
    expect(field).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(field).toBeInvalid();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a So far that is not a number, on the So far field', async () => {
    const user = userEvent.setup();
    const { fetchMock } = renderSheet(null, {});

    const dialog = await screen.findByRole('dialog', { name: 'Add goal' });
    await user.type(within(dialog).getByLabelText('Title'), 'Goal');
    await user.type(within(dialog).getByLabelText('Target (optional)'), '10');
    await user.type(within(dialog).getByLabelText('So far'), '-1');
    await user.click(within(dialog).getByRole('button', { name: 'Add goal' }));

    expect(within(dialog).getByLabelText('So far')).toHaveAccessibleDescription('Use a number of 0 or more.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the same id when Add goal is pressed again after a failure', async () => {
    const user = userEvent.setup();
    let calls = 0;
    const { fetchMock } = renderSheet(null, {
      [ADD]: () => (++calls === 1 ? jsonResponse(500, { error: 'internal' }) : created()),
      ...REFRESH_ROUTES,
    });

    const dialog = await screen.findByRole('dialog', { name: 'Add goal' });
    await user.type(within(dialog).getByLabelText('Title'), 'Ağrısız qaçış');
    await user.click(within(dialog).getByRole('button', { name: 'Add goal' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Couldn’t save. Try again.');
    await user.click(within(dialog).getByRole('button', { name: 'Add goal' }));

    await screen.findByText('Goal added');
    const [first, second] = requestsTo(fetchMock, ADD) as { id: string }[];
    expect(first!.id).toMatch(UUID);
    expect(second!.id).toBe(first!.id);
  });

  it('sends a new id after id_conflict and says an earlier try may have been saved', async () => {
    const user = userEvent.setup();
    let calls = 0;
    const { fetchMock } = renderSheet(null, {
      [ADD]: () => (++calls === 1 ? jsonResponse(409, { error: 'id_conflict' }) : created()),
      ...REFRESH_ROUTES,
    });

    const dialog = await screen.findByRole('dialog', { name: 'Add goal' });
    await user.type(within(dialog).getByLabelText('Title'), 'Ağrısız qaçış');
    await user.click(within(dialog).getByRole('button', { name: 'Add goal' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'An earlier try may have been saved. Check the list, then add the goal again.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Add goal' }));

    await screen.findByText('Goal added');
    const [first, second] = requestsTo(fetchMock, ADD) as { id: string }[];
    expect(first!.id).toMatch(UUID);
    expect(second!.id).toMatch(UUID);
    expect(second!.id).not.toBe(first!.id);
  });

  it('sends one request when Add goal is pressed twice before the answer', async () => {
    const user = userEvent.setup();
    const answer = deferred();
    const { fetchMock } = renderSheet(null, { [ADD]: () => answer.promise, ...REFRESH_ROUTES });

    const dialog = await screen.findByRole('dialog', { name: 'Add goal' });
    await user.type(within(dialog).getByLabelText('Title'), 'Oxu');
    await user.dblClick(within(dialog).getByRole('button', { name: /^Add/ }));
    answer.resolve(created());

    await screen.findByText('Goal added');
    expect(requestsTo(fetchMock, ADD)).toHaveLength(1);
  });

  it('saves an edit, and sends target null once the target is emptied', async () => {
    const user = userEvent.setup();
    const saved = goal({ title: 'Şəki', target: '2500.00', current: '1240.50', unit: '$' });
    const route = `PATCH /api/goals/${saved.id}`;
    const { fetchMock, onClose } = renderSheet(saved, { [route]: jsonResponse(200, saved), ...REFRESH_ROUTES });

    const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
    expect(within(dialog).getByLabelText('Title')).toHaveValue('Şəki');
    expect(within(dialog).getByLabelText('Target (optional)')).toHaveValue('2500');
    expect(within(dialog).getByLabelText('Unit (optional)')).toHaveValue('$');
    expect(within(dialog).getByLabelText('So far')).toHaveValue('1240.50');

    await user.type(within(dialog).getByLabelText('Title'), ' 2');
    await user.type(within(dialog).getByLabelText('Target (optional)'), '0');
    await user.click(within(dialog).getByRole('button', { name: 'Save goal' }));
    expect(await screen.findByText('Goal saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, route)).toEqual([{ title: 'Şəki 2', target: '25000.00' }]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('sends only what was edited, so progress saved meanwhile is not undone', async () => {
    const user = userEvent.setup();
    const opened = goal({ title: 'Şəki', target: '2500.00', current: '1240.50', unit: '$' });
    const route = `PATCH /api/goals/${opened.id}`;
    const { fetchMock, showGoal } = renderSheet(opened, { [route]: jsonResponse(200, opened), ...REFRESH_ROUTES });
    const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });

    // Progress is updated while the sheet is open (from another tab, say), and the list's cache follows it.
    showGoal({ ...opened, current: '2000.00' });
    await user.type(within(dialog).getByLabelText('Title'), ' trip');
    await user.click(within(dialog).getByRole('button', { name: 'Save goal' }));

    await screen.findByText('Goal saved');
    expect(requestsTo(fetchMock, route)).toEqual([{ title: 'Şəki trip' }]);
  });

  it('sends nothing and closes when nothing was changed', async () => {
    const user = userEvent.setup();
    const opened = goal({ title: 'Şəki', target: '2500.00', current: '1240.50', unit: '$' });
    const route = `PATCH /api/goals/${opened.id}`;
    const { fetchMock, onClose } = renderSheet(opened, { [route]: jsonResponse(200, opened), ...REFRESH_ROUTES });

    const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
    await user.click(within(dialog).getByRole('button', { name: 'Save goal' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(requestsTo(fetchMock, route)).toEqual([]);
    expect(screen.queryByText('Goal saved')).not.toBeInTheDocument();
  });

  it('empties Unit and So far with the target and sends only target null', async () => {
    const user = userEvent.setup();
    const saved = goal({ title: 'Şəki', target: '2500.00', current: '1240.50', unit: '$' });
    const route = `PATCH /api/goals/${saved.id}`;
    const { fetchMock } = renderSheet(saved, { [route]: jsonResponse(200, saved), ...REFRESH_ROUTES });

    const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
    await user.clear(within(dialog).getByLabelText('Target (optional)'));
    expect(within(dialog).queryByLabelText('So far')).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText('Unit (optional)')).toHaveValue('');
    await user.click(within(dialog).getByRole('button', { name: 'Save goal' }));

    await screen.findByText('Goal saved');
    expect(requestsTo(fetchMock, route)).toEqual([{ target: null }]);
  });

  it('says a goal is archived on the form when the server says so', async () => {
    const user = userEvent.setup();
    const saved = goal({ title: 'Old' });
    const route = `PATCH /api/goals/${saved.id}`;
    renderSheet(saved, { [route]: jsonResponse(409, { error: 'goal_archived' }) });

    const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
    await user.type(within(dialog).getByLabelText('Title'), ' goal');
    await user.click(within(dialog).getByRole('button', { name: 'Save goal' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This goal is archived. Restore it first.');
  });

  it('shows goal_has_no_target as the general line, as no visible field holds it', async () => {
    const user = userEvent.setup();
    const saved = goal({ title: 'Old' });
    const route = `PATCH /api/goals/${saved.id}`;
    renderSheet(saved, { [route]: jsonResponse(409, { error: 'goal_has_no_target' }) });

    const dialog = await screen.findByRole('dialog', { name: 'Edit goal' });
    await user.type(within(dialog).getByLabelText('Title'), ' goal');
    await user.click(within(dialog).getByRole('button', { name: 'Save goal' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Add a target first.');
  });

  it('shows the server’s message next to its field for a validation answer', async () => {
    const user = userEvent.setup();
    renderSheet(null, {
      [ADD]: jsonResponse(400, {
        error: 'validation',
        issues: [{ path: ['unit'], message: 'Too long for a unit.' }],
      }),
    });

    const dialog = await screen.findByRole('dialog', { name: 'Add goal' });
    await user.type(within(dialog).getByLabelText('Title'), 'Goal');
    await user.type(within(dialog).getByLabelText('Target (optional)'), '5');
    await user.type(within(dialog).getByLabelText('Unit (optional)'), 'km');
    await user.click(within(dialog).getByRole('button', { name: 'Add goal' }));

    await within(dialog).findByText('Too long for a unit.');
    expect(within(dialog).getByLabelText('Unit (optional)')).toHaveAccessibleDescription(
      expect.stringContaining('Too long for a unit.'),
    );
  });
});
