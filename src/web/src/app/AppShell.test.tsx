import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyAnalyticsView } from '../modules/expenses/analytics/analyticsFixtures';
import { emptyTransactionsRoutes } from '../modules/money/transactions/fixtures';
import { formatMonthName } from '../lib/format';
import { zoneDate } from '../lib/today';
import { emptyHomeRoutes, ME_FIXTURE, jsonResponse, mockApi, type Route } from '../test-utils';
import { emptyAccountsAndSettingsRoutes, NO_ACCOUNTS } from './emptyPageRoutes';
import { routes } from './router';

function renderApp(path = '/', extra: Record<string, Route> = {}) {
  mockApi({
    'GET /api/auth/me': jsonResponse(200, ME_FIXTURE),
    ...emptyHomeRoutes(),
    ...emptyAccountsAndSettingsRoutes(),
    ...extra,
  });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-08T09:00:00Z'));
});

afterEach(() => {
  delete document.documentElement.dataset.theme;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The main navigation: Home's tiles may link to the same pages (the empty Spent tile links to Settings). */
const inNav = () => within(screen.getByRole('navigation', { name: 'Main' }));

describe('AppShell', () => {
  it('shows today in Baku on the left and the currency switch on the right of the top bar', async () => {
    renderApp();

    const topBar = await screen.findByRole('banner');
    const switchGroup = within(topBar).getByRole('group', { name: 'Display currency' });
    const date = within(topBar).getByText('Tue, Dec 8');
    expect(date.compareDocumentPosition(switchGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('has a theme switch in the top bar that sets the theme on the page', async () => {
    const user = userEvent.setup();
    renderApp();
    const topBar = await screen.findByRole('banner');

    await user.click(within(topBar).getByRole('button', { name: /^Switch to (dark|light) theme$/ }));

    const chosen = document.documentElement.dataset.theme;
    expect(['light', 'dark']).toContain(chosen);
    expect(window.localStorage.getItem('magnetary.theme')).toBe(chosen);
    expect(
      within(topBar).getByRole('button', { name: `Switch to ${chosen === 'dark' ? 'light' : 'dark'} theme` }),
    ).toBeInTheDocument();
  });

  it('updates the date in the top bar when the phone resumes on the next day', async () => {
    renderApp();
    const topBar = await screen.findByRole('banner');
    expect(within(topBar).getByText('Tue, Dec 8')).toBeInTheDocument();

    vi.setSystemTime(new Date('2026-12-09T05:00:00Z'));

    // The router shows the shell outside act, so the listener can be added a moment after the top
    // bar appears; a phone that resumes again finds it, and the event is sent until it does.
    await waitFor(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      expect(within(topBar).getByText('Wed, Dec 9')).toBeInTheDocument();
    });
  });

  it('keeps the chosen currency when moving between pages', async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(await screen.findByRole('button', { name: 'AZN' }));
    await user.click(screen.getByRole('link', { name: 'Checklist' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Checklist' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'AZN' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('has a bottom nav with Home, Expenses, Checklist, Trading and More', async () => {
    renderApp();

    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Home', 'Expenses', 'Checklist', 'Trading']);
    expect(within(nav).getByRole('button', { name: 'More' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('marks the current page in the nav', async () => {
    renderApp('/expenses');

    await screen.findByRole('heading', { level: 1, name: 'Expenses' });
    expect(screen.getByRole('link', { name: 'Expenses' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('button', { name: 'More' })).not.toHaveAttribute('aria-current');
  });

  it('marks More on a wallet page, which sits under Accounts, and not Home', async () => {
    const id = '00000000-0000-4000-8000-000000000a01';
    renderApp(`/accounts/wallets/${id}`, {
      [`GET /api/crypto/wallets/${id}?currency=USD`]: jsonResponse(404, { error: 'not_found' }),
    });

    expect(await screen.findByText('There’s no such wallet.')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('button', { name: 'More' })).toHaveAttribute('aria-current', 'true');
    expect(within(nav).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
  });

  it('moves between pages from the nav', async () => {
    const user = userEvent.setup();
    const router = renderApp();

    await user.click(await screen.findByRole('link', { name: 'Checklist' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Checklist' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/checklist');
  });

  it.each([
    ['Accounts', '/accounts', [NO_ACCOUNTS]],
    ['Transactions', '/transactions', []],
    ['Settings', '/settings', []],
  ])('opens %s from More, shows its empty lists and closes the menu', async (name, path, emptyLines) => {
    const user = userEvent.setup();
    const router = renderApp('/', name === 'Transactions' ? emptyTransactionsRoutes() : {});
    const more = await screen.findByRole('button', { name: 'More' });
    expect(inNav().queryByRole('link', { name })).not.toBeInTheDocument();

    await user.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    const menu = document.getElementById(more.getAttribute('aria-controls')!)!;
    expect(
      within(menu)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Goals', 'Accounts', 'Transactions', 'Settings']);
    await user.click(within(menu).getByRole('link', { name }));

    expect(await screen.findByRole('heading', { level: 1, name })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(path);
    for (const line of emptyLines) expect(await screen.findByText(line)).toBeInTheDocument();
    await waitFor(() => expect(inNav().queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument());
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(more).toHaveAttribute('aria-current', 'true');
  });

  it('closes the More menu on Escape and returns focus to the button', async () => {
    const user = userEvent.setup();
    renderApp();
    const more = await screen.findByRole('button', { name: 'More' });

    await user.click(more);
    await user.keyboard('{Escape}');

    await waitFor(() => expect(inNav().queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument());
    expect(more).toHaveFocus();
  });

  it('closes the More menu when the user taps outside it', async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(await screen.findByRole('button', { name: 'More' }));
    await user.click(screen.getByTestId('more-backdrop'));

    await waitFor(() => expect(inNav().queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument());
  });

  it('has an empty polite status region where toasts appear', async () => {
    renderApp();

    await screen.findByRole('banner');
    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toBeEmptyDOMElement();
  });

  describe('Add expense', () => {
    const ACCOUNT = {
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Kapital USD',
      type: 'bank',
      currency: 'USD',
      balanceMinor: 100000,
      archived: false,
    };
    const CATEGORY = {
      id: '00000000-0000-4000-8000-000000000101',
      name: 'Groceries',
      kind: 'expense',
      limitMinor: null,
      limitCurrency: null,
      position: 0,
      archived: false,
    };

    function renderAppWithAccount(path: string, extra: Record<string, Route> = {}) {
      const today = zoneDate();
      const created = {
        id: '00000000-0000-4000-8000-000000001001',
        accountId: ACCOUNT.id,
        kind: 'expense',
        amountMinor: -1250,
        currency: 'USD',
        originalAmountMinor: null,
        originalCurrency: null,
        categoryId: CATEGORY.id,
        date: today,
        note: '',
        transferGroupId: null,
        billId: null,
        billMonth: null,
      };
      const fetchMock = mockApi({
        'GET /api/auth/me': jsonResponse(200, ME_FIXTURE),
        ...emptyHomeRoutes(),
        ...emptyTransactionsRoutes(),
        'GET /api/money/accounts': jsonResponse(200, [ACCOUNT]),
        'GET /api/money/categories': jsonResponse(200, [CATEGORY]),
        'POST /api/money/transactions': jsonResponse(201, created),
        ...extra,
      });
      const router = createMemoryRouter(routes, { initialEntries: [path] });
      render(<RouterProvider router={router} />);
      return fetchMock;
    }

    it('opens the quick add sheet with the cursor in the amount field, from any page', async () => {
      const user = userEvent.setup();
      renderAppWithAccount('/checklist');

      await user.click(await screen.findByRole('button', { name: 'Add expense' }));

      expect(await screen.findByRole('dialog', { name: 'Add expense' })).toBeInTheDocument();
      await waitFor(() => expect(screen.getByLabelText('Amount')).toHaveFocus());
    });

    it('gives focus back to the button when the sheet is closed', async () => {
      const user = userEvent.setup();
      renderAppWithAccount('/');
      const button = await screen.findByRole('button', { name: 'Add expense' });
      await user.click(button);
      await screen.findByLabelText('Amount');

      await user.keyboard('{Escape}');

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(button).toHaveFocus();
    });

    it('adds the expense, says so, and reloads the transactions list behind the sheet', async () => {
      const user = userEvent.setup();
      const fetchMock = renderAppWithAccount('/transactions');
      const listUrl = `/api/money/transactions?month=${zoneDate().slice(0, 7)}&currency=USD`;
      const listRequests = () => fetchMock.mock.calls.filter(([input]) => String(input) === listUrl);
      await screen.findByText('No transactions this month. Add one with the button below.');
      expect(listRequests()).toHaveLength(1);

      await user.click(screen.getByRole('button', { name: 'Add expense' }));
      await user.type(await screen.findByLabelText('Amount'), '12,50');
      await user.click(screen.getByRole('checkbox', { name: 'Groceries' }));
      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('Expense added')).toBeInTheDocument();
      await waitFor(() => expect(listRequests()).toHaveLength(2));
    });

    it('adds the expense on Expenses → Analytics and reloads the analytics behind the sheet', async () => {
      const user = userEvent.setup();
      const month = zoneDate().slice(0, 7);
      const analytics = `/api/expenses/analytics?month=${month}&currency=USD`;
      const fetchMock = renderAppWithAccount('/expenses?tab=analytics', {
        [`GET ${analytics}`]: () => jsonResponse(200, emptyAnalyticsView(month)),
      });
      const requests = () => fetchMock.mock.calls.filter(([input]) => String(input) === analytics);
      await screen.findAllByText(`Nothing spent in ${formatMonthName(month)} yet.`);
      expect(requests()).toHaveLength(1);

      await user.click(screen.getByRole('button', { name: 'Add expense' }));
      await user.type(await screen.findByLabelText('Amount'), '12,50');
      await user.click(screen.getByRole('checkbox', { name: 'Groceries' }));
      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('Expense added')).toBeInTheDocument();
      await waitFor(() => expect(requests()).toHaveLength(2));
    });
  });
});
