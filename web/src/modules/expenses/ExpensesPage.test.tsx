import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { CHECKLIST, NOW, URLS } from './checklistFixtures';
import { CurrencyProvider } from '../../lib/currency';
import { createQueryClient } from '../../lib/queryClient';
import { jsonResponse, mockApi, type Route } from '../../test-utils';
import { analyticsUrl, emptyAnalyticsView } from './analytics/analyticsFixtures';
import { ExpensesPage } from './ExpensesPage';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderExpenses(entry = '/expenses', overrides: Record<string, Route> = {}) {
  const fetchMock = mockApi({
    [URLS.checklist]: jsonResponse(200, CHECKLIST),
    [URLS.accounts]: jsonResponse(200, []),
    [analyticsUrl('2026-12')]: jsonResponse(200, emptyAnalyticsView()),
    ...overrides,
  });
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const router = createMemoryRouter(
    [
      {
        path: '/expenses',
        element: (
          <QueryClientProvider client={client}>
            <CurrencyProvider>
              <MotionConfig reducedMotion="user">
                <ToastProvider>
                  <ExpensesPage />
                </ToastProvider>
              </MotionConfig>
            </CurrencyProvider>
          </QueryClientProvider>
        ),
      },
    ],
    { initialEntries: [entry] },
  );
  render(<RouterProvider router={router} />);
  return { router, fetchMock };
}

describe('ExpensesPage', () => {
  it('opens on Monthly bills with this month’s checklist', async () => {
    renderExpenses();

    expect(screen.getByRole('heading', { level: 1, name: 'Expenses' })).toBeInTheDocument();
    expect(screen.getByRole('tablist')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Monthly bills' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Monthly bills' })).toHaveClass('bg-ink', 'text-white');
    expect(screen.getByRole('tab', { name: 'Analytics' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'Analytics' })).not.toHaveClass('bg-ink');
    expect(await screen.findByRole('region', { name: 'December bills' })).toBeInTheDocument();
    expect(await screen.findByRole('checkbox', { name: 'Claude' })).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'All bills' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Where it went' })).not.toBeInTheDocument();
  });

  it('links to All bills from Monthly bills, under the month’s list, and not from Analytics', async () => {
    const user = userEvent.setup();
    renderExpenses();

    const checklist = await screen.findByRole('region', { name: 'December bills' });
    const link = await screen.findByRole('link', { name: 'All bills' });
    expect(link).toHaveAttribute('href', '/expenses/bills');
    expect(checklist.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Bills' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New bill' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Analytics' }));

    await screen.findAllByText('Nothing spent in December yet.');
    expect(screen.queryByRole('link', { name: 'All bills' })).not.toBeInTheDocument();
  });

  it('shows the analytics under Analytics, with the month switcher, and keeps the tab in ?tab=analytics', async () => {
    const user = userEvent.setup();
    const { router } = renderExpenses();

    await user.click(screen.getByRole('tab', { name: 'Analytics' }));

    expect(router.state.location.search).toBe('?tab=analytics');
    expect(screen.getByRole('tab', { name: 'Analytics' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findAllByText('Nothing spent in December yet.')).not.toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'December bills' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('opens on Analytics when the address says so', async () => {
    renderExpenses('/expenses?tab=analytics');

    expect(screen.getByRole('tab', { name: 'Analytics' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findAllByText('Nothing spent in December yet.')).not.toHaveLength(0);
  });

  it('goes back to Monthly bills with the browser’s Back', async () => {
    const user = userEvent.setup();
    const { router } = renderExpenses();
    await user.click(screen.getByRole('tab', { name: 'Analytics' }));
    await screen.findAllByText('Nothing spent in December yet.');

    await act(() => router.navigate(-1));

    expect(router.state.location.search).toBe('');
    expect(screen.getByRole('tab', { name: 'Monthly bills' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('checkbox', { name: 'Claude' })).toBeInTheDocument();
  });

  it('only moves focus when the open tab is chosen again, with no history entry', async () => {
    const user = userEvent.setup();
    const { router } = renderExpenses('/expenses?tab=analytics');
    const key = router.state.location.key;
    await screen.findAllByText('Nothing spent in December yet.');

    await user.click(screen.getByRole('tab', { name: 'Analytics' }));

    expect(screen.getByRole('tab', { name: 'Analytics' })).toHaveFocus();
    expect(router.state.historyAction).toBe('POP');
    expect(router.state.location.key).toBe(key);
  });

  it('keeps the rest of the query string when switching tabs', async () => {
    const user = userEvent.setup();
    const { router } = renderExpenses('/expenses?month=2026-11', {
      [analyticsUrl('2026-11')]: jsonResponse(200, emptyAnalyticsView('2026-11', 'past')),
    });
    await screen.findByRole('region', { name: 'December bills' });

    await user.click(screen.getByRole('tab', { name: 'Analytics' }));

    expect(router.state.location.search).toBe('?month=2026-11&tab=analytics');
    await screen.findAllByText('Nothing was spent in November.');

    await user.click(screen.getByRole('tab', { name: 'Monthly bills' }));

    expect(router.state.location.search).toBe('?month=2026-11');
    expect(await screen.findByRole('region', { name: 'December bills' })).toBeInTheDocument();
  });
});
