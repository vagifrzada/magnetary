import { monthsBack } from '@board/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { CHECKLIST, NOW, URLS } from '../../features/board/boardFixtures';
import { CurrencyProvider } from '../../lib/currency';
import { createQueryClient } from '../../lib/queryClient';
import { jsonResponse, mockApi } from '../../test-utils';
import { ExpensesPage } from './ExpensesPage';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderExpenses(entry = '/expenses') {
  mockApi({
    [URLS.checklist]: jsonResponse(200, CHECKLIST),
    [URLS.accounts]: jsonResponse(200, []),
    'GET /api/expenses/spending?currency=USD&months=12': jsonResponse(200, {
      months: monthsBack('2026-12', 12),
      categories: [],
      totals: Array(12).fill(0),
    }),
    'GET /api/money/networth?currency=USD&days=365': jsonResponse(200, []),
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
  return router;
}

describe('ExpensesPage', () => {
  it('opens on Monthly bills with this month’s checklist', async () => {
    renderExpenses();

    expect(screen.getByRole('heading', { level: 1, name: 'Expenses' })).toBeInTheDocument();
    expect(screen.getByRole('tablist')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Monthly bills' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Analytics' })).toHaveAttribute('aria-selected', 'false');
    expect(await screen.findByRole('region', { name: 'December bills' })).toBeInTheDocument();
    expect(await screen.findByRole('checkbox', { name: 'Claude' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'By category' })).not.toBeInTheDocument();
  });

  it('shows the spending report under Analytics and keeps the tab in ?tab=analytics', async () => {
    const user = userEvent.setup();
    const router = renderExpenses();

    await user.click(screen.getByRole('tab', { name: 'Analytics' }));

    expect(router.state.location.search).toBe('?tab=analytics');
    expect(screen.getByRole('tab', { name: 'Analytics' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('No spending this month yet.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'December bills' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('opens on Analytics when the address says so', async () => {
    renderExpenses('/expenses?tab=analytics');

    expect(screen.getByRole('tab', { name: 'Analytics' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('No spending this month yet.')).toBeInTheDocument();
  });

  it('goes back to Monthly bills with the browser’s Back', async () => {
    const user = userEvent.setup();
    const router = renderExpenses();
    await user.click(screen.getByRole('tab', { name: 'Analytics' }));
    await screen.findByText('No spending this month yet.');

    await act(() => router.navigate(-1));

    expect(router.state.location.search).toBe('');
    expect(screen.getByRole('tab', { name: 'Monthly bills' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('checkbox', { name: 'Claude' })).toBeInTheDocument();
  });
});
