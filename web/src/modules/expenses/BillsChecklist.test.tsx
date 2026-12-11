import type { ChecklistItem } from '@board/shared';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred, jsonResponse, mockApi, requestsTo, TOO_LARGE_AMOUNT, type Route } from '../../test-utils';
import {
  AZN_ACCOUNT,
  boardRoutes,
  CHECKLIST,
  CLAUDE,
  INTERNET,
  MONTH,
  NOW,
  RENT,
  renderBoard,
  SPOTIFY,
  URLS,
  USD_ACCOUNT,
} from '../../features/board/boardFixtures';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function findBills() {
  return screen.findByRole('region', { name: 'December bills' });
}

/** A checklist route that reflects payments made through the pay and unpay routes. */
function checklistServer(initial: ChecklistItem[] = CHECKLIST) {
  let items = initial;
  return {
    route: (() => jsonResponse(200, items)) as Route,
    set(next: ChecklistItem[]) {
      items = next;
    },
  };
}

/** What paying or unpaying a bill reloads: it is money moving, and the month's checklist changes. */
const MONEY_AND_CHECKLIST = [
  ['board'],
  ['accounts'],
  ['transactions'],
  ['spending'],
  ['networth'],
  ['checklist', MONTH],
];

async function openPaySheet(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('checkbox', { name }));
  return screen.findByRole('dialog', { name });
}

describe('BillsChecklist', () => {
  it('titles the checklist with the month and counts the paid bills', async () => {
    mockApi(boardRoutes());
    renderBoard();

    const bills = await findBills();
    expect(within(bills).getByRole('heading', { name: 'December bills' })).toBeInTheDocument();
    expect(await within(bills).findByText('1 of 4 paid')).toBeInTheDocument();
    expect(
      within(bills)
        .getAllByRole('checkbox')
        .map((row) => row.getAttribute('aria-checked')),
    ).toEqual(['false', 'true', 'false', 'false']);
  });

  it('marks an unpaid bill past its due date as overdue in pomegranate', async () => {
    mockApi(boardRoutes());
    renderBoard();

    const claude = await screen.findByRole('checkbox', { name: 'Claude' });
    expect(claude).toHaveAccessibleDescription('$100.00 Overdue');
    expect(within(claude).getByText('Overdue')).toHaveClass('text-pomegranate');
    expect(screen.getByRole('checkbox', { name: 'Rent' })).toHaveAccessibleDescription(
      '900.00 ₼ Due Dec 15',
    );
  });

  it('shows the amount paid and the account it was paid from on a paid bill', async () => {
    mockApi(boardRoutes());
    renderBoard();

    const spotify = await screen.findByRole('checkbox', { name: 'Spotify' });
    await waitFor(() => expect(spotify).toHaveAccessibleDescription('$7.50 Kapital USD'));
  });

  it('shows the payment date on a paid bill when its account is unknown', async () => {
    mockApi(boardRoutes({ [URLS.accounts]: jsonResponse(200, []) }));
    renderBoard();

    const spotify = await screen.findByRole('checkbox', { name: 'Spotify' });
    await waitFor(() => expect(spotify).toHaveAccessibleDescription('$7.50 Paid Dec 3'));
  });

  it('says how to add bills when there are none, without a paid count', async () => {
    mockApi(boardRoutes({ [URLS.checklist]: jsonResponse(200, []) }));
    renderBoard();

    const bills = await findBills();
    expect(
      await within(bills).findByText('No bills yet. Add the ones you pay every month.'),
    ).toBeInTheDocument();
    expect(within(bills).queryByText(/paid$/)).not.toBeInTheDocument();
  });

  it('marks the section busy while the checklist loads', async () => {
    const checklist = deferred();
    mockApi(boardRoutes({ [URLS.checklist]: () => checklist.promise }));
    renderBoard();

    const bills = await findBills();
    expect(bills).toHaveAttribute('aria-busy', 'true');

    checklist.resolve(jsonResponse(200, CHECKLIST));

    expect(await within(bills).findByRole('checkbox', { name: 'Claude' })).toBeInTheDocument();
    expect(bills).not.toHaveAttribute('aria-busy');
  });

  it('shows a section error with Try again when the checklist fails, and the rest of the board still renders', async () => {
    const user = userEvent.setup();
    let calls = 0;
    mockApi(
      boardRoutes({
        [URLS.checklist]: () =>
          ++calls === 1 ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, CHECKLIST),
      }),
    );
    renderBoard();

    const bills = await findBills();
    expect(await within(bills).findByText('Couldn’t load this section.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Gym' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Limits' })).toBeInTheDocument();

    await user.click(within(bills).getByRole('button', { name: 'Try again' }));

    expect(await within(bills).findByRole('checkbox', { name: 'Claude' })).toBeInTheDocument();
  });

  describe('paying', () => {
    it('opens the pay sheet with the USD account and the bill amount when the currencies match', async () => {
      const user = userEvent.setup();
      mockApi(boardRoutes({ [URLS.accounts]: jsonResponse(200, [USD_ACCOUNT]) }));
      renderBoard();

      const sheet = await openPaySheet(user, 'Claude');

      expect(within(sheet).getByRole('combobox', { name: 'Paid from' })).toHaveValue('acc-usd');
      expect(within(sheet).getByRole('textbox', { name: 'Amount in USD' })).toHaveValue('100.00');
      expect(screen.getByRole('checkbox', { name: 'Claude' })).toHaveAttribute(
        'aria-checked',
        'false',
      );
    });

    it('names each account with its currency unless the name already says it', async () => {
      const user = userEvent.setup();
      const cash = { ...AZN_ACCOUNT, id: 'acc-cash', name: 'Cash', type: 'cash' as const };
      mockApi(
        boardRoutes({ [URLS.accounts]: jsonResponse(200, [USD_ACCOUNT, AZN_ACCOUNT, cash]) }),
      );
      renderBoard();

      const sheet = await openPaySheet(user, 'Claude');

      expect(
        within(sheet)
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(['Kapital USD', 'Kapital AZN', 'Cash (AZN)']);
    });

    it('prefills the bill’s own account', async () => {
      const user = userEvent.setup();
      mockApi(boardRoutes());
      renderBoard();

      const sheet = await openPaySheet(user, 'Rent');

      expect(within(sheet).getByRole('combobox', { name: 'Paid from' })).toHaveValue('acc-azn');
      expect(within(sheet).getByRole('textbox', { name: 'Amount in AZN' })).toHaveValue('900.00');
    });

    it('prefills the last used account when the bill has none, and leaves the amount to convert', async () => {
      const user = userEvent.setup();
      window.localStorage.setItem('board.lastAccount', 'acc-azn');
      mockApi(boardRoutes());
      renderBoard();

      const sheet = await openPaySheet(user, 'Claude');

      expect(within(sheet).getByRole('combobox', { name: 'Paid from' })).toHaveValue('acc-azn');
      const amount = within(sheet).getByRole('textbox', { name: 'Amount in AZN' });
      expect(amount).toHaveValue('');
      expect(amount).toHaveAttribute('placeholder', 'Converted at today’s rate');
    });

    it('refills the amount when an account in the bill currency is picked', async () => {
      const user = userEvent.setup();
      window.localStorage.setItem('board.lastAccount', 'acc-azn');
      mockApi(boardRoutes());
      renderBoard();
      const sheet = await openPaySheet(user, 'Claude');

      await user.selectOptions(
        within(sheet).getByRole('combobox', { name: 'Paid from' }),
        'acc-usd',
      );

      expect(within(sheet).getByRole('textbox', { name: 'Amount in USD' })).toHaveValue('100.00');
    });

    it('marks a bill paid, ticks the row, remembers the account and says Marked paid', async () => {
      const user = userEvent.setup();
      const checklist = checklistServer();
      const paidClaude: ChecklistItem = {
        ...CLAUDE,
        paid: {
          transactionId: 'tx-claude',
          accountId: 'acc-usd',
          amountMinor: -10000,
          currency: 'USD',
          date: '2026-12-01',
        },
      };
      const fetchMock = mockApi(
        boardRoutes({
          [URLS.checklist]: checklist.route,
          'POST /api/expenses/bills/bill-claude/pay': () => {
            checklist.set([paidClaude, SPOTIFY, RENT, INTERNET]);
            return jsonResponse(201, paidClaude);
          },
        }),
      );
      renderBoard();
      const sheet = await openPaySheet(user, 'Claude');

      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      expect(await screen.findByText('Marked paid')).toBeInTheDocument();
      expect(requestsTo(fetchMock, 'POST /api/expenses/bills/bill-claude/pay')).toEqual([
        { month: MONTH, accountId: 'acc-usd', amount: '100.00' },
      ]);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(screen.getByRole('checkbox', { name: 'Claude' })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      expect(window.localStorage.getItem('board.lastAccount')).toBe('acc-usd');
      expect(await screen.findByText('2 of 4 paid')).toBeInTheDocument();
      await waitFor(() => expect(requestsTo(fetchMock, URLS.checklist)).toHaveLength(2));
    });

    it('reloads the board, accounts, transactions, spending, net worth and the checklist after paying', async () => {
      const user = userEvent.setup();
      mockApi(
        boardRoutes({
          'POST /api/expenses/bills/bill-claude/pay': jsonResponse(201, { ...CLAUDE, paid: SPOTIFY.paid }),
        }),
      );
      const { client } = renderBoard();
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      const sheet = await openPaySheet(user, 'Claude');

      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      await screen.findByText('Marked paid');
      expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual(
        expect.arrayContaining(MONEY_AND_CHECKLIST),
      );
    });

    it('sends a typed amount with a comma as a decimal amount', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(
        boardRoutes({
          'POST /api/expenses/bills/bill-rent/pay': jsonResponse(201, {
            ...RENT,
            paid: {
              transactionId: 'tx-rent',
              accountId: 'acc-azn',
              amountMinor: -91050,
              currency: 'AZN',
              date: '2026-12-08',
            },
          }),
        }),
      );
      renderBoard();
      const sheet = await openPaySheet(user, 'Rent');
      const amount = within(sheet).getByRole('textbox', { name: 'Amount in AZN' });

      await user.clear(amount);
      await user.type(amount, '910,5');
      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      expect(await screen.findByText('Marked paid')).toBeInTheDocument();
      expect(requestsTo(fetchMock, 'POST /api/expenses/bills/bill-rent/pay')).toEqual([
        { month: MONTH, accountId: 'acc-azn', amount: '910.50' },
      ]);
      await waitFor(() => expect(requestsTo(fetchMock, URLS.checklist)).toHaveLength(2));
    });

    it('leaves the amount out so the server converts it when the currencies differ', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(
        boardRoutes({
          'POST /api/expenses/bills/bill-internet/pay': jsonResponse(201, {
            ...INTERNET,
            paid: {
              transactionId: 'tx-internet',
              accountId: 'acc-usd',
              amountMinor: -1765,
              currency: 'USD',
              date: '2026-12-08',
            },
          }),
        }),
      );
      renderBoard();
      const sheet = await openPaySheet(user, 'Internet');
      const amount = within(sheet).getByRole('textbox', { name: 'Amount in USD' });
      expect(amount).toHaveValue('');
      expect(amount).toHaveAttribute('placeholder', 'Converted at today’s rate');

      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      expect(await screen.findByText('Marked paid')).toBeInTheDocument();
      const [body] = requestsTo(fetchMock, 'POST /api/expenses/bills/bill-internet/pay');
      expect(body).toEqual({ month: MONTH, accountId: 'acc-usd' });
      expect(body).not.toHaveProperty('amount');
      await waitFor(() => expect(requestsTo(fetchMock, URLS.checklist)).toHaveLength(2));
    });

    it('does not send an amount with more than 2 decimals', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(boardRoutes());
      renderBoard();
      const sheet = await openPaySheet(user, 'Claude');
      const amount = within(sheet).getByRole('textbox', { name: 'Amount in USD' });

      await user.clear(amount);
      await user.type(amount, '1.234');
      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      expect(within(sheet).getByText('Enter an amount like 12.50.')).toBeInTheDocument();
      expect(amount).toHaveAttribute('aria-invalid', 'true');
      expect(amount).toHaveAccessibleDescription('Enter an amount like 12.50.');
      expect(requestsTo(fetchMock, 'POST /api/expenses/bills/bill-claude/pay')).toHaveLength(0);
    });

    it('shows the inline message for a pasted amount too large to store, instead of crashing', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(boardRoutes());
      renderBoard();
      const sheet = await openPaySheet(user, 'Claude');
      const amount = within(sheet).getByRole('textbox', { name: 'Amount in USD' });
      await user.clear(amount);
      await user.paste(TOO_LARGE_AMOUNT);

      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      expect(amount).toHaveAccessibleDescription('Enter an amount like 12.50.');
      expect(requestsTo(fetchMock, 'POST /api/expenses/bills/bill-claude/pay')).toHaveLength(0);
    });

    it('sends one payment when Mark paid is tapped twice in the same tick', async () => {
      const user = userEvent.setup();
      const pay = deferred();
      const fetchMock = mockApi(
        boardRoutes({ 'POST /api/expenses/bills/bill-claude/pay': () => pay.promise }),
      );
      renderBoard();
      const sheet = await openPaySheet(user, 'Claude');
      const button = within(sheet).getByRole('button', { name: 'Mark paid' });

      fireEvent.click(button);
      fireEvent.click(button);

      await waitFor(() =>
        expect(requestsTo(fetchMock, 'POST /api/expenses/bills/bill-claude/pay')).toHaveLength(1),
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(requestsTo(fetchMock, 'POST /api/expenses/bills/bill-claude/pay')).toHaveLength(1);
      pay.resolve(jsonResponse(201, { ...CLAUDE, paid: SPOTIFY.paid }));
      expect(await screen.findByText('Marked paid')).toBeInTheDocument();
      expect(screen.queryByText('This bill is already marked paid.')).not.toBeInTheDocument();
    });

    it('keeps Mark paid from sending twice while a payment is on its way', async () => {
      const user = userEvent.setup();
      const pay = deferred();
      const fetchMock = mockApi(
        boardRoutes({ 'POST /api/expenses/bills/bill-claude/pay': () => pay.promise }),
      );
      renderBoard();
      const sheet = await openPaySheet(user, 'Claude');
      const button = within(sheet).getByRole('button', { name: 'Mark paid' });

      await user.click(button);

      const pending = within(sheet).getByRole('button', { name: 'Marking paid…' });
      expect(pending).toBeDisabled();
      await user.click(pending);
      expect(requestsTo(fetchMock, 'POST /api/expenses/bills/bill-claude/pay')).toHaveLength(1);
      pay.resolve(
        jsonResponse(201, {
          ...CLAUDE,
          paid: {
            transactionId: 'tx',
            accountId: 'acc-usd',
            amountMinor: -10000,
            currency: 'USD',
            date: '2026-12-01',
          },
        }),
      );
      expect(await screen.findByText('Marked paid')).toBeInTheDocument();
      await waitFor(() => expect(requestsTo(fetchMock, URLS.checklist)).toHaveLength(2));
    });

    it.each([
      [409, 'already_paid', 'This bill is already marked paid.'],
      [503, 'rates_missing', 'Exchange rates aren’t loaded yet. Enter the amount yourself.'],
      [500, 'internal', 'Couldn’t mark it paid. Try again.'],
    ])(
      'keeps the sheet open and explains a %i %s under the button',
      async (status, code, message) => {
        const user = userEvent.setup();
        const fetchMock = mockApi(
          boardRoutes({ 'POST /api/expenses/bills/bill-claude/pay': jsonResponse(status, { error: code }) }),
        );
        renderBoard();
        const sheet = await openPaySheet(user, 'Claude');

        await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

        expect(await within(sheet).findByRole('alert')).toHaveTextContent(message);
        expect(screen.getByRole('dialog', { name: 'Claude' })).toBeInTheDocument();
        expect(within(sheet).getByRole('button', { name: 'Mark paid' })).toBeEnabled();
        expect(screen.queryByText('Marked paid')).not.toBeInTheDocument();
        await waitFor(() => expect(requestsTo(fetchMock, URLS.checklist)).toHaveLength(2));
      },
    );

    it('says to add an account first when there are none', async () => {
      const user = userEvent.setup();
      mockApi(boardRoutes({ [URLS.accounts]: jsonResponse(200, []) }));
      renderBoard();

      const sheet = await openPaySheet(user, 'Claude');

      expect(within(sheet).getByText('Add an account in Accounts first.')).toBeInTheDocument();
      expect(within(sheet).queryByRole('button', { name: 'Mark paid' })).not.toBeInTheDocument();
    });

    it('says the accounts are loading while they are on their way', async () => {
      const user = userEvent.setup();
      const accounts = deferred();
      mockApi(boardRoutes({ [URLS.accounts]: () => accounts.promise }));
      renderBoard();

      const sheet = await openPaySheet(user, 'Claude');

      expect(within(sheet).getByText('Loading your accounts…')).toBeInTheDocument();
      expect(within(sheet).queryByRole('button', { name: 'Mark paid' })).not.toBeInTheDocument();
      accounts.resolve(jsonResponse(200, [USD_ACCOUNT, AZN_ACCOUNT]));
      expect(await within(sheet).findByRole('textbox', { name: 'Amount in USD' })).toHaveValue(
        '100.00',
      );
    });

    it('offers Try again in the sheet when the accounts fail to load', async () => {
      const user = userEvent.setup();
      let serverUp = false;
      mockApi(
        boardRoutes({
          [URLS.accounts]: () =>
            serverUp
              ? jsonResponse(200, [USD_ACCOUNT, AZN_ACCOUNT])
              : jsonResponse(500, { error: 'internal' }),
        }),
      );
      renderBoard();

      const sheet = await openPaySheet(user, 'Claude');
      expect(await within(sheet).findByText('Couldn’t load your accounts.')).toBeInTheDocument();
      serverUp = true;
      await user.click(within(sheet).getByRole('button', { name: 'Try again' }));

      expect(await within(sheet).findByRole('combobox', { name: 'Paid from' })).toHaveValue(
        'acc-usd',
      );
    });
  });

  describe('unpaying', () => {
    it('unticks a paid bill and removes its payment', async () => {
      const user = userEvent.setup();
      const checklist = checklistServer();
      const fetchMock = mockApi(
        boardRoutes({
          [URLS.checklist]: checklist.route,
          [`DELETE /api/expenses/bills/bill-spotify/pay?month=${MONTH}`]: () => {
            checklist.set([CLAUDE, { ...SPOTIFY, paid: null }, RENT, INTERNET]);
            return jsonResponse(204);
          },
        }),
      );
      renderBoard();
      const spotify = await screen.findByRole('checkbox', { name: 'Spotify' });

      await user.click(spotify);

      expect(spotify).toHaveAttribute('aria-checked', 'false');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(
        requestsTo(fetchMock, `DELETE /api/expenses/bills/bill-spotify/pay?month=${MONTH}`),
      ).toHaveLength(1);
      expect(await screen.findByText('0 of 4 paid')).toBeInTheDocument();
      await waitFor(() => expect(requestsTo(fetchMock, URLS.checklist)).toHaveLength(2));
      expect(screen.getByRole('checkbox', { name: 'Spotify' })).toHaveAttribute(
        'aria-checked',
        'false',
      );
    });

    it('reloads the board, accounts, transactions, spending, net worth and the checklist after unpaying', async () => {
      const user = userEvent.setup();
      mockApi(
        boardRoutes({ [`DELETE /api/expenses/bills/bill-spotify/pay?month=${MONTH}`]: jsonResponse(204) }),
      );
      const { client } = renderBoard();
      const invalidate = vi.spyOn(client, 'invalidateQueries');

      await user.click(await screen.findByRole('checkbox', { name: 'Spotify' }));

      await waitFor(() =>
        expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual(
          expect.arrayContaining(MONEY_AND_CHECKLIST),
        ),
      );
    });

    it('ticks the row again and says so when undoing the payment fails', async () => {
      const user = userEvent.setup();
      mockApi(
        boardRoutes({
          [`DELETE /api/expenses/bills/bill-spotify/pay?month=${MONTH}`]: jsonResponse(500, {
            error: 'internal',
          }),
        }),
      );
      renderBoard();
      const spotify = await screen.findByRole('checkbox', { name: 'Spotify' });

      await user.click(spotify);

      expect(await screen.findByText('Couldn’t undo the payment. Try again.')).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByRole('checkbox', { name: 'Spotify' })).toHaveAttribute(
          'aria-checked',
          'true',
        ),
      );
    });
  });
});
