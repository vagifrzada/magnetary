import type { BillView } from '@board/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MotionConfig } from 'motion/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components/Toast';
import { CHECKLIST, NOW, URLS } from './checklistFixtures';
import { CurrencyProvider } from '../../lib/currency';
import { createQueryClient } from '../../lib/queryClient';
import { jsonResponse, listServer, mockApi, requestsTo, type Route } from '../../test-utils';
import { CATEGORIES } from '../money/settings/settingsFixtures';
import { BILLS, CLAUDE_BILL, URLS as BILL_URLS } from './billFixtures';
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
    [BILL_URLS.bills]: jsonResponse(200, BILLS),
    [BILL_URLS.categories]: jsonResponse(200, CATEGORIES),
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
    expect(await screen.findByRole('list', { name: 'Bills' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Where it went' })).not.toBeInTheDocument();
  });

  it('puts the bills list under the checklist, and leaves it out of Analytics', async () => {
    const user = userEvent.setup();
    renderExpenses();

    const checklist = await screen.findByRole('region', { name: 'December bills' });
    const list = await screen.findByRole('region', { name: 'Bills' });
    expect(checklist.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(screen.getByRole('tab', { name: 'Analytics' }));

    await screen.findAllByText('Nothing spent in December yet.');
    expect(screen.queryByRole('region', { name: 'Bills' })).not.toBeInTheDocument();
  });

  it('tells a new owner what to do in both bill lists when there are no bills', async () => {
    renderExpenses('/expenses', {
      [URLS.checklist]: jsonResponse(200, []),
      [BILL_URLS.bills]: jsonResponse(200, []),
    });

    await waitFor(() => expect(screen.getAllByText('No bills yet. Add the ones you pay every month.')).toHaveLength(2));
    expect(screen.getByRole('button', { name: 'New bill' })).toBeInTheDocument();
  });

  it('adds a bill from the Monthly bills tab', async () => {
    const user = userEvent.setup();
    const bills = listServer<BillView>(BILLS);
    const { fetchMock } = renderExpenses('/expenses', {
      [BILL_URLS.bills]: bills.route,
      [BILL_URLS.createBill]: () => {
        const created = { ...CLAUDE_BILL, id: 'bill-new', name: 'Netflix', amountMinor: 1500 };
        bills.add(created);
        return jsonResponse(201, created);
      },
    });
    await screen.findByRole('list', { name: 'Bills' });
    const checklistLoads = () => requestsTo(fetchMock, URLS.checklist).length;
    expect(checklistLoads()).toBe(1);

    await user.click(screen.getByRole('button', { name: 'New bill' }));
    const dialog = await screen.findByRole('dialog', { name: 'New bill' });
    await user.type(await within(dialog).findByLabelText('Name'), 'Netflix');
    await user.type(within(dialog).getByLabelText('Amount'), '15');
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'Subscriptions');
    await user.type(within(dialog).getByLabelText('Due day'), '1');
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(await screen.findByText('Bill added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, BILL_URLS.createBill)).toEqual([
      {
        id: expect.any(String),
        name: 'Netflix',
        amount: '15.00',
        currency: 'USD',
        categoryId: 'cat-subscriptions',
        accountId: null,
        schedule: { kind: 'monthly', day: 1 },
      },
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByRole('listitem', { name: 'Netflix' })).toBeInTheDocument();
    await waitFor(() => expect(checklistLoads()).toBe(2));
  });

  it('edits and switches off a bill from the list under the checklist', async () => {
    const user = userEvent.setup();
    const bills = listServer<BillView>(BILLS);
    const { fetchMock } = renderExpenses('/expenses', {
      [BILL_URLS.bills]: bills.route,
      [BILL_URLS.patchBill('bill-claude')]: () => {
        bills.update('bill-claude', { on: false, activeFrom: null });
        return jsonResponse(200, { ...CLAUDE_BILL, on: false, activeFrom: null });
      },
    });
    await screen.findByRole('checkbox', { name: 'Claude' });

    await user.click(await screen.findByRole('button', { name: 'Edit Claude' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit bill' });
    await user.click(await within(dialog).findByRole('switch', { name: 'Active' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Bill saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, BILL_URLS.patchBill('bill-claude'))).toEqual([{ on: false }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(
      await within(await screen.findByRole('listitem', { name: 'Claude' })).findByText('Off'),
    ).toBeInTheDocument();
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
