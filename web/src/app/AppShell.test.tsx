import { monthsBack } from '@board/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyTransactionsRoutes } from '../features/transactions/fixtures';
import { bakuDate } from '../lib/today';
import { emptyBoardRoutes, jsonResponse, mockApi, type Route } from '../test-utils';
import {
  emptyAccountsAndSettingsRoutes,
  NO_ACCOUNTS,
  NO_BILLS,
  NO_CATEGORIES,
} from './emptyPageRoutes';
import { routes } from './router';

function renderApp(path = '/', extra: Record<string, Route> = {}) {
  mockApi({
    'GET /api/auth/me': jsonResponse(200, { ok: true }),
    ...emptyBoardRoutes(),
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('AppShell', () => {
  it('shows today in Baku on the left and the currency switch on the right of the top bar', async () => {
    renderApp();

    const topBar = await screen.findByRole('banner');
    const switchGroup = within(topBar).getByRole('group', { name: 'Display currency' });
    const date = within(topBar).getByText('Tue, Dec 8');
    expect(
      date.compareDocumentPosition(switchGroup) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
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
    await user.click(screen.getByRole('link', { name: 'Days' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Days' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'AZN' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('has a bottom nav with Board, Transactions, Days, Accounts and More', async () => {
    renderApp();

    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Board', 'Transactions', 'Days', 'Accounts']);
    expect(within(nav).getByRole('button', { name: 'More' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('marks the current page in the nav', async () => {
    renderApp('/transactions');

    await screen.findByRole('heading', { level: 1, name: 'Transactions' });
    expect(screen.getByRole('link', { name: 'Transactions' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Board' })).not.toHaveAttribute('aria-current');
  });

  it('keeps Accounts marked on a wallet page, which sits under it, and not Board', async () => {
    const id = '00000000-0000-4000-8000-000000000a01';
    renderApp(`/accounts/wallets/${id}`, {
      [`GET /api/crypto/wallets/${id}?currency=USD`]: jsonResponse(404, { error: 'not_found' }),
    });

    expect(await screen.findByText('That wallet isn’t on the board.')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Accounts' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Board' })).not.toHaveAttribute('aria-current');
  });

  it('moves between pages from the nav', async () => {
    const user = userEvent.setup();
    const router = renderApp();

    await user.click(await screen.findByRole('link', { name: 'Accounts' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Accounts' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/accounts');
    expect(await screen.findByText(NO_ACCOUNTS)).toBeInTheDocument();
  });

  it('opens Settings from More and shows its empty lists', async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(await screen.findByRole('button', { name: 'More' }));
    await user.click(screen.getByRole('link', { name: 'Settings' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(await screen.findByText(NO_CATEGORIES)).toBeInTheDocument();
    expect(await screen.findByText(NO_BILLS)).toBeInTheDocument();
  });

  it('opens Spending and Settings from More and closes the menu after choosing', async () => {
    const user = userEvent.setup();
    const router = renderApp();
    const more = await screen.findByRole('button', { name: 'More' });
    expect(screen.queryByRole('link', { name: 'Spending' })).not.toBeInTheDocument();

    await user.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Settings' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Spending' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Spending' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/spending');
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument(),
    );
    expect(more).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes the More menu on Escape and returns focus to the button', async () => {
    const user = userEvent.setup();
    renderApp();
    const more = await screen.findByRole('button', { name: 'More' });

    await user.click(more);
    await user.keyboard('{Escape}');

    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Spending' })).not.toBeInTheDocument(),
    );
    expect(more).toHaveFocus();
  });

  it('closes the More menu when the user taps outside it', async () => {
    const user = userEvent.setup();
    renderApp();

    await user.click(await screen.findByRole('button', { name: 'More' }));
    await user.click(screen.getByTestId('more-backdrop'));

    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Spending' })).not.toBeInTheDocument(),
    );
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
      const today = bakuDate();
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
        'GET /api/auth/me': jsonResponse(200, { ok: true }),
        ...emptyBoardRoutes(),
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
      renderAppWithAccount('/days');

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
      const listUrl = `/api/money/transactions?month=${bakuDate().slice(0, 7)}&currency=USD`;
      const listRequests = () =>
        fetchMock.mock.calls.filter(([input]) => String(input) === listUrl);
      await screen.findByText('No transactions this month. Add one with the button below.');
      expect(listRequests()).toHaveLength(1);

      await user.click(screen.getByRole('button', { name: 'Add expense' }));
      await user.type(await screen.findByLabelText('Amount'), '12,50');
      await user.click(screen.getByRole('radio', { name: 'Groceries' }));
      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('Expense added')).toBeInTheDocument();
      await waitFor(() => expect(listRequests()).toHaveLength(2));
    });

    it('adds the expense on the Spending page and reloads spending and net worth behind the sheet', async () => {
      const user = userEvent.setup();
      const month = bakuDate().slice(0, 7);
      const spendingUrl = '/api/expenses/spending?currency=USD&months=12';
      const networthUrl = '/api/money/networth?currency=USD&days=365';
      const fetchMock = renderAppWithAccount('/spending', {
        [`GET ${spendingUrl}`]: () =>
          jsonResponse(200, {
            months: monthsBack(month, 12),
            categories: [],
            totals: Array(12).fill(0),
          }),
        [`GET ${networthUrl}`]: () => jsonResponse(200, []),
      });
      const requests = (url: string) =>
        fetchMock.mock.calls.filter(([input]) => String(input) === url);
      await screen.findByText('No spending this month yet.');
      expect(requests(spendingUrl)).toHaveLength(1);

      await user.click(screen.getByRole('button', { name: 'Add expense' }));
      await user.type(await screen.findByLabelText('Amount'), '12,50');
      await user.click(screen.getByRole('radio', { name: 'Groceries' }));
      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('Expense added')).toBeInTheDocument();
      await waitFor(() => expect(requests(spendingUrl)).toHaveLength(2));
      await waitFor(() => expect(requests(networthUrl)).toHaveLength(2));
    });
  });
});
