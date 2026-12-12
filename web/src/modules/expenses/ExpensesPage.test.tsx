import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, requestsTo, type Route } from '../../test-utils';
import { analyticsUrl, emptyAnalyticsView } from './analytics/analyticsFixtures';
import { NOW, monthRoutes, monthView, renderExpenses as render, URLS } from './monthFixtures';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderExpenses(entry = '/expenses', overrides: Record<string, Route> = {}) {
  return render(
    entry,
    monthRoutes({ [analyticsUrl('2026-12')]: jsonResponse(200, emptyAnalyticsView()), ...overrides }),
  );
}

describe('ExpensesPage', () => {
  describe('when the Baku date changes while the page is open', () => {
    /** The phone wakes up on another day in Baku. */
    function wakeUpOn(instant: string) {
      vi.setSystemTime(new Date(instant));
      document.dispatchEvent(new Event('visibilitychange'));
    }

    it('reads a month that has just started again, so its list is stored', async () => {
      const january = '2027-01';
      const { fetchMock } = renderExpenses(`/expenses?month=${january}`, {
        [URLS.month(january)]: () => jsonResponse(200, monthView({ month: january, state: 'future' })),
      });
      await screen.findByRole('region', { name: 'January bills' });
      expect(requestsTo(fetchMock, URLS.month(january))).toHaveLength(1);

      // 00:30 on Jan 1 in Baku.
      await act(async () => wakeUpOn('2026-12-31T20:30:00Z'));

      await vi.waitFor(() => expect(requestsTo(fetchMock, URLS.month(january))).toHaveLength(2));
    });

    it('reads the analytics again, since they count the days so far', async () => {
      const { fetchMock } = renderExpenses('/expenses?tab=analytics');
      await screen.findAllByText('Nothing spent in December yet.');
      expect(requestsTo(fetchMock, analyticsUrl('2026-12'))).toHaveLength(1);

      await act(async () => wakeUpOn('2026-12-09T05:00:00Z'));

      await vi.waitFor(() => expect(requestsTo(fetchMock, analyticsUrl('2026-12'))).toHaveLength(2));
    });
  });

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

  it('keeps the rest of the query string when switching tabs, and the month on both of them', async () => {
    const user = userEvent.setup();
    const { router } = renderExpenses('/expenses?month=2026-11', {
      [URLS.month('2026-11')]: jsonResponse(200, monthView({ month: '2026-11', state: 'past' })),
      [analyticsUrl('2026-11')]: jsonResponse(200, emptyAnalyticsView('2026-11', 'past')),
    });
    await screen.findByRole('region', { name: 'November bills' });
    expect(screen.getByText('November 2026')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Analytics' }));

    expect(router.state.location.search).toBe('?month=2026-11&tab=analytics');
    await screen.findAllByText('Nothing was spent in November.');
    expect(screen.getByText('November 2026')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Monthly bills' }));

    expect(router.state.location.search).toBe('?month=2026-11');
    expect(await screen.findByRole('region', { name: 'November bills' })).toBeInTheDocument();
  });

  it('shows one month switcher on both tabs, with This month under the current month', async () => {
    const user = userEvent.setup();
    renderExpenses();

    expect(screen.getByRole('button', { name: 'Previous month' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeInTheDocument();
    expect(screen.getByText('December 2026')).toBeInTheDocument();
    expect(screen.getByText('This month')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Analytics' }));

    expect(screen.getAllByRole('button', { name: 'Previous month' })).toHaveLength(1);
    expect(screen.getByText('December 2026')).toBeInTheDocument();
  });
});
