import type { TransactionView } from '@board/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi, TOO_LARGE_AMOUNT } from '../../test-utils';
import { deferred, requestsTo } from '../board/boardFixtures';
import { OLD_WALLET, SOL_WALLET } from '../crypto/cryptoFixtures';
import {
  ALL_ACCOUNTS,
  ALL_CATEGORIES,
  CASH,
  EATING_OUT,
  FREELANCE,
  GROCERIES,
  KAPITAL_AZN,
  KAPITAL_USD,
  listUrl,
  NOW,
  OLD_CARD,
  OLD_HOBBY,
  renderWithApp,
  SALARY,
  TODAY,
  TRANSPORT,
  transaction,
  transactionsRoutes,
  UNRECORDED,
  URLS,
  walletRoutes,
} from './fixtures';
import { TransactionsPage } from './TransactionsPage';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderPage(path = '/transactions') {
  return renderWithApp([{ path: '/transactions', element: <TransactionsPage /> }], path);
}

// Today, Dec 8: a Kapital AZN expense (shown in USD underneath) and a Kapital USD one.
const GROCERIES_TODAY = transaction({
  amountMinor: -1250,
  displayMinor: -735,
  note: 'fish and bread',
});
const EATING_TODAY = transaction({
  accountId: KAPITAL_USD.id,
  amountMinor: -500,
  displayMinor: -500,
  categoryId: EATING_OUT.id,
});
// Yesterday, Dec 7: income, and a transfer from Kapital AZN to Cash.
const SALARY_YESTERDAY = transaction({
  accountId: KAPITAL_USD.id,
  kind: 'income',
  amountMinor: 200000,
  displayMinor: 200000,
  categoryId: SALARY.id,
  date: '2026-12-07',
});
const TRANSFER_OUT = transaction({
  kind: 'transfer',
  amountMinor: -10000,
  displayMinor: -5882,
  categoryId: null,
  date: '2026-12-07',
  transferGroupId: 'group-1',
});
const TRANSFER_IN = transaction({
  accountId: CASH.id,
  kind: 'transfer',
  amountMinor: 10000,
  displayMinor: 5882,
  categoryId: null,
  date: '2026-12-07',
  transferGroupId: 'group-1',
});
// Dec 5: money back from crypto and a balance correction.
const FROM_CRYPTO = transaction({
  accountId: KAPITAL_USD.id,
  kind: 'from_crypto',
  amountMinor: 169000,
  displayMinor: 169000,
  categoryId: null,
  date: '2026-12-05',
});
const CORRECTION = transaction({
  kind: 'correction',
  amountMinor: -5000,
  displayMinor: -2941,
  categoryId: UNRECORDED.id,
  date: '2026-12-05',
});

const ROWS = [
  GROCERIES_TODAY,
  EATING_TODAY,
  SALARY_YESTERDAY,
  TRANSFER_OUT,
  TRANSFER_IN,
  FROM_CRYPTO,
  CORRECTION,
];

const row = (name: string | RegExp) => screen.findByRole('button', { name });

describe('TransactionsPage', () => {
  describe('the list', () => {
    it('shows the page heading and this month in Baku, and asks for it in the display currency', async () => {
      const fetchMock = mockApi(transactionsRoutes(ROWS));
      renderPage();

      expect(
        await screen.findByRole('heading', { level: 1, name: 'Transactions' }),
      ).toBeInTheDocument();
      expect(screen.getByText('December 2026')).toBeInTheDocument();
      await row(/Groceries/);
      expect(fetchMock.mock.calls.map(([input]) => String(input))).toContain(
        '/api/money/transactions?month=2026-12&currency=USD',
      );
    });

    it('groups rows under their date, newest first', async () => {
      mockApi(transactionsRoutes(ROWS));
      renderPage();

      await row(/Groceries/);

      const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
      expect(headings).toEqual(['Tue, Dec 8', 'Mon, Dec 7', 'Sat, Dec 5']);
      const today = screen.getByRole('list', { name: 'Tue, Dec 8' });
      expect(within(today).getAllByRole('button')).toHaveLength(2);
      expect(
        within(screen.getByRole('list', { name: 'Mon, Dec 7' })).getAllByRole('button'),
      ).toHaveLength(3);
      expect(
        within(screen.getByRole('list', { name: 'Sat, Dec 5' })).getAllByRole('button'),
      ).toHaveLength(2);
    });

    it('shows the category, the account and the note of an expense', async () => {
      mockApi(transactionsRoutes(ROWS));
      renderPage();

      const groceries = await row(/Groceries/);

      expect(within(groceries).getByText('Groceries')).toBeInTheDocument();
      expect(within(groceries).getByText('Kapital AZN')).toBeInTheDocument();
      expect(within(groceries).getByText('fish and bread')).toBeInTheDocument();
    });

    it('shows the amount in the account currency, and in the display currency underneath when it differs', async () => {
      mockApi(transactionsRoutes(ROWS));
      renderPage();

      const azn = await row(/Groceries/);
      const usd = await row(/Eating out/);

      expect(within(azn).getByText('-12.50 ₼')).toBeInTheDocument();
      expect(within(azn).getByText('-$7.35')).toBeInTheDocument();
      expect(within(usd).getByText('-$5.00')).toBeInTheDocument();
      expect(within(usd).getAllByText(/\$/)).toHaveLength(1);
    });

    it('asks again in AZN after the currency switch and shows the USD account amounts underneath', async () => {
      const user = userEvent.setup();
      const aznRows = [{ ...EATING_TODAY, displayMinor: -850 }];
      mockApi(
        transactionsRoutes(ROWS, {
          [listUrl({ currency: 'AZN' })]: jsonResponse(200, aznRows),
        }),
      );
      renderPage();
      await row(/Eating out/);

      await user.click(screen.getByRole('button', { name: 'AZN' }));

      const eatingOut = await screen.findByText('-8.50 ₼');
      expect(within(eatingOut.closest('button')!).getByText('-$5.00')).toBeInTheDocument();
    });

    it('shows the amount paid in another currency with the row', async () => {
      mockApi(
        transactionsRoutes([
          transaction({ originalAmountMinor: 990, originalCurrency: 'EUR', amountMinor: -1750 }),
        ]),
      );
      renderPage();

      const paid = await row(/Groceries/);

      expect(within(paid).getByText(/paid 9\.90 EUR/)).toBeInTheDocument();
    });

    it('labels transfers by their other side, crypto moves and corrections in plain words', async () => {
      mockApi(transactionsRoutes(ROWS));
      renderPage();

      expect(await row(/Transfer to Cash/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Transfer from Kapital AZN/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /From crypto/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Balance correction/ })).toBeInTheDocument();
    });

    it('labels a transfer by its direction when the other side is not in the list', async () => {
      mockApi(transactionsRoutes([TRANSFER_OUT, { ...TRANSFER_IN, transferGroupId: 'group-2' }]));
      renderPage();

      expect(await row(/Transfer out/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Transfer in/ })).toBeInTheDocument();
    });

    it('labels a move to crypto', async () => {
      mockApi(
        transactionsRoutes([
          transaction({ kind: 'to_crypto', categoryId: null, amountMinor: -3000 }),
        ]),
      );
      renderPage();

      expect(await row(/To crypto/)).toBeInTheDocument();
    });

    it('keeps showing a row whose category or account has since been archived', async () => {
      mockApi(
        transactionsRoutes([
          transaction({ accountId: OLD_CARD.id, categoryId: OLD_HOBBY.id, amountMinor: -300 }),
        ]),
      );
      renderPage();

      const old = await row(/Old hobby/);

      expect(within(old).getByText('Old card')).toBeInTheDocument();
      expect(within(old).getByText('-3.00 EUR')).toBeInTheDocument();
    });

    it('names the wallet an income row was filed into, archived ones too', async () => {
      mockApi(
        transactionsRoutes(
          [
            transaction({
              accountId: SOL_WALLET.id,
              kind: 'income',
              currency: 'USD',
              amountMinor: 5000,
              categoryId: SALARY.id,
            }),
            transaction({
              accountId: OLD_WALLET.id,
              kind: 'income',
              currency: 'USD',
              amountMinor: 700,
              categoryId: FREELANCE.id,
            }),
          ],
          walletRoutes([SOL_WALLET, OLD_WALLET]),
        ),
      );
      renderPage();

      const salary = await row(/Salary/);
      expect(within(salary).getByText('Main Solana · wallet')).toBeInTheDocument();
      expect(within(await row(/Freelance/)).getByText('Old wallet · wallet')).toBeInTheDocument();
      expect(screen.queryByText('Unknown account')).not.toBeInTheDocument();
    });

    it('still lists everything when the wallets cannot be loaded, naming a wallet row as unknown', async () => {
      const missingRates = jsonResponse(503, { error: 'rates_missing' });
      mockApi(
        transactionsRoutes(
          [
            GROCERIES_TODAY,
            transaction({ accountId: SOL_WALLET.id, kind: 'income', currency: 'USD', categoryId: SALARY.id }),
          ],
          { 'GET /api/crypto/wallets?currency=USD': missingRates },
        ),
      );
      renderPage();

      expect(within(await row(/Salary/)).getByText('Unknown account')).toBeInTheDocument();
      expect(within(await row(/Groceries/)).getByText('Kapital AZN')).toBeInTheDocument();
      expect(screen.queryByText('Couldn’t load your transactions.')).not.toBeInTheDocument();
    });

    it('opens a row from the keyboard', async () => {
      const user = userEvent.setup();
      mockApi(transactionsRoutes(ROWS));
      renderPage();
      const groceries = await row(/Groceries/);

      groceries.focus();
      await user.keyboard('{Enter}');

      expect(await screen.findByRole('dialog', { name: 'Edit expense' })).toBeInTheDocument();
    });
  });

  describe('states', () => {
    it('shows a quiet loading state while the transactions load', async () => {
      const list = deferred();
      mockApi(transactionsRoutes(ROWS, { [listUrl()]: () => list.promise }));
      renderPage();

      const page = await screen.findByRole('region', { name: 'Transactions' });
      expect(page).toHaveAttribute('aria-busy', 'true');
      expect(screen.queryByRole('button', { name: /Groceries/ })).not.toBeInTheDocument();

      list.resolve(jsonResponse(200, ROWS));

      await row(/Groceries/);
      expect(page).not.toHaveAttribute('aria-busy');
    });

    it('says what to do when the month has no transactions', async () => {
      mockApi(transactionsRoutes([]));
      renderPage();

      expect(
        await screen.findByText('No transactions this month. Add one with the button below.'),
      ).toBeInTheDocument();
    });

    it('names the month in the empty state when it is not the current one', async () => {
      mockApi(transactionsRoutes([], { [listUrl({ month: '2026-11' })]: jsonResponse(200, []) }));
      renderPage('/transactions?month=2026-11');

      expect(
        await screen.findByText('No transactions in November. Add one with the button below.'),
      ).toBeInTheDocument();
    });

    it('says nothing matches when filters leave the list empty, and clears them on request', async () => {
      const user = userEvent.setup();
      mockApi(
        transactionsRoutes(ROWS, {
          [listUrl({ kind: 'to_crypto' })]: jsonResponse(200, []),
        }),
      );
      const { router } = renderPage('/transactions?kind=to_crypto');

      expect(await screen.findByText('No transactions match these filters.')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Clear filters' }));

      await row(/Groceries/);
      expect(router.state.location.search).toBe('');
    });

    it('says the list did not load and recovers on Try again', async () => {
      const user = userEvent.setup();
      let calls = 0;
      mockApi(
        transactionsRoutes(ROWS, {
          [listUrl()]: () =>
            ++calls === 1 ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, ROWS),
        }),
      );
      renderPage();

      expect(await screen.findByText('Couldn’t load your transactions.')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Try again' }));

      await row(/Groceries/);
      expect(screen.queryByText('Couldn’t load your transactions.')).not.toBeInTheDocument();
    });

    it('says the list did not load when the accounts did not', async () => {
      mockApi(
        transactionsRoutes(ROWS, { [URLS.allAccounts]: jsonResponse(500, { error: 'internal' }) }),
      );
      renderPage();

      expect(await screen.findByText('Couldn’t load your transactions.')).toBeInTheDocument();
    });

    it('falls back to account amounts only when exchange rates are missing', async () => {
      const plain = ROWS.map(({ displayMinor: _ignored, ...rest }) => rest);
      const fetchMock = mockApi(
        transactionsRoutes(ROWS, {
          [listUrl()]: jsonResponse(503, { error: 'rates_missing' }),
          [listUrl({ currency: null })]: jsonResponse(200, plain),
        }),
      );
      renderPage();

      const groceries = await row(/Groceries/);

      expect(within(groceries).getByText('-12.50 ₼')).toBeInTheDocument();
      expect(within(groceries).queryByText('-$7.35')).not.toBeInTheDocument();
      expect(fetchMock.mock.calls.map(([input]) => String(input))).toContain(
        '/api/money/transactions?month=2026-12',
      );
    });

    it('recovers with Try again when another month fails to load', async () => {
      const user = userEvent.setup();
      let calls = 0;
      mockApi(
        transactionsRoutes(ROWS, {
          [listUrl({ month: '2026-11' })]: () =>
            ++calls === 1 ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, []),
        }),
      );
      renderPage();
      await row(/Groceries/);

      await user.click(screen.getByRole('button', { name: 'Previous month' }));

      expect(await screen.findByText('Couldn’t load your transactions.')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Try again' }));
      expect(
        await screen.findByText('No transactions in November. Add one with the button below.'),
      ).toBeInTheDocument();
    });
  });

  describe('filters', () => {
    it('steps to the previous month, asks for it and keeps it in the address', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(
        transactionsRoutes(ROWS, {
          [listUrl({ month: '2026-11' })]: jsonResponse(200, [
            transaction({ date: '2026-11-30', amountMinor: -400 }),
          ]),
        }),
      );
      const { router } = renderPage();
      await row(/Groceries/);

      await user.click(screen.getByRole('button', { name: 'Previous month' }));

      expect(await screen.findByText('November 2026')).toBeInTheDocument();
      await screen.findByRole('heading', { level: 2, name: 'Mon, Nov 30' });
      expect(fetchMock.mock.calls.map(([input]) => String(input))).toContain(
        '/api/money/transactions?month=2026-11&currency=USD',
      );
      expect(router.state.location.search).toBe('?month=2026-11');
    });

    it('steps forward again and drops the month from the address when it is the current one', async () => {
      const user = userEvent.setup();
      mockApi(transactionsRoutes(ROWS, { [listUrl({ month: '2026-11' })]: jsonResponse(200, []) }));
      const { router } = renderPage();
      await row(/Groceries/);
      await user.click(screen.getByRole('button', { name: 'Previous month' }));
      await screen.findByText('November 2026');

      await user.click(screen.getByRole('button', { name: 'Next month' }));

      expect(await screen.findByText('December 2026')).toBeInTheDocument();
      expect(router.state.location.search).toBe('');
    });

    it('steps from January back into December of the year before', async () => {
      const user = userEvent.setup();
      mockApi(transactionsRoutes(ROWS, { [listUrl({ month: '2025-12' })]: jsonResponse(200, []) }));
      renderPage('/transactions?month=2026-01');

      await screen.findByText('January 2026');
      await user.click(screen.getByRole('button', { name: 'Previous month' }));

      expect(await screen.findByText('December 2025')).toBeInTheDocument();
    });

    it('filters by account, category and type, and keeps each in the address', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(
        transactionsRoutes(ROWS, {
          [listUrl({ accountId: KAPITAL_AZN.id })]: jsonResponse(200, [GROCERIES_TODAY]),
          [listUrl({ accountId: KAPITAL_AZN.id, categoryId: GROCERIES.id })]: jsonResponse(200, [
            GROCERIES_TODAY,
          ]),
          [listUrl({ accountId: KAPITAL_AZN.id, categoryId: GROCERIES.id, kind: 'expense' })]:
            jsonResponse(200, [GROCERIES_TODAY]),
        }),
      );
      const { router } = renderPage();
      await row(/Groceries/);

      await user.selectOptions(screen.getByLabelText('Account'), KAPITAL_AZN.id);
      await user.selectOptions(screen.getByLabelText('Category'), GROCERIES.id);
      await user.selectOptions(screen.getByLabelText('Type'), 'expense');

      await waitFor(() =>
        expect(fetchMock.mock.calls.map(([input]) => String(input))).toContain(
          `/api/money/transactions?month=2026-12&accountId=${KAPITAL_AZN.id}&categoryId=${GROCERIES.id}&kind=expense&currency=USD`,
        ),
      );
      expect(router.state.location.search).toBe(
        `?accountId=${KAPITAL_AZN.id}&categoryId=${GROCERIES.id}&kind=expense`,
      );
      expect(screen.queryByRole('button', { name: /Eating out/ })).not.toBeInTheDocument();
    });

    it('lists the wallets after the accounts and filters by one', async () => {
      const user = userEvent.setup();
      const income = transaction({
        accountId: SOL_WALLET.id,
        kind: 'income',
        currency: 'USD',
        amountMinor: 5000,
        categoryId: SALARY.id,
      });
      const fetchMock = mockApi(
        transactionsRoutes(ROWS, {
          ...walletRoutes([SOL_WALLET, OLD_WALLET]),
          [listUrl({ accountId: SOL_WALLET.id })]: jsonResponse(200, [income]),
        }),
      );
      const { router } = renderPage();
      await row(/Groceries/);

      await waitFor(() =>
        expect(
          within(screen.getByLabelText('Account'))
            .getAllByRole('option')
            .map((option) => option.textContent),
        ).toEqual([
          'All accounts',
          ...ALL_ACCOUNTS.map((a) => (a.archived ? `${a.name} (archived)` : a.name)),
          'Main Solana · wallet',
          'Old wallet · wallet (archived)',
        ]),
      );
      await user.selectOptions(screen.getByLabelText('Account'), SOL_WALLET.id);

      expect(await row(/Salary/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Groceries/ })).not.toBeInTheDocument();
      expect(fetchMock.mock.calls.map(([input]) => String(input))).toContain(
        `/api/money/transactions?month=2026-12&accountId=${SOL_WALLET.id}&currency=USD`,
      );
      expect(router.state.location.search).toBe(`?accountId=${SOL_WALLET.id}`);
      expect(screen.getByLabelText('Account')).toHaveValue(SOL_WALLET.id);
    });

    it('offers every account and category, archived and system ones included, and the kinds in plain words', async () => {
      mockApi(transactionsRoutes(ROWS));
      renderPage();
      await row(/Groceries/);

      const options = (label: string) =>
        within(screen.getByLabelText(label))
          .getAllByRole('option')
          .map((option) => option.textContent);
      expect(options('Account')).toEqual([
        'All accounts',
        ...ALL_ACCOUNTS.map((a) => (a.archived ? `${a.name} (archived)` : a.name)),
      ]);
      expect(options('Category')).toEqual([
        'All categories',
        ...ALL_CATEGORIES.map((c) => (c.archived ? `${c.name} (archived)` : c.name)),
      ]);
      expect(options('Type')).toEqual([
        'All types',
        'Expense',
        'Income',
        'Transfer',
        'Balance correction',
        'From crypto',
        'To crypto',
      ]);
    });

    it('reads the filters from the address, so a refresh keeps them', async () => {
      const fetchMock = mockApi(
        transactionsRoutes(ROWS, {
          [listUrl({ month: '2026-11', accountId: CASH.id, kind: 'transfer' })]: jsonResponse(200, [
            TRANSFER_IN,
          ]),
        }),
      );
      renderPage(`/transactions?month=2026-11&accountId=${CASH.id}&kind=transfer`);

      expect(await screen.findByText('November 2026')).toBeInTheDocument();
      await row(/Transfer in/);
      expect(screen.getByLabelText('Account')).toHaveValue(CASH.id);
      expect(screen.getByLabelText('Type')).toHaveValue('transfer');
      expect(screen.getByLabelText('Category')).toHaveValue('');
      expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual(
        expect.arrayContaining([
          `/api/money/transactions?month=2026-11&accountId=${CASH.id}&kind=transfer&currency=USD`,
        ]),
      );
    });

    it.each([
      ['month=2026-13'],
      ['month=november'],
      ['kind=bogus'],
      ['accountId=not-an-id'],
      ['categoryId=nope'],
    ])('ignores a bad value in the address (%s) and shows this month unfiltered', async (query) => {
      mockApi(transactionsRoutes(ROWS));
      renderPage(`/transactions?${query}`);

      await row(/Groceries/);

      expect(screen.getByText('December 2026')).toBeInTheDocument();
      expect(screen.getByLabelText('Type')).toHaveValue('');
    });

    it('can be used from the keyboard', async () => {
      const user = userEvent.setup();
      mockApi(transactionsRoutes(ROWS, { [listUrl({ month: '2026-11' })]: jsonResponse(200, []) }));
      renderPage();
      await row(/Groceries/);
      const previous = screen.getByRole('button', { name: 'Previous month' });

      previous.focus();
      await user.keyboard('{Enter}');
      await user.tab();
      await user.tab();

      expect(await screen.findByText('November 2026')).toBeInTheDocument();
      expect(screen.getByLabelText('Account')).toHaveFocus();
    });
  });

  describe('editing', () => {
    it('opens an expense with its values filled in and the account shown but not changeable', async () => {
      const user = userEvent.setup();
      mockApi(transactionsRoutes(ROWS));
      renderPage();

      await user.click(await row(/Groceries/));

      const dialog = await screen.findByRole('dialog', { name: 'Edit expense' });
      expect(within(dialog).getByLabelText('Amount')).toHaveValue('12.50');
      expect(within(dialog).getByRole('radio', { name: 'Groceries' })).toBeChecked();
      expect(within(dialog).getByLabelText('Date')).toHaveValue(TODAY);
      expect(within(dialog).getByLabelText('Note')).toHaveValue('fish and bread');
      expect(within(dialog).getByText('Kapital AZN')).toBeInTheDocument();
      expect(within(dialog).queryByRole('combobox', { name: 'Paid from' })).not.toBeInTheDocument();
      expect(within(dialog).queryByRole('button', { name: 'Expense' })).not.toBeInTheDocument();
      await waitFor(() => expect(within(dialog).getByLabelText('Amount')).toHaveFocus());
    });

    it('shows the wallet an income row was filed into as its account', async () => {
      const user = userEvent.setup();
      mockApi(
        transactionsRoutes(
          [
            transaction({
              accountId: SOL_WALLET.id,
              kind: 'income',
              currency: 'USD',
              amountMinor: 5000,
              categoryId: SALARY.id,
            }),
          ],
          walletRoutes([SOL_WALLET]),
        ),
      );
      renderPage();

      await user.click(await row(/Salary/));

      const dialog = await screen.findByRole('dialog', { name: 'Edit income' });
      expect(within(dialog).getByText('Main Solana · wallet')).toBeInTheDocument();
      expect(within(dialog).queryByText('Unknown account')).not.toBeInTheDocument();
    });

    it('sends only what changed, then closes with a toast and reloads the list', async () => {
      const user = userEvent.setup();
      const updated = { ...GROCERIES_TODAY, amountMinor: -1500 };
      const fetchMock = mockApi(
        transactionsRoutes(ROWS, { [URLS.patch(GROCERIES_TODAY.id)]: jsonResponse(200, updated) }),
      );
      renderPage();
      await user.click(await row(/Groceries/));
      const amount = await screen.findByLabelText('Amount');

      await user.clear(amount);
      await user.type(amount, '15');
      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('Changes saved')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.patch(GROCERIES_TODAY.id))).toEqual([{ amount: '15.00' }]);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(requestsTo(fetchMock, listUrl())).toHaveLength(2);
    });

    it('changes the category, date and note', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(
        transactionsRoutes(ROWS, {
          [URLS.patch(GROCERIES_TODAY.id)]: jsonResponse(200, GROCERIES_TODAY),
        }),
      );
      renderPage();
      await user.click(await row(/Groceries/));
      await screen.findByRole('dialog');

      await user.click(screen.getByRole('radio', { name: 'Transport' }));
      fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-06' } });
      await user.clear(screen.getByLabelText('Note'));
      await user.click(screen.getByRole('button', { name: 'Save' }));

      await screen.findByText('Changes saved');
      expect(requestsTo(fetchMock, URLS.patch(GROCERIES_TODAY.id))).toEqual([
        { categoryId: TRANSPORT.id, date: '2026-12-06', note: '' },
      ]);
    });

    it('closes without a request when nothing was changed', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(transactionsRoutes(ROWS));
      renderPage();
      await user.click(await row(/Groceries/));
      await screen.findByRole('dialog');

      await user.click(screen.getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toEqual([]);
    });

    it('shows and clears the amount paid in another currency', async () => {
      const user = userEvent.setup();
      const paidInEur = transaction({
        amountMinor: -1750,
        originalAmountMinor: 990,
        originalCurrency: 'EUR',
      });
      const fetchMock = mockApi(
        transactionsRoutes([paidInEur], {
          [URLS.patch(paidInEur.id)]: jsonResponse(200, paidInEur),
        }),
      );
      renderPage();
      await user.click(await row(/Groceries/));
      const currency = await screen.findByLabelText('Currency');
      expect(currency).toHaveValue('EUR');
      expect(screen.getByLabelText('Amount paid')).toHaveValue('9.90');

      await user.selectOptions(currency, '');
      await user.click(screen.getByRole('button', { name: 'Save' }));

      await screen.findByText('Changes saved');
      expect(requestsTo(fetchMock, URLS.patch(paidInEur.id))).toEqual([
        { originalAmount: null, originalCurrency: null },
      ]);
    });

    it('edits income with the income categories', async () => {
      const user = userEvent.setup();
      mockApi(transactionsRoutes(ROWS));
      renderPage();

      await user.click(await row(/Salary/));

      const dialog = await screen.findByRole('dialog', { name: 'Edit income' });
      const radios = within(
        within(dialog).getByRole('radiogroup', { name: 'Category' }),
      ).getAllByRole('radio');
      expect(radios.map((radio) => (radio as HTMLInputElement).labels?.[0]?.textContent)).toEqual([
        'Salary',
        'Freelance',
      ]);
      expect(within(dialog).getByLabelText('Amount')).toHaveValue('2000.00');
    });

    it('still offers the row its own category when that category has been archived', async () => {
      const user = userEvent.setup();
      mockApi(transactionsRoutes([transaction({ categoryId: OLD_HOBBY.id, amountMinor: -300 })]));
      renderPage();

      await user.click(await row(/Old hobby/));

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByRole('radio', { name: 'Old hobby' })).toBeChecked();
      expect(within(dialog).getByRole('radio', { name: 'Groceries' })).not.toBeChecked();
    });

    it.each([
      ['empty', ''],
      ['zero', '0'],
      ['too precise', '1.234'],
    ])('blocks a save when the amount is %s', async (_name, typed) => {
      const user = userEvent.setup();
      const fetchMock = mockApi(transactionsRoutes(ROWS));
      renderPage();
      await user.click(await row(/Groceries/));
      const amount = await screen.findByLabelText('Amount');
      await user.clear(amount);
      if (typed) await user.type(amount, typed);

      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(screen.getByText('Enter an amount like 12.50.')).toBeInTheDocument();
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toEqual([]);
    });

    it('keeps the sheet open and says what went wrong when saving fails', async () => {
      const user = userEvent.setup();
      let calls = 0;
      mockApi(
        transactionsRoutes(ROWS, {
          [URLS.patch(GROCERIES_TODAY.id)]: () =>
            ++calls === 1
              ? jsonResponse(500, { error: 'internal' })
              : jsonResponse(200, GROCERIES_TODAY),
        }),
      );
      renderPage();
      await user.click(await row(/Groceries/));
      const amount = await screen.findByLabelText('Amount');
      await user.clear(amount);
      await user.type(amount, '15');

      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save. Try again.');
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByText('Changes saved')).toBeInTheDocument();
    });

    it.each([
      [0, null, 'You’re offline. Try again when you’re back online.'],
      [404, 'not_found', 'This transaction no longer exists.'],
      [400, 'edit_transfer', 'Transfers can’t be edited. Delete it and add a new one.'],
      [400, 'category_kind_mismatch', 'That category isn’t available. Pick another.'],
    ])('explains a %i %s answer on save', async (status, code, message) => {
      const user = userEvent.setup();
      mockApi(
        transactionsRoutes(ROWS, {
          [URLS.patch(GROCERIES_TODAY.id)]:
            status === 0 ? new TypeError('Failed to fetch') : jsonResponse(status, { error: code }),
        }),
      );
      renderPage();
      await user.click(await row(/Groceries/));
      const amount = await screen.findByLabelText('Amount');
      await user.clear(amount);
      await user.type(amount, '15');

      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(message);
    });

    it('shows the inline message for a pasted amount too large to store, instead of crashing', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(transactionsRoutes(ROWS));
      renderPage();
      await user.click(await row(/Groceries/));
      const amount = await screen.findByLabelText('Amount');
      await user.clear(amount);
      await user.paste(TOO_LARGE_AMOUNT);

      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(amount).toHaveAccessibleDescription('Enter an amount like 12.50.');
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toEqual([]);
    });

    it('asks for a date when it is cleared and sends nothing', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(transactionsRoutes(ROWS));
      renderPage();
      await user.click(await row(/Groceries/));
      await screen.findByRole('dialog');

      fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } });
      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(screen.getByText('Pick a date.')).toBeInTheDocument();
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toEqual([]);
    });

    it('asks for the amount paid when another currency is picked without one', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(transactionsRoutes(ROWS));
      renderPage();
      await user.click(await row(/Groceries/));
      await user.selectOptions(await screen.findByLabelText('Currency'), 'EUR');

      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(screen.getByLabelText('Amount paid')).toHaveAttribute('aria-invalid', 'true');
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toEqual([]);
    });

    it('shows a validation message from the server next to the field it names', async () => {
      const user = userEvent.setup();
      mockApi(
        transactionsRoutes(ROWS, {
          [URLS.patch(GROCERIES_TODAY.id)]: jsonResponse(400, {
            error: 'validation',
            issues: [
              { path: ['note'], message: 'Too big: expected string to have <=500 characters' },
            ],
          }),
        }),
      );
      renderPage();
      await user.click(await row(/Groceries/));
      await user.type(await screen.findByLabelText('Note'), '!');

      await user.click(screen.getByRole('button', { name: 'Save' }));

      const note = screen.getByLabelText('Note');
      await waitFor(() => expect(note).toHaveAttribute('aria-invalid', 'true'));
      expect(note).toHaveAccessibleDescription('Too big: expected string to have <=500 characters');
    });

    it('refreshes the board, accounts, bills and transactions after a save', async () => {
      const user = userEvent.setup();
      mockApi(
        transactionsRoutes(ROWS, {
          [URLS.patch(GROCERIES_TODAY.id)]: jsonResponse(200, GROCERIES_TODAY),
        }),
      );
      const { client } = renderPage();
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      await user.click(await row(/Groceries/));
      const amount = await screen.findByLabelText('Amount');
      await user.clear(amount);
      await user.type(amount, '15');

      await user.click(screen.getByRole('button', { name: 'Save' }));

      await screen.findByText('Changes saved');
      expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual(
        expect.arrayContaining([['board'], ['accounts'], ['checklist'], ['transactions']]),
      );
    });
  });

  describe('deleting', () => {
    async function openGroceries(user: ReturnType<typeof userEvent.setup>) {
      await user.click(await row(/Groceries/));
      return screen.findByRole('button', { name: 'Delete expense' });
    }

    it('needs a second tap: the first only asks, the second deletes, closes and reloads', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(
        transactionsRoutes(ROWS, { [URLS.remove(GROCERIES_TODAY.id)]: jsonResponse(204) }),
      );
      renderPage();
      const remove = await openGroceries(user);

      await user.click(remove);

      expect(screen.getByRole('button', { name: 'Tap again to delete' })).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.remove(GROCERIES_TODAY.id))).toEqual([]);

      await user.click(screen.getByRole('button', { name: 'Tap again to delete' }));

      expect(await screen.findByText('Expense deleted')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.remove(GROCERIES_TODAY.id))).toHaveLength(1);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(requestsTo(fetchMock, listUrl())).toHaveLength(2);
    });

    it('goes back to "Delete expense" when the second tap does not come within 3 seconds', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(transactionsRoutes(ROWS));
      renderPage();
      const remove = await openGroceries(user);
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW });

      fireEvent.click(remove);
      expect(screen.getByRole('button', { name: 'Tap again to delete' })).toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(2999));
      expect(screen.getByRole('button', { name: 'Tap again to delete' })).toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(1));

      expect(screen.getByRole('button', { name: 'Delete expense' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Delete expense' }));
      expect(screen.getByRole('button', { name: 'Tap again to delete' })).toBeInTheDocument();
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toEqual([]);
    });

    it('sends one request when the second tap is a double tap', async () => {
      const user = userEvent.setup();
      const pending = deferred();
      const fetchMock = mockApi(
        transactionsRoutes(ROWS, { [URLS.remove(GROCERIES_TODAY.id)]: () => pending.promise }),
      );
      renderPage();
      await user.click(await openGroceries(user));

      const button = screen.getByRole('button', { name: 'Tap again to delete' });
      // Both taps arrive before React has re-rendered the button as disabled.
      act(() => {
        fireEvent.click(button);
        fireEvent.click(button);
      });

      await waitFor(() =>
        expect(requestsTo(fetchMock, URLS.remove(GROCERIES_TODAY.id))).toHaveLength(1),
      );
      expect(screen.getByRole('button', { name: 'Deleting…' })).toBeDisabled();
      pending.resolve(jsonResponse(204));
      await screen.findByText('Expense deleted');
      expect(requestsTo(fetchMock, URLS.remove(GROCERIES_TODAY.id))).toHaveLength(1);
    });

    it('can be done from the keyboard', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(
        transactionsRoutes(ROWS, { [URLS.remove(GROCERIES_TODAY.id)]: jsonResponse(204) }),
      );
      renderPage();
      const remove = await openGroceries(user);

      remove.focus();
      await user.keyboard('{Enter}');
      await user.keyboard('{Enter}');

      expect(await screen.findByText('Expense deleted')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.remove(GROCERIES_TODAY.id))).toHaveLength(1);
    });

    it('keeps the sheet open and says so when deleting fails, and allows another try', async () => {
      const user = userEvent.setup();
      let calls = 0;
      mockApi(
        transactionsRoutes(ROWS, {
          [URLS.remove(GROCERIES_TODAY.id)]: () =>
            ++calls === 1 ? jsonResponse(500, { error: 'internal' }) : jsonResponse(204),
        }),
      );
      renderPage();
      await user.click(await openGroceries(user));
      await user.click(screen.getByRole('button', { name: 'Tap again to delete' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t delete. Try again.');
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Delete expense' }));
      await user.click(screen.getByRole('button', { name: 'Tap again to delete' }));

      expect(await screen.findByText('Expense deleted')).toBeInTheDocument();
    });

    it('says the device is offline when deleting cannot reach the server', async () => {
      const user = userEvent.setup();
      mockApi(
        transactionsRoutes(ROWS, {
          [URLS.remove(GROCERIES_TODAY.id)]: new TypeError('Failed to fetch'),
        }),
      );
      renderPage();
      await user.click(await openGroceries(user));
      await user.click(screen.getByRole('button', { name: 'Tap again to delete' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'You’re offline. Try again when you’re back online.',
      );
    });

    it('treats a transaction that is already gone as deleted', async () => {
      const user = userEvent.setup();
      mockApi(
        transactionsRoutes(ROWS, {
          [URLS.remove(GROCERIES_TODAY.id)]: jsonResponse(404, { error: 'not_found' }),
        }),
      );
      renderPage();
      await user.click(await openGroceries(user));
      await user.click(screen.getByRole('button', { name: 'Tap again to delete' }));

      expect(await screen.findByText('Expense deleted')).toBeInTheDocument();
    });

    it('names the income button for income', async () => {
      const user = userEvent.setup();
      mockApi(transactionsRoutes(ROWS));
      renderPage();

      await user.click(await row(/Salary/));

      expect(await screen.findByRole('button', { name: 'Delete income' })).toBeInTheDocument();
    });

    it('refreshes the board, accounts, bills and transactions after a delete', async () => {
      const user = userEvent.setup();
      mockApi(transactionsRoutes(ROWS, { [URLS.remove(GROCERIES_TODAY.id)]: jsonResponse(204) }));
      const { client } = renderPage();
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      await user.click(await openGroceries(user));
      await user.click(screen.getByRole('button', { name: 'Tap again to delete' }));

      await screen.findByText('Expense deleted');
      expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual(
        expect.arrayContaining([['board'], ['accounts'], ['checklist'], ['transactions']]),
      );
    });
  });

  describe('rows that cannot be edited', () => {
    it('opens a transfer with no fields to edit, only Delete transfer, which deletes both sides', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(
        transactionsRoutes(ROWS, { [URLS.remove(TRANSFER_OUT.id)]: jsonResponse(204) }),
      );
      renderPage();

      await user.click(await row(/Transfer to Cash/));

      const dialog = await screen.findByRole('dialog', { name: 'Transfer to Cash' });
      expect(within(dialog).queryByLabelText('Amount')).not.toBeInTheDocument();
      expect(within(dialog).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
      expect(within(dialog).getByText('-100.00 ₼')).toBeInTheDocument();
      expect(
        within(dialog).getByText('Both sides of a transfer are deleted together.'),
      ).toBeInTheDocument();

      await user.click(within(dialog).getByRole('button', { name: 'Delete transfer' }));
      await user.click(within(dialog).getByRole('button', { name: 'Tap again to delete' }));

      expect(await screen.findByText('Transfer deleted')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.remove(TRANSFER_OUT.id))).toHaveLength(1);
    });

    it('opens a balance correction and a crypto move with only a delete button', async () => {
      const user = userEvent.setup();
      mockApi(transactionsRoutes(ROWS));
      renderPage();

      await user.click(await row(/Balance correction/));
      expect(await screen.findByRole('button', { name: 'Delete correction' })).toBeInTheDocument();
      expect(screen.queryByLabelText('Amount')).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

      await user.click(await row(/From crypto/));
      expect(await screen.findByRole('button', { name: 'Delete crypto move' })).toBeInTheDocument();
    });
  });
});
