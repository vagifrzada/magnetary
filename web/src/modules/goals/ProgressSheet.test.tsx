import type { GoalView } from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { createQueryClient } from '../../lib/queryClient';
import { jsonResponse, listServer, mockApi, requestsTo, type Route } from '../../test-utils';
import { goal, goalsRoutes } from './goalFixtures';
import { GoalList } from './GoalList';
import { goalsUrl } from './hooks';
import { ProgressSheet } from './ProgressSheet';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T09:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function providers(children: React.ReactNode) {
  return (
    <QueryClientProvider client={createQueryClient()}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>{children}</ToastProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}

function renderSheet(saved: GoalView, routes: Record<string, Route>) {
  const fetchMock = mockApi(routes);
  const onClose = vi.fn();
  render(providers(<ProgressSheet open kind="week" period="2026-W50" goal={saved} onClose={onClose} />));
  return { fetchMock, onClose };
}

const SAVE = goal({ title: 'Şəki səfərinə qənaət', target: '2500.00', current: '1240.50', unit: '$' });
const PATCH = `PATCH /api/goals/${SAVE.id}`;
const REFRESH_ROUTES = goalsRoutes('week', '2026-W50', [SAVE]);

describe('ProgressSheet', () => {
  it('starts at the goal’s progress and says what the target is', async () => {
    renderSheet(SAVE, {});

    const dialog = await screen.findByRole('dialog', { name: 'Update progress' });
    expect(within(dialog).getByText('Şəki səfərinə qənaət')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('So far')).toHaveValue('1240.50');
    expect(within(dialog).getByLabelText('So far')).toHaveAttribute('inputmode', 'decimal');
    expect(within(dialog).getByLabelText('So far')).toHaveAccessibleDescription('of $2,500');
  });

  it('updates progress with a decimal comma and says Progress updated', async () => {
    const user = userEvent.setup();
    const books = goal({ title: 'Oxu', target: '4.00', current: '1.00', unit: 'books' });
    const route = `PATCH /api/goals/${books.id}`;
    const { fetchMock, onClose } = renderSheet(books, { [route]: jsonResponse(200, books), ...REFRESH_ROUTES });

    const dialog = await screen.findByRole('dialog', { name: 'Update progress' });
    await user.clear(within(dialog).getByLabelText('So far'));
    await user.type(within(dialog).getByLabelText('So far'), '3,5');
    await user.click(within(dialog).getByRole('button', { name: 'Update progress' }));

    expect(await screen.findByText('Progress updated')).toBeInTheDocument();
    expect(requestsTo(fetchMock, route)).toEqual([{ current: '3.50' }]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['', 'Enter a number like 2500 or 12.5.'],
    ['-5', 'Use a number of 0 or more.'],
    ['1234567890', 'Use a number under 1,000,000,000.'],
    ['1.234', 'Enter a number like 2500 or 12.5.'],
  ])('refuses %j without a request', async (typed, message) => {
    const user = userEvent.setup();
    const { fetchMock, onClose } = renderSheet(SAVE, {});

    const dialog = await screen.findByRole('dialog', { name: 'Update progress' });
    await user.clear(within(dialog).getByLabelText('So far'));
    if (typed !== '') await user.type(within(dialog).getByLabelText('So far'), typed);
    await user.click(within(dialog).getByRole('button', { name: 'Update progress' }));

    expect(within(dialog).getByLabelText('So far')).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows the goal ticked once the answer says it reached its target', async () => {
    const user = userEvent.setup();
    const books = goal({ title: 'Oxu', target: '4.00', current: '3.00', unit: 'books' });
    const server = listServer<GoalView>([books]);
    const fetchMock = mockApi({
      [`GET ${goalsUrl('week', '2026-W50')}`]: server.route,
      [`PATCH /api/goals/${books.id}`]: () => {
        server.update(books.id, { current: '4.00', done: true });
        return jsonResponse(200, { ...books, current: '4.00', done: true });
      },
    });
    render(providers(<GoalList kind="week" period="2026-W50" today="2026-12-08" />));

    expect(await screen.findByRole('checkbox', { name: 'Oxu' })).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: /^Update progress for Oxu/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Update progress' });
    await user.clear(within(dialog).getByLabelText('So far'));
    await user.type(within(dialog).getByLabelText('So far'), '4');
    await user.click(within(dialog).getByRole('button', { name: 'Update progress' }));

    expect(await screen.findByText('Progress updated')).toBeInTheDocument();
    expect(requestsTo(fetchMock, `PATCH /api/goals/${books.id}`)).toEqual([{ current: '4.00' }]);
    expect(await screen.findByRole('checkbox', { name: 'Oxu', checked: true })).toBeInTheDocument();
    expect(screen.getByText('4 of 4 books')).toBeInTheDocument();
  });
});
