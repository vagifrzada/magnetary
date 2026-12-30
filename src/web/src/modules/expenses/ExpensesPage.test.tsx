import type { CategoryView, Locale, TransactionView } from '@magnetary/shared';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, requestsTo, type Route } from '../../test-utils';
import { analyticsUrl, emptyAnalyticsView } from './analytics/analyticsFixtures';
import {
  CLAUDE,
  INTERNET,
  NOW,
  RENT,
  SPOTIFY,
  monthRoutes,
  monthView,
  renderExpenses as render,
  URLS,
} from './monthFixtures';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const category = (id: string, name: string): CategoryView => ({
  id,
  name,
  kind: 'expense',
  limitMinor: null,
  limitCurrency: null,
  position: 0,
  archived: false,
});

const CATEGORIES = [category('cat-groceries', 'Groceries'), category('cat-subscriptions', 'Subscriptions')];

function expense(overrides: Partial<TransactionView>): TransactionView {
  return {
    id: 'tx',
    accountId: 'acc-usd',
    kind: 'expense',
    amountMinor: -1000,
    currency: 'USD',
    originalAmountMinor: null,
    originalCurrency: null,
    categoryId: 'cat-groceries',
    extraCategoryIds: [],
    tagIds: [],
    date: '2026-12-08',
    note: '',
    transferGroupId: null,
    billId: null,
    billMonth: null,
    displayMinor: -1000,
    ...overrides,
  };
}

const MILK = expense({ id: 'tx-milk', amountMinor: -450, displayMinor: -450, note: 'Milk and bread' });
const MARKET = expense({ id: 'tx-market', amountMinor: -3200, displayMinor: -3200, date: '2026-12-05' });
const SPOTIFY_PAID = expense({
  id: 'tx-spotify',
  amountMinor: -750,
  displayMinor: -750,
  categoryId: 'cat-subscriptions',
  date: '2026-12-03',
  billId: 'bill-spotify',
  billMonth: '2026-12',
  note: 'Spotify',
});

const SPENDING = (month = '2026-12') => `GET /api/money/transactions?month=${month}&kind=expense&currency=USD`;

function renderExpenses(entry = '/expenses', overrides: Record<string, Route> = {}, locale: Locale = 'en') {
  return render(
    entry,
    monthRoutes({
      [analyticsUrl('2026-12')]: jsonResponse(200, emptyAnalyticsView()),
      [SPENDING()]: jsonResponse(200, [MILK, MARKET, SPOTIFY_PAID]),
      [URLS.categories]: jsonResponse(200, CATEGORIES),
      ...overrides,
    }),
    locale,
  );
}

describe('ExpensesPage: the month’s spending', () => {
  it('speaks Azerbaijani when that is the language', async () => {
    renderExpenses('/expenses', {}, 'az');

    const card = (await screen.findByText('Dekabr üzrə xərc')).parentElement;
    expect(card).toHaveTextContent('$44.00');
    expect(card).toHaveTextContent('3 xərc, onlardan 1 ödəniş');
    expect(screen.getByRole('heading', { level: 1, name: 'Xərclər' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: '8 dekabr, çərşənbə axşamı' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Hamısı/ })).toBeInTheDocument();
  });

  it('opens on this month’s expenses: the total, how many, and each day with what it cost', async () => {
    const { fetchMock } = renderExpenses();

    const card = (await screen.findByText('Spent in December')).parentElement;
    expect(card).toHaveTextContent('$44.00');
    expect(screen.getByRole('heading', { level: 1, name: 'Expenses' })).toBeInTheDocument();
    expect(screen.getByText('Spent in December').parentElement).toHaveTextContent('3 expenses, 1 of them a bill');
    expect(requestsTo(fetchMock, SPENDING())).toHaveLength(1);

    const days = screen.getAllByRole('list').map((list) => list.getAttribute('aria-labelledby'));
    expect(days).toHaveLength(3);
    const tuesday = screen.getByRole('list', { name: 'Tue, Dec 8' });
    expect(
      within(tuesday).getByRole('button', { name: /Groceries.*Kapital USD.*Milk and bread.*\$4\.50/ }),
    ).toBeVisible();
    const bill = screen.getByRole('list', { name: 'Thu, Dec 3' });
    expect(within(bill).getByText('Bill')).toBeInTheDocument();
  });

  it('filters by category from the panel, biggest first, and keeps the choice in the address', async () => {
    const user = userEvent.setup();
    const { router } = renderExpenses();
    const filter = await screen.findByRole('group', { name: 'Category' });

    expect(
      within(filter)
        .getAllByRole('button')
        .map((chip) => chip.textContent),
    ).toEqual(['GGroceries$36.50', 'SSubscriptions$7.50']);

    await user.click(within(filter).getByRole('button', { name: /Subscriptions/ }));

    expect(router.state.location.search).toBe('?category=cat-subscriptions');
    expect(within(filter).getByRole('button', { name: /Subscriptions/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('list', { name: 'Tue, Dec 8' })).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Thu, Dec 3' })).toBeInTheDocument();

    // The same row again, or the chip beside All | Everyday | Bills, brings everything back.
    await user.click(within(filter).getByRole('button', { name: /Subscriptions/ }));
    expect(router.state.location.search).toBe('');
    expect(screen.getByRole('list', { name: 'Tue, Dec 8' })).toBeInTheDocument();
  });

  it('opens an expense to change it', async () => {
    const user = userEvent.setup();
    renderExpenses();

    await user.click(await screen.findByRole('button', { name: /Milk and bread/ }));

    expect(await screen.findByRole('dialog', { name: 'Edit expense' })).toBeInTheDocument();
  });

  it('says when the month has no expenses yet', async () => {
    renderExpenses('/expenses', { [SPENDING()]: jsonResponse(200, []) });

    expect(await screen.findByText('No expenses in December yet. Add one with Add expense.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Category' })).not.toBeInTheDocument();
  });

  it('says the expenses did not load and loads them on Try again', async () => {
    const user = userEvent.setup();
    let fail = true;
    renderExpenses('/expenses', {
      [SPENDING()]: () => (fail ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, [MILK])),
    });

    expect(await screen.findByText('Couldn’t load this month’s expenses.')).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('list', { name: 'Tue, Dec 8' })).toBeInTheDocument();
  });
});

describe('ExpensesPage: filters from the address', () => {
  // Dec 8: Milk $4.50 and Taxi $12.00 (no category); Dec 5: Market $32.00; Dec 3: Spotify $7.50, a bill. $56.00 in all.
  const TAXI = expense({ id: 'tx-taxi', amountMinor: -1200, displayMinor: -1200, categoryId: null, note: 'Taxi ride' });
  const render = (entry: string, overrides: Record<string, Route> = {}) =>
    renderExpenses(entry, { [SPENDING()]: jsonResponse(200, [MILK, TAXI, MARKET, SPOTIFY_PAID]), ...overrides });
  const summary = async () => (await screen.findByText(/^Spent in December/)).parentElement!;
  const chips = () =>
    within(screen.getByRole('group', { name: 'Category' }))
      .getAllByRole('button')
      .map((chip) => chip.textContent);

  it('shows every expense and no filter chips without a filter', async () => {
    render('/expenses');

    expect(await summary()).toHaveTextContent('$56.00');
    expect(screen.getAllByRole('list')).toHaveLength(3);
    expect(screen.queryByRole('group', { name: 'Filters' })).not.toBeInTheDocument();
    expect(chips()).toEqual(['GGroceries$36.50', 'NNo category$12.00', 'SSubscriptions$7.50']);
  });

  it('keeps one day with ?day=, totals only that day, and clears it from the address with its chip', async () => {
    const user = userEvent.setup();
    const { router } = render('/expenses?day=2026-12-08');

    const card = await summary();
    expect(card).toHaveTextContent('Spent in December · Tue, Dec 8');
    expect(card).toHaveTextContent('$16.50');
    expect(card).toHaveTextContent('2 expenses');
    expect(screen.getByRole('list', { name: 'Tue, Dec 8' })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Sat, Dec 5' })).not.toBeInTheDocument();
    // The categories count only what the day leaves.
    expect(chips()).toEqual(['NNo category$12.00', 'GGroceries$4.50']);

    await user.click(
      within(screen.getByRole('group', { name: 'Filters' })).getByRole('button', { name: /Tue, Dec 8/ }),
    );

    expect(router.state.location.search).toBe('');
    expect(await summary()).toHaveTextContent('$56.00');
    expect(screen.queryByRole('group', { name: 'Filters' })).not.toBeInTheDocument();
  });

  it('keeps a day from its bar, and lets it go on a second tap', async () => {
    const user = userEvent.setup();
    const { router } = render('/expenses');
    await summary();
    const bars = within(screen.getByRole('group', { name: 'Spending by day' }));
    expect(bars.getAllByRole('button')).toHaveLength(3);

    await user.click(bars.getByRole('button', { name: 'Tue, Dec 8, $16.50' }));
    expect(router.state.location.search).toBe('?day=2026-12-08');
    expect(await summary()).toHaveTextContent('$16.50');

    await user.click(bars.getByRole('button', { name: 'Tue, Dec 8, $16.50' }));
    expect(router.state.location.search).toBe('');
  });

  it('ignores a day that is not a real day of the month shown', async () => {
    const other = render('/expenses?day=2026-11-08');
    expect(await summary()).toHaveTextContent('$56.00');
    expect(screen.queryByRole('group', { name: 'Filters' })).not.toBeInTheDocument();
    other.unmount();

    render('/expenses?day=2026-12-32');
    expect(await summary()).toHaveTextContent('$56.00');
    expect(screen.queryByRole('group', { name: 'Filters' })).not.toBeInTheDocument();
  });

  it('keeps only bill payments with ?type=bill and only the rest with ?type=everyday', async () => {
    const user = userEvent.setup();
    const bill = render('/expenses?type=bill');

    let card = await summary();
    expect(card).toHaveTextContent('Spent in December · Bills only');
    expect(card).toHaveTextContent('$7.50');
    expect(card).toHaveTextContent('1 expense, 1 of them a bill');
    expect(screen.getAllByRole('list')).toHaveLength(1);
    bill.unmount();

    const { router } = render('/expenses?type=everyday');
    card = await summary();
    expect(card).toHaveTextContent('Spent in December · Everyday only');
    expect(card).toHaveTextContent('$48.50');
    expect(card).toHaveTextContent('3 expenses');
    expect(card).not.toHaveTextContent('of them');
    expect(screen.queryByRole('list', { name: 'Thu, Dec 3' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'All' }));

    expect(router.state.location.search).toBe('');
    expect(await summary()).toHaveTextContent('$56.00');
  });

  it('ignores a type that is not bill or everyday', async () => {
    render('/expenses?type=other');

    expect(await summary()).toHaveTextContent('$56.00');
    expect(screen.queryByRole('group', { name: 'Filters' })).not.toBeInTheDocument();
  });

  it('follows the day, the type and the category together, and removing one leaves the others', async () => {
    const user = userEvent.setup();
    const { router } = render('/expenses?day=2026-12-08&type=everyday&category=cat-groceries');

    const card = await summary();
    expect(card).toHaveTextContent('Spent in December · Tue, Dec 8 · Groceries · Everyday only');
    expect(card).toHaveTextContent('$4.50');
    expect(card).toHaveTextContent('1 expense');
    expect(screen.getByRole('button', { name: /Milk and bread/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Taxi ride/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'All' }));

    expect(router.state.location.search).toBe('?day=2026-12-08&category=cat-groceries');
    expect(await summary()).toHaveTextContent('$4.50');
    // The category goes with its chip, and the day’s other expense is back.
    await user.click(screen.getByRole('button', { name: 'Groceries, remove the category filter' }));
    expect(router.state.location.search).toBe('?day=2026-12-08');
    expect(await summary()).toHaveTextContent('$16.50');
  });

  it('shows the expenses that have no category with ?category=none', async () => {
    render('/expenses?category=none');

    const card = await summary();
    expect(card).toHaveTextContent('$12.00');
    expect(card).toHaveTextContent('1 expense');
    expect(screen.getByRole('button', { name: /Taxi ride/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Milk and bread/ })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Category' })).getByRole('button', { name: /No category/ }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('says nothing matches when the filters leave no expense', async () => {
    render('/expenses?day=2026-12-01');

    expect(await screen.findByText('Nothing matches these filters this month.')).toBeInTheDocument();
    expect(await summary()).toHaveTextContent('$0.00');
  });

  it('shows a dash for the total while an expense has no amount in the display currency', async () => {
    render('/expenses', {
      [SPENDING()]: jsonResponse(200, [MILK, { ...TAXI, displayMinor: undefined }]),
    });

    const card = await summary();
    expect(card).toHaveTextContent('—');
    expect(card).toHaveTextContent('add exchange rates in Settings to see the total');
  });

  describe('?tx=', () => {
    it('opens that expense once the list has loaded and drops itself from the address, keeping the rest', async () => {
      const user = userEvent.setup();
      const { router } = render('/expenses?day=2026-12-08&tx=tx-taxi');

      const dialog = await screen.findByRole('dialog', { name: 'Edit expense' });
      expect(within(dialog).getByRole('textbox', { name: /Note/ })).toHaveValue('Taxi ride');
      expect(router.state.location.search).toBe('?day=2026-12-08');

      // Closing it does not bring it back: the address no longer asks for it.
      await user.keyboard('{Escape}');
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(router.state.location.search).toBe('?day=2026-12-08');
    });

    it('opens an expense that the other filters hide', async () => {
      render('/expenses?type=bill&tx=tx-milk');

      expect(await screen.findByRole('dialog', { name: 'Edit expense' })).toBeInTheDocument();
    });

    it('opens nothing for an expense that is not in the month, and still leaves the address', async () => {
      const { router } = render('/expenses?tx=tx-gone');

      await summary();
      await vi.waitFor(() => expect(router.state.location.search).toBe(''));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('drops the day when the month changes', async () => {
    const user = userEvent.setup();
    const { router } = render('/expenses?day=2026-12-08', { [SPENDING('2026-11')]: jsonResponse(200, []) });
    await summary();

    await user.click(screen.getByRole('button', { name: 'Previous month' }));

    expect(router.state.location.search).toBe('?month=2026-11');
    expect(await screen.findByText('No expenses in November yet. Add one with Add expense.')).toBeInTheDocument();
  });
});

describe('ExpensesPage: the pages of a month', () => {
  it('links to the month’s bills and analytics, taking the month along', async () => {
    renderExpenses('/expenses?month=2026-11', {
      [SPENDING('2026-11')]: jsonResponse(200, []),
    });
    const pages = await screen.findByRole('navigation', { name: 'Expenses pages' });

    expect(within(pages).getByRole('link', { name: 'Spending' })).toHaveAttribute('aria-current', 'page');
    expect(within(pages).getByRole('link', { name: 'Bills' })).toHaveAttribute(
      'href',
      '/expenses/monthly-bills?month=2026-11',
    );
    expect(within(pages).getByRole('link', { name: 'Analytics' })).toHaveAttribute(
      'href',
      '/expenses/analytics?month=2026-11',
    );
  });

  it('sends the old Analytics and Monthly bills tabs to their own pages', async () => {
    const analytics = renderExpenses('/expenses?tab=analytics&month=2026-11', {
      [analyticsUrl('2026-11')]: jsonResponse(200, emptyAnalyticsView()),
    });
    await vi.waitFor(() => expect(analytics.router.state.location.pathname).toBe('/expenses/analytics'));
    expect(analytics.router.state.location.search).toBe('?month=2026-11');
    analytics.unmount();

    const bills = renderExpenses('/expenses?tab=bills');
    await vi.waitFor(() => expect(bills.router.state.location.pathname).toBe('/expenses/monthly-bills'));
  });

  describe('when the Baku date changes while the page is open', () => {
    /** The phone wakes up on another day in Baku. */
    function wakeUpOn(instant: string) {
      vi.setSystemTime(new Date(instant));
      document.dispatchEvent(new Event('visibilitychange'));
    }

    it('reads a month that has just started again, so its list is stored', async () => {
      const january = '2027-01';
      const { fetchMock } = renderExpenses(`/expenses/monthly-bills?month=${january}`, {
        [URLS.month(january)]: () => jsonResponse(200, monthView({ month: january, state: 'future' })),
      });
      await screen.findByRole('region', { name: 'January bills' });
      expect(requestsTo(fetchMock, URLS.month(january))).toHaveLength(1);

      // 00:30 on Jan 1 in Baku.
      await act(async () => wakeUpOn('2026-12-31T20:30:00Z'));

      await vi.waitFor(() => expect(requestsTo(fetchMock, URLS.month(january))).toHaveLength(2));
    });

    it('reads the analytics again, since they count the days so far', async () => {
      const { fetchMock } = renderExpenses('/expenses/analytics');
      await screen.findAllByText('Nothing spent in December yet.');
      expect(requestsTo(fetchMock, analyticsUrl('2026-12'))).toHaveLength(1);

      await act(async () => wakeUpOn('2026-12-09T05:00:00Z'));

      await vi.waitFor(() => expect(requestsTo(fetchMock, analyticsUrl('2026-12'))).toHaveLength(2));
    });
  });
});

describe('MonthlyBillsPage: categories and filters', () => {
  function renderBills(entry = '/expenses/monthly-bills') {
    return render(entry);
  }

  it('lists the bills under their spending categories, in the categories’ order', async () => {
    renderBills();
    const bills = await screen.findByRole('region', { name: 'December bills' });
    await within(bills).findByRole('heading', { level: 3, name: /Housing/ });

    expect(
      within(bills)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(['Subscriptions2', 'Housing2']);
    const subscriptions = within(bills).getByRole('list', { name: /Subscriptions/ });
    expect(within(subscriptions).getAllByRole('checkbox')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'All bills' })).toHaveAttribute('href', '/expenses/bills');
  });

  it('shows only the bills to pay, or only the paid ones, and keeps it in the address', async () => {
    const user = userEvent.setup();
    const { router } = renderBills();
    const show = await screen.findByRole('group', { name: 'Show' });

    await user.click(within(show).getByRole('button', { name: 'Paid' }));

    expect(router.state.location.search).toBe('?show=paid');
    expect(screen.getByRole('checkbox', { name: /Spotify/ })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Claude/ })).not.toBeInTheDocument();

    await user.click(within(show).getByRole('button', { name: 'To pay' }));
    expect(screen.queryByRole('checkbox', { name: /Spotify/ })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Claude/ })).toBeInTheDocument();
  });

  it('shows one category and clears the filters when nothing matches', async () => {
    const user = userEvent.setup();
    const { router } = renderBills('/expenses/monthly-bills?show=paid');
    const categories = await screen.findByRole('group', { name: 'Category' });

    await user.click(within(categories).getByRole('button', { name: 'Housing' }));

    expect(router.state.location.search).toBe('?show=paid&category=cat-housing');
    expect(screen.getByText('No bills match these filters.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Show all bills' }));
    expect(router.state.location.search).toBe('');
    expect(screen.getAllByRole('checkbox')).toHaveLength(4);

    await user.click(within(categories).getByRole('button', { name: 'Housing' }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    expect(screen.getByRole('checkbox', { name: /Internet/ })).toBeInTheDocument();
  });

  it('has no category filter while every bill shares one category', async () => {
    render(
      '/expenses/monthly-bills',
      monthRoutes({ [URLS.month()]: jsonResponse(200, monthView({ bills: [CLAUDE, SPOTIFY] })) }),
    );
    const bills = await screen.findByRole('region', { name: 'December bills' });
    await screen.findByRole('group', { name: 'Show' });

    expect(await within(bills).findByRole('heading', { level: 3, name: /Subscriptions/ })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Category' })).not.toBeInTheDocument();
  });
});
