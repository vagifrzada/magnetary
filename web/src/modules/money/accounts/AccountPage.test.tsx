import type { TransactionView } from '@magnetary/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi, requestsTo, type Route } from '../../../test-utils';
import { EATING_OUT, GROCERIES, SALARY } from '../transactions/fixtures';
import { accountsServer, CASH_AZN, KAPITAL_USD, NOW, OLD_WALLET, renderAccountPages, URLS } from './accountFixtures';

// "Now" is Tuesday 2026-12-08, 13:00 in Baku.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function tx(
  overrides: Partial<TransactionView> & Pick<TransactionView, 'id' | 'date' | 'amountMinor'>,
): TransactionView {
  return {
    accountId: KAPITAL_USD.id,
    kind: overrides.amountMinor < 0 ? 'expense' : 'income',
    currency: 'USD',
    originalAmountMinor: null,
    originalCurrency: null,
    categoryId: null,
    extraCategoryIds: [],
    tagIds: [],
    note: '',
    transferGroupId: null,
    billId: null,
    billMonth: null,
    ...overrides,
  };
}

// Kapital USD holds $4,200.00. December: $1,000.00 in as salary (Dec 5), a $20.00 correction (Dec 3), and on Dec 8 a
// $12.00 grocery run and $100.00 moved to Pocket cash. One November expense.
const GROCERY_RUN = tx({
  id: 'tx-groceries',
  date: '2026-12-08',
  amountMinor: -1200,
  categoryId: GROCERIES.id,
  note: 'Milk',
});
const TRANSFER_OUT = tx({
  id: 'tx-out',
  date: '2026-12-08',
  kind: 'transfer',
  amountMinor: -10000,
  transferGroupId: 'group-1',
});
const SALARY_IN = tx({ id: 'tx-salary', date: '2026-12-05', amountMinor: 100000, categoryId: SALARY.id });
const CORRECTION = tx({
  id: 'tx-fix',
  date: '2026-12-03',
  kind: 'correction',
  amountMinor: 2000,
  balanceBeforeMinor: 100000,
});
const NOVEMBER_LUNCH = tx({ id: 'tx-lunch', date: '2026-11-20', amountMinor: -5000, categoryId: EATING_OUT.id });
const TRANSFER_IN: TransactionView = {
  ...tx({ id: 'tx-in', date: '2026-12-08', kind: 'transfer', amountMinor: 17000, transferGroupId: 'group-1' }),
  accountId: CASH_AZN.id,
  currency: 'AZN',
};

const ROWS = [GROCERY_RUN, TRANSFER_OUT, SALARY_IN, CORRECTION, NOVEMBER_LUNCH];

const TRANSFERS = (month: string) => `GET /api/money/transactions?month=${month}&kind=transfer&currency=USD`;
const ACCOUNT_ROWS = (id: string) => `GET /api/money/transactions?accountId=${id}`;

function pageRoutes(overrides: Record<string, Route> = {}) {
  return {
    ...accountsServer().routes,
    [ACCOUNT_ROWS(KAPITAL_USD.id)]: jsonResponse(200, ROWS),
    [TRANSFERS('2026-12')]: jsonResponse(200, [TRANSFER_OUT, TRANSFER_IN]),
    [TRANSFERS('2026-11')]: jsonResponse(200, []),
    'GET /api/money/categories?all=1': jsonResponse(200, [GROCERIES, EATING_OUT, SALARY]),
    ...overrides,
  };
}

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });

describe('AccountsPage: opening an account', () => {
  it('links each card to the account’s page, and the page leads back to Accounts', async () => {
    const user = userEvent.setup();
    mockApi(pageRoutes());
    const { router } = renderAccountPages('/accounts');

    const card = await screen.findByRole('listitem', { name: 'Kapital USD' });
    expect(within(card).getByRole('link', { name: 'Kapital USD' })).toHaveAttribute('href', '/accounts/acc-usd');
    expect(within(await screen.findByRole('listitem', { name: 'Pocket cash' })).getByRole('link')).toHaveAttribute(
      'href',
      '/accounts/acc-azn',
    );

    await user.click(within(card).getByRole('link', { name: 'Kapital USD' }));

    expect(await heading('Kapital USD')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/accounts/acc-usd');

    await user.click(screen.getByRole('link', { name: 'Accounts' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Accounts' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/accounts');
  });

  it('does not open the page from the card’s pencil, trash or Archive buttons', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(
      pageRoutes({ [URLS.patch(OLD_WALLET.id)]: jsonResponse(200, { ...OLD_WALLET, archived: true }) }),
    );
    const { router } = renderAccountPages('/accounts');

    await user.click(await screen.findByRole('button', { name: 'Edit Kapital USD' }));
    expect(await screen.findByRole('dialog', { name: 'Edit account' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Delete Kapital USD' }));
    expect(await screen.findByRole('alertdialog', { name: 'Delete Kapital USD?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Archive Old wallet' }));
    expect(await screen.findByText('Account archived')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patch(OLD_WALLET.id))).toEqual([{ archived: true }]);

    expect(router.state.location.pathname).toBe('/accounts');
    expect(requestsTo(fetchMock, ACCOUNT_ROWS(KAPITAL_USD.id))).toHaveLength(0);
  });
});

describe('AccountPage', () => {
  it('shows the name, kind, currency and balance in the account’s own currency, and the display amount under it', async () => {
    mockApi(
      pageRoutes({ [ACCOUNT_ROWS(CASH_AZN.id)]: jsonResponse(200, []), [TRANSFERS('2026-12')]: jsonResponse(200, []) }),
    );
    const view = renderAccountPages('/accounts/acc-azn');

    const header = (await heading('Pocket cash')).closest('header')!;
    expect(within(header).getByText('Cash')).toBeInTheDocument();
    expect(within(header).getByText('AZN')).toBeInTheDocument();
    expect(within(header).getByText('1,500.00 ₼')).toBeInTheDocument();
    expect(within(header).getByText('$882.35')).toBeInTheDocument();
    expect(view.router.state.location.pathname).toBe('/accounts/acc-azn');
  });

  it('shows the balance, the month in numbers and the rows under their day, newest day first', async () => {
    mockApi(pageRoutes());
    renderAccountPages('/accounts/acc-usd');

    const header = (await heading('Kapital USD')).closest('header')!;
    expect(within(header).getByText('$4,200.00')).toBeInTheDocument();
    expect(within(header).queryByText('Archived')).not.toBeInTheDocument();

    // In: $1,000.00 + the $20.00 correction. Out: $12.00 + the $100.00 transfer. The November row is not counted.
    const numbers = await screen.findByRole('region', { name: 'December in numbers' });
    expect(within(numbers).getByText('Money in').nextSibling).toHaveTextContent('$1,020.00');
    expect(within(numbers).getByText('Money out').nextSibling).toHaveTextContent('$112.00');
    expect(within(numbers).getByText('Net change').nextSibling).toHaveTextContent('+$908.00');

    const days = screen.getAllByRole('list').map((list) => list.getAttribute('aria-labelledby'));
    expect(days).toEqual(['account-day-2026-12-08', 'account-day-2026-12-05', 'account-day-2026-12-03']);
    const tuesday = screen.getByRole('list', { name: 'Tue, Dec 8' });
    expect(
      within(tuesday)
        .getAllByRole('button')
        .map((row) => row.textContent),
    ).toEqual(['GroceriesMilk-$12.00', 'Transfer to Pocket cash-$100.00']);
    expect(screen.getByRole('heading', { name: 'Tue, Dec 8' }).nextSibling).toHaveTextContent('−$112.00');
    expect(within(screen.getByRole('list', { name: 'Sat, Dec 5' })).getByRole('button')).toHaveTextContent(
      'Salary$1,000.00',
    );
    expect(screen.getByRole('heading', { name: 'Sat, Dec 5' }).nextSibling).toHaveTextContent('+$1,000.00');
    // A correction is the balance being set, with the balance before and after it.
    const fix = within(screen.getByRole('list', { name: 'Thu, Dec 3' })).getByRole('button');
    expect(fix).toHaveTextContent('Balance set');
    expect(fix).toHaveTextContent('$1,000.00 → $1,020.00');
    expect(screen.queryByText('Lunch')).not.toBeInTheDocument();
  });

  it('closes each day of the chart with today’s balance less every row dated later, and stops at today', async () => {
    mockApi(pageRoutes());
    renderAccountPages('/accounts/acc-usd');
    const table = await screen.findByRole('table', { name: 'Balance at the end of each day' });

    const rows = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['Tue, Dec 1', '$3,292.00'],
      ['Wed, Dec 2', '$3,292.00'],
      ['Thu, Dec 3', '$3,312.00'],
      ['Fri, Dec 4', '$3,312.00'],
      ['Sat, Dec 5', '$4,312.00'],
      ['Sun, Dec 6', '$4,312.00'],
      ['Mon, Dec 7', '$4,312.00'],
      ['Tue, Dec 8', '$4,200.00'],
    ]);
  });

  it('reads the balance of a day from the chart with the arrow keys', async () => {
    const user = userEvent.setup();
    mockApi(pageRoutes());
    renderAccountPages('/accounts/acc-usd');
    const chart = await screen.findByRole('group', { name: /^Balance by day/ });
    const readout = within(chart.closest('section')!).getByRole('status');
    expect(readout).toHaveTextContent('Tue, Dec 8');
    expect(readout).toHaveTextContent('$4,200.00');

    chart.focus();
    await user.keyboard('{ArrowLeft}');

    expect(readout).toHaveTextContent('Mon, Dec 7');
    expect(readout).toHaveTextContent('$4,312.00');

    await user.keyboard('{Home}');

    expect(readout).toHaveTextContent('Tue, Dec 1');
    expect(readout).toHaveTextContent('$3,292.00');
  });

  it('starts the chart once the month has more than a day', async () => {
    vi.setSystemTime(new Date('2026-12-01T09:00:00Z'));
    mockApi(pageRoutes());
    renderAccountPages('/accounts/acc-usd');

    expect(await screen.findByText('The chart starts once the month has more than a day.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /^Balance by day/ })).not.toBeInTheDocument();
  });

  it('steps back to an earlier month, asks for its transfers and counts only its rows', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(pageRoutes());
    const { router } = renderAccountPages('/accounts/acc-usd');
    await screen.findByRole('region', { name: 'December in numbers' });
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Previous month' }));

    const numbers = await screen.findByRole('region', { name: 'November in numbers' });
    expect(router.state.location.search).toBe('?month=2026-11');
    expect(within(numbers).getByText('Money in').nextSibling).toHaveTextContent('$0.00');
    expect(within(numbers).getByText('Money out').nextSibling).toHaveTextContent('$50.00');
    expect(within(numbers).getByText('Net change').nextSibling).toHaveTextContent('−$50.00');
    expect(within(screen.getByRole('list', { name: 'Fri, Nov 20' })).getByRole('button')).toHaveTextContent(
      'Eating out-$50.00',
    );
    expect(requestsTo(fetchMock, TRANSFERS('2026-11'))).toHaveLength(1);
    // A past month closes with the rows of the months after it taken out: Nov 30 is $4,200.00 less December's $908.00.
    const table = screen.getByRole('table', { name: 'Balance at the end of each day' });
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 30);
    expect(within(table).getByRole('row', { name: /Mon, Nov 30/ })).toHaveTextContent('$3,292.00');

    await user.click(screen.getByRole('button', { name: 'Next month' }));

    expect(await screen.findByRole('region', { name: 'December in numbers' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('');
  });

  it('says so when the month has no rows', async () => {
    mockApi(pageRoutes({ [ACCOUNT_ROWS(KAPITAL_USD.id)]: jsonResponse(200, [NOVEMBER_LUNCH]) }));
    renderAccountPages('/accounts/acc-usd');

    expect(
      await screen.findByText('No transactions this month. Add an expense or move money to see it here.'),
    ).toBeInTheDocument();
    const numbers = screen.getByRole('region', { name: 'December in numbers' });
    expect(within(numbers).getByText('Net change').nextSibling).toHaveTextContent('$0.00');
  });

  it.each(['2027-01', '2026-13', 'soon'])('shows this month for ?month=%s', async (month) => {
    mockApi(pageRoutes());
    renderAccountPages(`/accounts/acc-usd?month=${month}`);

    expect(await screen.findByRole('region', { name: 'December in numbers' })).toBeInTheDocument();
  });

  it('opens an expense to change it', async () => {
    const user = userEvent.setup();
    mockApi(pageRoutes());
    renderAccountPages('/accounts/acc-usd');

    await user.click(await screen.findByRole('button', { name: /Groceries.*Milk/ }));

    expect(await screen.findByRole('dialog', { name: 'Edit expense' })).toBeInTheDocument();
  });

  it('says there is no such account for an id that is not in the list', async () => {
    mockApi(pageRoutes());
    renderAccountPages('/accounts/acc-nope');

    expect(await screen.findByText('There’s no such account.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Accounts' })).toHaveAttribute('href', '/accounts');
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  });

  it('says the account did not load and loads it on Try again', async () => {
    const user = userEvent.setup();
    let failing = true;
    mockApi(
      pageRoutes({
        [URLS.listUsd]: () => (failing ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, [KAPITAL_USD])),
      }),
    );
    renderAccountPages('/accounts/acc-usd');

    expect(await screen.findByText('Couldn’t load this account.')).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await heading('Kapital USD')).toBeInTheDocument();
  });

  it('deletes the account from its page and goes back to Accounts', async () => {
    const user = userEvent.setup();
    const server = accountsServer();
    const fetchMock = mockApi(
      pageRoutes({
        [URLS.remove(KAPITAL_USD.id)]: () => {
          server.remove(KAPITAL_USD.id);
          return jsonResponse(204);
        },
        // The list as the server answers it after the delete.
        [URLS.listUsd]: server.routes[URLS.listUsd]!,
      }),
    );
    const { router } = renderAccountPages('/accounts/acc-usd');
    await heading('Kapital USD');

    await user.click(screen.getByRole('button', { name: 'Delete Kapital USD' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete account' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/accounts'));
    expect(requestsTo(fetchMock, URLS.remove(KAPITAL_USD.id))).toHaveLength(1);
    expect(await screen.findByRole('heading', { level: 1, name: 'Accounts' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('listitem', { name: 'Kapital USD' })).not.toBeInTheDocument());
  });
});
