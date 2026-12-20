import type { MonthBillView } from '@magnetary/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lastAccountKey } from '../../../lib/storage';
import { deferred, jsonResponse, ME_FIXTURE, requestsTo, TOO_LARGE_AMOUNT } from '../../../test-utils';
import {
  AZN_ACCOUNT,
  BILLS,
  CLAUDE,
  INTERNET,
  monthBill,
  monthRoutes,
  monthServer,
  monthView,
  MONTH,
  NOW,
  previewOf,
  RENT,
  renderExpenses,
  SPOTIFY,
  URLS,
  USD_ACCOUNT,
} from '../monthFixtures';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function findBills(name = 'December bills') {
  return screen.findByRole('region', { name });
}

const PAID_SPOTIFY = SPOTIFY.paid!;

/** What paying or unpaying a bill reloads: it is money moving, the month's list changes, and so do the bill pages. */
const MONEY_AND_MONTH = [['home'], ['accounts'], ['transactions'], ['analytics'], ['bill'], ['bills-month', MONTH]];

async function openPaySheet(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('checkbox', { name }));
  return screen.findByRole('dialog', { name });
}

describe('MonthBillsTab', () => {
  it('shows this month’s bills with how many are paid', async () => {
    renderExpenses();

    const bills = await findBills();
    expect(within(bills).getByRole('heading', { name: 'December bills' })).toBeInTheDocument();
    expect(await within(bills).findByText('1 of 4 paid')).toBeInTheDocument();
    expect(
      within(bills)
        .getAllByRole('checkbox')
        .map((row) => row.getAttribute('aria-checked')),
    ).toEqual(['false', 'true', 'false', 'false']);
    expect(screen.getByRole('button', { name: 'Add a bill for December' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All bills' })).toHaveAttribute('href', '/expenses/bills');
    expect(screen.queryByText(/^Preview:/)).not.toBeInTheDocument();
  });

  // A row's description is its tag, then its one meta line: the detail (or Overdue) and the amount. jsdom has no layout, so
  // it joins those two without the space a browser puts between flex items.
  it('marks an unpaid bill past its due date as overdue in pomegranate', async () => {
    renderExpenses();

    const claude = await screen.findByRole('checkbox', { name: 'Claude' });
    expect(claude).toHaveAccessibleDescription('Overdue$100.00');
    expect(within(claude).getByText('Overdue')).toHaveClass('bg-pomegranate/10', 'text-pomegranate');
    expect(screen.getByRole('checkbox', { name: 'Rent' })).toHaveAccessibleDescription('Due Dec 15900.00 ₼');
  });

  it('shows the amount paid and the account it was paid from on a paid bill', async () => {
    renderExpenses();

    const spotify = await screen.findByRole('checkbox', { name: 'Spotify' });
    await waitFor(() => expect(spotify).toHaveAccessibleDescription('Paid from Kapital USD$7.50'));
  });

  it('lets a 60-character account name shrink, and keeps the bill name and the full text readable', async () => {
    const accountName = 'Kapital family household savings account'.padEnd(60, 'x');
    const account = { ...USD_ACCOUNT, name: accountName };
    renderExpenses(
      '/expenses/monthly-bills',
      monthRoutes({
        [URLS.allAccounts]: jsonResponse(200, [account, AZN_ACCOUNT]),
        [URLS.month()]: jsonResponse(200, monthView({ bills: [CLAUDE, SPOTIFY] })),
      }),
    );

    const spotify = await screen.findByRole('checkbox', { name: 'Spotify' });

    await waitFor(() => expect(spotify).toHaveAccessibleDescription(`Paid from ${accountName}$7.50`));
    const detail = within(spotify).getByText(`Paid from ${accountName}`);
    expect(detail).toHaveClass('truncate');
    expect(detail).toHaveClass('max-w-28', 'sm:max-w-44');
    expect(within(spotify).getByText('Spotify')).toHaveClass('truncate');
  });

  it('shows the payment date on a paid bill when its account is unknown', async () => {
    renderExpenses('/expenses/monthly-bills', monthRoutes({ [URLS.allAccounts]: jsonResponse(200, []) }));

    const spotify = await screen.findByRole('checkbox', { name: 'Spotify' });
    await waitFor(() => expect(spotify).toHaveAccessibleDescription('Paid Dec 3$7.50'));
  });

  it('says what to do when no bills are due this month, without a paid count', async () => {
    renderExpenses('/expenses/monthly-bills', monthRoutes({ [URLS.month()]: jsonResponse(200, monthView()) }));

    const bills = await findBills();
    expect(
      await within(bills).findByText(
        'No bills due in December. Add one for this month, or set up the ones you pay every month in All bills.',
      ),
    ).toBeInTheDocument();
    expect(within(bills).queryByText(/paid$/)).not.toBeInTheDocument();
  });

  it('marks the section busy while the month loads', async () => {
    const month = deferred();
    renderExpenses('/expenses/monthly-bills', monthRoutes({ [URLS.month()]: () => month.promise }));

    const bills = await findBills();
    expect(bills).toHaveAttribute('aria-busy', 'true');

    month.resolve(jsonResponse(200, monthView({ bills: BILLS })));

    expect(await within(bills).findByRole('checkbox', { name: 'Claude' })).toBeInTheDocument();
    expect(bills).not.toHaveAttribute('aria-busy');
  });

  it('shows a section error with Try again when the month fails', async () => {
    const user = userEvent.setup();
    let calls = 0;
    renderExpenses(
      '/expenses/monthly-bills',
      monthRoutes({
        [URLS.month()]: () =>
          ++calls === 1 ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, monthView({ bills: BILLS })),
      }),
    );

    const bills = await findBills();
    expect(await within(bills).findByText('Couldn’t load this month’s bills.')).toBeInTheDocument();

    await user.click(within(bills).getByRole('button', { name: 'Try again' }));

    expect(await within(bills).findByRole('checkbox', { name: 'Claude' })).toBeInTheDocument();
  });

  describe('other months', () => {
    const RENT_PREVIEW = previewOf(RENT, '2027-01-15');
    const CLAUDE_PREVIEW = previewOf(CLAUDE, '2027-01-01');
    const JANUARY = (bills: MonthBillView[]) =>
      jsonResponse(200, monthView({ month: '2027-01', state: 'future', bills }));

    it('steps to a future month, shows its bills as previews and says when they join', async () => {
      const user = userEvent.setup();
      const { router } = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({ [URLS.month('2027-01')]: JANUARY([CLAUDE_PREVIEW, RENT_PREVIEW]) }),
      );
      await screen.findByRole('checkbox', { name: 'Claude' });

      await user.click(screen.getByRole('button', { name: 'Next month' }));

      const bills = await findBills('January bills');
      expect(router.state.location.search).toBe('?month=2027-01');
      expect(screen.getByText('January 2027')).toBeInTheDocument();
      expect(screen.getByText('Next month')).toBeInTheDocument();
      expect(await within(bills).findByText('Preview: these bills join January when it starts.')).toBeInTheDocument();
      expect(within(bills).getByText('0 of 2 paid')).toBeInTheDocument();
      const claude = within(bills).getByRole('checkbox', { name: 'Claude' });
      expect(claude).toHaveAccessibleDescription('Preview Due Jan 1$100.00');
      expect(within(claude).queryByText('Overdue')).not.toBeInTheDocument();
    });

    it('pays a preview bill through its bill and month, then reloads the month', async () => {
      const user = userEvent.setup();
      const stored = {
        ...RENT_PREVIEW,
        id: 'row-rent-jan',
        preview: false,
        paid: { ...PAID_SPOTIFY, currency: 'AZN' as const },
      };
      const january = monthServer(monthView({ month: '2027-01', state: 'future', bills: [RENT_PREVIEW] }));
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills?month=2027-01',
        monthRoutes({
          [URLS.month('2027-01')]: january.route,
          'POST /api/expenses/months/2027-01/bills/bill-rent/pay': () => {
            january.set({ bills: [stored] });
            return jsonResponse(201, stored);
          },
        }),
      ).fetchMock;
      const sheet = await openPaySheet(user, 'Rent');

      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      expect(await screen.findByText('Marked paid')).toBeInTheDocument();
      expect(requestsTo(fetchMock, 'POST /api/expenses/months/2027-01/bills/bill-rent/pay')).toEqual([
        { accountId: 'acc-azn', amount: '900.00' },
      ]);
      await waitFor(() => expect(requestsTo(fetchMock, URLS.month('2027-01'))).toHaveLength(2));
      await waitFor(() => expect(screen.queryByText(/^Preview:/)).not.toBeInTheDocument());
      expect(screen.getByRole('checkbox', { name: 'Rent' })).toHaveAttribute('aria-checked', 'true');
    });

    it('shows a past month as history and says when nothing was listed', async () => {
      const user = userEvent.setup();
      const { router } = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({ [URLS.month('2026-11')]: jsonResponse(200, monthView({ month: '2026-11', state: 'past' })) }),
      );
      await screen.findByRole('checkbox', { name: 'Claude' });

      await user.click(screen.getByRole('button', { name: 'Previous month' }));

      const bills = await findBills('November bills');
      expect(router.state.location.search).toBe('?month=2026-11');
      expect(screen.getByText('Last month')).toBeInTheDocument();
      expect(await within(bills).findByText('No bills were listed for November.')).toBeInTheDocument();
      expect(within(bills).queryByText(/paid$/)).not.toBeInTheDocument();
      expect(screen.queryByText(/^Preview:/)).not.toBeInTheDocument();
    });

    it('shows a past month’s stored bills, paid and unpaid', async () => {
      const november = monthView({
        month: '2026-11',
        state: 'past',
        bills: [
          { ...SPOTIFY, dueDate: '2026-11-03', paid: { ...PAID_SPOTIFY, date: '2026-11-03' } },
          { ...CLAUDE, dueDate: '2026-11-01' },
        ],
      });
      renderExpenses(
        '/expenses/monthly-bills?month=2026-11',
        monthRoutes({ [URLS.month('2026-11')]: jsonResponse(200, november) }),
      );

      const bills = await findBills('November bills');
      expect(await within(bills).findByText('1 of 2 paid')).toBeInTheDocument();
      expect(within(bills).getByRole('checkbox', { name: 'Claude' })).toHaveAccessibleDescription('Overdue$100.00');
    });

    it('never shows the previous month’s bills while the next one loads', async () => {
      const user = userEvent.setup();
      const january = deferred();
      renderExpenses('/expenses/monthly-bills', monthRoutes({ [URLS.month('2027-01')]: () => january.promise }));
      await screen.findByRole('checkbox', { name: 'Claude' });

      await user.click(screen.getByRole('button', { name: 'Next month' }));

      const bills = await findBills('January bills');
      expect(bills).toHaveAttribute('aria-busy', 'true');
      expect(within(bills).queryByRole('checkbox')).not.toBeInTheDocument();
      expect(screen.queryByRole('checkbox', { name: 'Claude' })).not.toBeInTheDocument();

      january.resolve(JANUARY([RENT_PREVIEW]));

      expect(await within(bills).findByRole('checkbox', { name: 'Rent' })).toBeInTheDocument();
      expect(screen.queryByRole('checkbox', { name: 'Claude' })).not.toBeInTheDocument();
    });

    it('does not carry a Tap again question into another month’s row for the same bill', async () => {
      const user = userEvent.setup();
      renderExpenses(
        '/expenses/monthly-bills?month=2027-02',
        monthRoutes({
          [URLS.month('2027-01')]: JANUARY([RENT_PREVIEW]),
          [URLS.month('2027-02')]: jsonResponse(
            200,
            monthView({ month: '2027-02', state: 'future', bills: [previewOf(RENT, '2027-02-15')] }),
          ),
        }),
      );
      await screen.findByRole('button', { name: 'Remove Rent from February' });
      await user.click(screen.getByRole('button', { name: 'Previous month' }));
      await user.click(await screen.findByRole('button', { name: 'Remove Rent from January' }));
      expect(screen.getByRole('button', { name: 'Tap again to remove Rent' })).toBeInTheDocument();

      // February is cached, so its rows are drawn at once, in the place January's were.
      await user.click(screen.getByRole('button', { name: 'Next month' }));

      expect(await screen.findByRole('button', { name: 'Remove Rent from February' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Tap again to remove Rent' })).not.toBeInTheDocument();
    });
  });

  it('tags a one-off and an overdue bill, and truncates a 60-character name', async () => {
    const longName = 'Annual membership of the neighborhood swimming and sauna club';
    const oneOff = monthBill({ id: 'row-plumber', billId: null, name: 'Plumber', dueDate: '2026-12-20' });
    const long = monthBill({ id: 'row-long', billId: 'bill-long', name: longName.slice(0, 60), dueDate: '2026-12-25' });
    renderExpenses(
      '/expenses/monthly-bills',
      monthRoutes({ [URLS.month()]: jsonResponse(200, monthView({ bills: [CLAUDE, oneOff, long] })) }),
    );

    const plumber = await screen.findByRole('checkbox', { name: 'Plumber' });
    expect(plumber).toHaveAccessibleDescription('One-off Due Dec 20900.00 ₼');
    expect(screen.getByRole('checkbox', { name: 'Claude' })).toHaveAccessibleDescription('Overdue$100.00');
    const label = screen.getByText(longName.slice(0, 60));
    expect(label).toHaveClass('truncate');
    expect(screen.getByRole('checkbox', { name: longName.slice(0, 60) })).toHaveAccessibleDescription(
      'Due Dec 25900.00 ₼',
    );
  });

  describe('removing a bill', () => {
    const REMOVE_RENT = 'Remove Rent from December';
    const rentUrl = 'DELETE /api/expenses/month-bills/row-rent';
    const internetUrl = 'DELETE /api/expenses/month-bills/row-internet';

    it('removes a bill from the month with two taps', async () => {
      const user = userEvent.setup();
      const month = monthServer(monthView({ bills: BILLS }));
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          [URLS.month()]: month.route,
          [rentUrl]: () => {
            month.set({ bills: [CLAUDE, SPOTIFY, INTERNET] });
            return jsonResponse(204);
          },
        }),
      ).fetchMock;
      const button = await screen.findByRole('button', { name: REMOVE_RENT });

      await user.click(button);

      expect(button).toHaveAccessibleName('Tap again to remove Rent');
      expect(requestsTo(fetchMock, rentUrl)).toHaveLength(0);

      await user.click(button);

      expect(screen.queryByRole('checkbox', { name: 'Rent' })).not.toBeInTheDocument();
      expect(await screen.findByText('Removed from December')).toBeInTheDocument();
      expect(requestsTo(fetchMock, rentUrl)).toHaveLength(1);
      expect(await screen.findByText('1 of 3 paid')).toBeInTheDocument();
      await waitFor(() => expect(requestsTo(fetchMock, URLS.month())).toHaveLength(2));
    });

    it('goes to the next row’s checkbox', async () => {
      const user = userEvent.setup();
      renderExpenses('/expenses/monthly-bills', monthRoutes({ [rentUrl]: jsonResponse(204) }));
      const button = await screen.findByRole('button', { name: REMOVE_RENT });

      await user.click(button);
      await user.click(button);

      expect(screen.getByRole('checkbox', { name: 'Internet' })).toHaveFocus();
    });

    it('goes to the previous row’s checkbox for the last row', async () => {
      const user = userEvent.setup();
      renderExpenses('/expenses/monthly-bills', monthRoutes({ [internetUrl]: jsonResponse(204) }));
      const button = await screen.findByRole('button', { name: 'Remove Internet from December' });

      await user.click(button);
      await user.click(button);

      expect(screen.getByRole('checkbox', { name: 'Rent' })).toHaveFocus();
    });

    it('goes to Add a bill for December when no row is left', async () => {
      const user = userEvent.setup();
      renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          [URLS.month()]: jsonResponse(200, monthView({ bills: [RENT] })),
          [rentUrl]: jsonResponse(204),
        }),
      );
      const button = await screen.findByRole('button', { name: REMOVE_RENT });

      await user.click(button);
      await user.click(button);

      expect(screen.getByRole('button', { name: 'Add a bill for December' })).toHaveFocus();
    });

    it('drops the question after 3 seconds', async () => {
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW });
      const { fetchMock } = renderExpenses();
      const button = await vi.waitFor(() => screen.getByRole('button', { name: REMOVE_RENT }));

      act(() => button.click());
      expect(button).toHaveAccessibleName('Tap again to remove Rent');
      await act(() => vi.advanceTimersByTimeAsync(2999));
      expect(button).toHaveAccessibleName('Tap again to remove Rent');
      await act(() => vi.advanceTimersByTimeAsync(1));

      expect(button).toHaveAccessibleName(REMOVE_RENT);
      expect(requestsTo(fetchMock, rentUrl)).toHaveLength(0);
    });

    it('removes a preview bill through its bill and month', async () => {
      const user = userEvent.setup();
      const rentPreview = previewOf(RENT, '2027-01-15');
      const january = monthServer(monthView({ month: '2027-01', state: 'future', bills: [rentPreview] }));
      const url = 'DELETE /api/expenses/months/2027-01/bills/bill-rent';
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills?month=2027-01',
        monthRoutes({
          [URLS.month('2027-01')]: january.route,
          [url]: () => {
            january.set({ state: 'future', bills: [] });
            return jsonResponse(204);
          },
        }),
      ).fetchMock;
      const button = await screen.findByRole('button', { name: 'Remove Rent from January' });

      await user.click(button);
      await user.click(button);

      expect(await screen.findByText('Removed from January')).toBeInTheDocument();
      expect(requestsTo(fetchMock, url)).toHaveLength(1);
      expect(screen.queryByRole('checkbox', { name: 'Rent' })).not.toBeInTheDocument();
      // A preview that was acted on reloads the month, which the server has now stored.
      await waitFor(() => expect(requestsTo(fetchMock, URLS.month('2027-01'))).toHaveLength(2));
    });

    it('offers no remove on a paid bill', async () => {
      renderExpenses();

      await screen.findByRole('checkbox', { name: 'Spotify' });

      expect(screen.queryByRole('button', { name: /^Remove Spotify/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Remove Claude from December' })).toBeInTheDocument();
    });

    it('says to mark the bill unpaid first when it turns out to be paid, and puts the row back', async () => {
      const user = userEvent.setup();
      renderExpenses('/expenses/monthly-bills', monthRoutes({ [rentUrl]: jsonResponse(409, { error: 'bill_paid' }) }));
      const button = await screen.findByRole('button', { name: REMOVE_RENT });

      await user.click(button);
      await user.click(button);

      expect(await screen.findByText('That bill is paid. Mark it unpaid first.')).toBeInTheDocument();
      expect(screen.queryByText('Couldn’t remove the bill. Try again.')).not.toBeInTheDocument();
      expect(await screen.findByRole('checkbox', { name: 'Rent' })).toBeInTheDocument();
    });

    it('keeps the month from reloading under a removal that is still waiting, after an unpay', async () => {
      const user = userEvent.setup();
      const removal = deferred();
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          [rentUrl]: () => removal.promise,
          'DELETE /api/expenses/month-bills/row-spotify/pay': jsonResponse(204),
        }),
      ).fetchMock;
      await user.click(await screen.findByRole('button', { name: REMOVE_RENT }));
      await user.click(screen.getByRole('button', { name: 'Tap again to remove Rent' }));

      await user.click(screen.getByRole('checkbox', { name: 'Spotify' }));

      // The month's saves go one after another: the unpay is sent once the removal is answered.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(requestsTo(fetchMock, 'DELETE /api/expenses/month-bills/row-spotify/pay')).toHaveLength(0);
      expect(requestsTo(fetchMock, URLS.month())).toHaveLength(1);
      expect(screen.queryByRole('checkbox', { name: 'Rent' })).not.toBeInTheDocument();

      removal.resolve(jsonResponse(204));

      await waitFor(() =>
        expect(requestsTo(fetchMock, 'DELETE /api/expenses/month-bills/row-spotify/pay')).toHaveLength(1),
      );
      await waitFor(() => expect(requestsTo(fetchMock, URLS.month())).toHaveLength(2));
    });

    it('keeps the month from reloading under a removal that is still waiting, after a payment', async () => {
      const user = userEvent.setup();
      const removal = deferred();
      const payUrl = 'POST /api/expenses/month-bills/row-claude/pay';
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          [rentUrl]: () => removal.promise,
          [payUrl]: jsonResponse(201, { ...CLAUDE, paid: PAID_SPOTIFY }),
        }),
      ).fetchMock;
      await user.click(await screen.findByRole('button', { name: REMOVE_RENT }));
      await user.click(screen.getByRole('button', { name: 'Tap again to remove Rent' }));
      const sheet = await openPaySheet(user, 'Claude');

      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      // The month's saves go one after another: the payment is sent once the removal is answered.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(requestsTo(fetchMock, payUrl)).toHaveLength(0);
      expect(requestsTo(fetchMock, URLS.month())).toHaveLength(1);

      removal.resolve(jsonResponse(204));

      expect(await screen.findByText('Marked paid')).toBeInTheDocument();
      await waitFor(() => expect(requestsTo(fetchMock, URLS.month())).toHaveLength(2));
    });

    it('puts the row back and says so when removing fails', async () => {
      const user = userEvent.setup();
      renderExpenses('/expenses/monthly-bills', monthRoutes({ [rentUrl]: jsonResponse(500, { error: 'internal' }) }));
      const button = await screen.findByRole('button', { name: REMOVE_RENT });

      await user.click(button);
      await user.click(button);

      expect(await screen.findByText('Couldn’t remove the bill. Try again.')).toBeInTheDocument();
      expect(await screen.findByRole('checkbox', { name: 'Rent' })).toBeInTheDocument();
      expect(screen.getAllByRole('checkbox')).toHaveLength(4);
    });

    it('puts back only the bill whose removal failed, and says so after the row has gone', async () => {
      const user = userEvent.setup();
      const rent = deferred();
      const internet = deferred();
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          [rentUrl]: () => rent.promise,
          'DELETE /api/expenses/month-bills/row-internet': () => internet.promise,
        }),
      ).fetchMock;
      await user.click(await screen.findByRole('button', { name: REMOVE_RENT }));
      await user.click(screen.getByRole('button', { name: 'Tap again to remove Rent' }));
      await user.click(screen.getByRole('button', { name: 'Remove Internet from December' }));
      await user.click(screen.getByRole('button', { name: 'Tap again to remove Internet' }));
      expect(screen.queryByRole('checkbox', { name: 'Rent' })).not.toBeInTheDocument();
      expect(screen.queryByRole('checkbox', { name: 'Internet' })).not.toBeInTheDocument();

      rent.resolve(jsonResponse(500, { error: 'internal' }));

      expect(await screen.findByText('Couldn’t remove the bill. Try again.')).toBeInTheDocument();
      expect(await screen.findByRole('checkbox', { name: 'Rent' })).toBeInTheDocument();
      expect(screen.queryByRole('checkbox', { name: 'Internet' })).not.toBeInTheDocument();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(requestsTo(fetchMock, URLS.month())).toHaveLength(1);

      internet.resolve(jsonResponse(204));
      await waitFor(() => expect(requestsTo(fetchMock, URLS.month())).toHaveLength(2));
    });

    it('counts a bill that is already gone as removed and reloads the month', async () => {
      const user = userEvent.setup();
      const month = monthServer(monthView({ bills: BILLS }));
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          [URLS.month()]: month.route,
          [rentUrl]: () => {
            month.set({ bills: [CLAUDE, SPOTIFY, INTERNET] });
            return jsonResponse(404, { error: 'not_found' });
          },
        }),
      ).fetchMock;
      const button = await screen.findByRole('button', { name: REMOVE_RENT });

      await user.click(button);
      await user.click(button);

      expect(await screen.findByText('Removed from December')).toBeInTheDocument();
      expect(screen.queryByRole('checkbox', { name: 'Rent' })).not.toBeInTheDocument();
      await waitFor(() => expect(requestsTo(fetchMock, URLS.month())).toHaveLength(2));
    });
  });

  describe('adding a one-off bill', () => {
    it('opens the sheet for the month shown', async () => {
      const user = userEvent.setup();
      renderExpenses('/expenses/monthly-bills', monthRoutes({ [URLS.categories]: jsonResponse(200, []) }));

      await user.click(await screen.findByRole('button', { name: 'Add a bill for December' }));

      expect(await screen.findByRole('dialog', { name: 'Add a bill for December' })).toBeInTheDocument();
    });
  });

  describe('the month note', () => {
    const NOTE_URL = 'PUT /api/expenses/months/2026-12/note';

    it('shows the month’s note and saves an edit under Write', async () => {
      const user = userEvent.setup();
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          [URLS.month()]: jsonResponse(200, monthView({ bills: BILLS, note: 'Pay the **landlord** first' })),
          [NOTE_URL]: jsonResponse(204),
        }),
      ).fetchMock;
      const note = await screen.findByRole('region', { name: 'Note' });
      expect((await within(note).findByText('landlord')).tagName).toBe('STRONG');
      expect(screen.queryByRole('textbox', { name: 'Note' })).not.toBeInTheDocument();

      await user.click(within(note).getByRole('tab', { name: 'Write' }));
      const field = screen.getByRole('textbox', { name: 'Note' });
      expect(field).toHaveValue('Pay the **landlord** first');
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW });
      fireEvent.change(field, { target: { value: 'Pay the landlord on the 15th' } });
      await vi.advanceTimersByTimeAsync(600);

      expect(requestsTo(fetchMock, NOTE_URL)).toEqual([{ body: 'Pay the landlord on the 15th' }]);
    });

    it('saves a waiting note to its own month when the owner moves to another month', async () => {
      const user = userEvent.setup();
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          [URLS.month('2027-01')]: jsonResponse(200, monthView({ month: '2027-01', state: 'future' })),
          [NOTE_URL]: jsonResponse(204),
        }),
      ).fetchMock;
      fireEvent.change(await screen.findByRole('textbox', { name: 'Note' }), { target: { value: 'Call back' } });

      await user.click(screen.getByRole('button', { name: 'Next month' }));

      await waitFor(() => expect(requestsTo(fetchMock, NOTE_URL)).toEqual([{ body: 'Call back' }]));
      expect(requestsTo(fetchMock, 'PUT /api/expenses/months/2027-01/note')).toHaveLength(0);
    });

    it('sends a waiting note with keepalive when the page is left, and an ordinary save without it', async () => {
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({ [NOTE_URL]: jsonResponse(204) }),
      ).fetchMock;
      const field = await screen.findByRole('textbox', { name: 'Note' });
      const puts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT').map(([, init]) => init);

      fireEvent.change(field, { target: { value: 'Call back' } });
      fireEvent(window, new Event('pagehide'));
      await waitFor(() => expect(puts()).toHaveLength(1));
      expect(puts()[0]).toMatchObject({ keepalive: true });

      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW });
      fireEvent.change(field, { target: { value: 'Call back later' } });
      await vi.advanceTimersByTimeAsync(600);
      expect(puts()).toHaveLength(2);
      expect(puts()[1]).not.toHaveProperty('keepalive');
    });

    it('starts empty with a placeholder, and says so when saving fails', async () => {
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({ [NOTE_URL]: jsonResponse(500, { error: 'internal' }) }),
      ).fetchMock;
      const field = await screen.findByRole('textbox', { name: 'Note' });
      expect(field).toHaveAttribute('placeholder', 'Anything to remember this month');
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW });

      fireEvent.change(field, { target: { value: 'Ask about the late fee' } });
      await vi.advanceTimersByTimeAsync(600);

      expect(requestsTo(fetchMock, NOTE_URL)).toHaveLength(1);
      await act(() => vi.advanceTimersByTimeAsync(10));
      expect(screen.getByText('Couldn’t save the note. Try again.')).toBeInTheDocument();
    });

    it('keeps each month’s own note', async () => {
      const user = userEvent.setup();
      renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          [URLS.month('2026-11')]: jsonResponse(
            200,
            monthView({ month: '2026-11', state: 'past', note: 'Moved flat' }),
          ),
        }),
      );
      await screen.findByRole('textbox', { name: 'Note' });

      await user.click(screen.getByRole('button', { name: 'Previous month' }));

      expect(await screen.findByText('Moved flat')).toBeInTheDocument();
      expect(screen.queryByRole('textbox', { name: 'Note' })).not.toBeInTheDocument();
    });
  });

  describe('paying', () => {
    const rentPay = 'POST /api/expenses/month-bills/row-rent/pay';

    it('opens the pay sheet with the USD account and the bill amount when the currencies match', async () => {
      const user = userEvent.setup();
      renderExpenses('/expenses/monthly-bills', monthRoutes({ [URLS.accounts]: jsonResponse(200, [USD_ACCOUNT]) }));

      const sheet = await openPaySheet(user, 'Claude');

      expect(within(sheet).getByRole('combobox', { name: 'Paid from' })).toHaveValue('acc-usd');
      expect(within(sheet).getByRole('textbox', { name: 'Amount in USD' })).toHaveValue('100.00');
      expect(screen.getByRole('checkbox', { name: 'Claude' })).toHaveAttribute('aria-checked', 'false');
    });

    it('names each account with its currency unless the name already says it', async () => {
      const user = userEvent.setup();
      const cash = { ...AZN_ACCOUNT, id: 'acc-cash', name: 'Cash', type: 'cash' as const };
      renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({ [URLS.accounts]: jsonResponse(200, [USD_ACCOUNT, AZN_ACCOUNT, cash]) }),
      );

      const sheet = await openPaySheet(user, 'Claude');

      expect(
        within(sheet)
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(['Kapital USD', 'Kapital AZN', 'Cash (AZN)']);
    });

    it('prefills the bill’s own account', async () => {
      const user = userEvent.setup();
      renderExpenses();

      const sheet = await openPaySheet(user, 'Rent');

      expect(within(sheet).getByRole('combobox', { name: 'Paid from' })).toHaveValue('acc-azn');
      expect(within(sheet).getByRole('textbox', { name: 'Amount in AZN' })).toHaveValue('900.00');
    });

    it('prefills the last used account when the bill has none, and leaves the amount to convert', async () => {
      const user = userEvent.setup();
      window.localStorage.setItem(lastAccountKey(ME_FIXTURE.user.id), 'acc-azn');
      renderExpenses();

      const sheet = await openPaySheet(user, 'Claude');

      expect(within(sheet).getByRole('combobox', { name: 'Paid from' })).toHaveValue('acc-azn');
      const amount = within(sheet).getByRole('textbox', { name: 'Amount in AZN' });
      expect(amount).toHaveValue('');
      // Claude is due in this month, so its expense is dated today and converted at today's rate.
      expect(amount).toHaveAttribute('placeholder', 'Converted at today’s rate');
    });

    it('says a bill of a month that has ended is converted at the rate of its due day', async () => {
      const user = userEvent.setup();
      const november = monthView({ month: '2026-11', state: 'past', bills: [{ ...CLAUDE, dueDate: '2026-11-01' }] });
      renderExpenses(
        '/expenses/monthly-bills?month=2026-11',
        monthRoutes({ [URLS.month('2026-11')]: jsonResponse(200, november) }),
      );

      const sheet = await openPaySheet(user, 'Claude');
      await user.selectOptions(within(sheet).getByRole('combobox', { name: 'Paid from' }), 'acc-azn');

      expect(within(sheet).getByRole('textbox', { name: 'Amount in AZN' })).toHaveAttribute(
        'placeholder',
        'Converted at the rate on Nov 1',
      );
    });

    it('refills the amount when an account in the bill currency is picked', async () => {
      const user = userEvent.setup();
      window.localStorage.setItem(lastAccountKey(ME_FIXTURE.user.id), 'acc-azn');
      renderExpenses();
      const sheet = await openPaySheet(user, 'Claude');

      await user.selectOptions(within(sheet).getByRole('combobox', { name: 'Paid from' }), 'acc-usd');

      expect(within(sheet).getByRole('textbox', { name: 'Amount in USD' })).toHaveValue('100.00');
    });

    it('marks a bill paid, ticks the row, remembers the account and says Marked paid', async () => {
      const user = userEvent.setup();
      const month = monthServer(monthView({ bills: BILLS }));
      const paidClaude = { ...CLAUDE, paid: { ...PAID_SPOTIFY, transactionId: 'tx-claude', date: '2026-12-01' } };
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          [URLS.month()]: month.route,
          'POST /api/expenses/month-bills/row-claude/pay': () => {
            month.set({ bills: [paidClaude, SPOTIFY, RENT, INTERNET] });
            return jsonResponse(201, paidClaude);
          },
        }),
      ).fetchMock;
      const sheet = await openPaySheet(user, 'Claude');

      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      expect(await screen.findByText('Marked paid')).toBeInTheDocument();
      expect(requestsTo(fetchMock, 'POST /api/expenses/month-bills/row-claude/pay')).toEqual([
        { accountId: 'acc-usd', amount: '100.00' },
      ]);
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(screen.getByRole('checkbox', { name: 'Claude' })).toHaveAttribute('aria-checked', 'true');
      expect(window.localStorage.getItem(lastAccountKey(ME_FIXTURE.user.id))).toBe('acc-usd');
      expect(await screen.findByText('2 of 4 paid')).toBeInTheDocument();
      await waitFor(() => expect(requestsTo(fetchMock, URLS.month())).toHaveLength(2));
    });

    it('reloads Home, accounts, transactions, analytics, the bill pages and the month after paying', async () => {
      const user = userEvent.setup();
      const { client } = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          'POST /api/expenses/month-bills/row-claude/pay': jsonResponse(201, { ...CLAUDE, paid: PAID_SPOTIFY }),
        }),
      );
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      const sheet = await openPaySheet(user, 'Claude');

      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      await screen.findByText('Marked paid');
      expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual(
        expect.arrayContaining(MONEY_AND_MONTH),
      );
    });

    it('sends a typed amount with a comma as a decimal amount', async () => {
      const user = userEvent.setup();
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          [rentPay]: jsonResponse(201, {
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
      ).fetchMock;
      const sheet = await openPaySheet(user, 'Rent');
      const amount = within(sheet).getByRole('textbox', { name: 'Amount in AZN' });

      await user.clear(amount);
      await user.type(amount, '910,5');
      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      expect(await screen.findByText('Marked paid')).toBeInTheDocument();
      expect(requestsTo(fetchMock, rentPay)).toEqual([{ accountId: 'acc-azn', amount: '910.50' }]);
      await waitFor(() => expect(requestsTo(fetchMock, URLS.month())).toHaveLength(2));
    });

    it('leaves the amount out so the server converts it when the currencies differ', async () => {
      const user = userEvent.setup();
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          'POST /api/expenses/month-bills/row-internet/pay': jsonResponse(201, {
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
      ).fetchMock;
      const sheet = await openPaySheet(user, 'Internet');
      const amount = within(sheet).getByRole('textbox', { name: 'Amount in USD' });
      expect(amount).toHaveValue('');
      expect(amount).toHaveAttribute('placeholder', 'Converted at today’s rate');

      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      expect(await screen.findByText('Marked paid')).toBeInTheDocument();
      const [body] = requestsTo(fetchMock, 'POST /api/expenses/month-bills/row-internet/pay');
      expect(body).toEqual({ accountId: 'acc-usd' });
      expect(body).not.toHaveProperty('amount');
      await waitFor(() => expect(requestsTo(fetchMock, URLS.month())).toHaveLength(2));
    });

    it('does not send an amount with more than 2 decimals', async () => {
      const user = userEvent.setup();
      const fetchMock = renderExpenses().fetchMock;
      const sheet = await openPaySheet(user, 'Claude');
      const amount = within(sheet).getByRole('textbox', { name: 'Amount in USD' });

      await user.clear(amount);
      await user.type(amount, '1.234');
      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      expect(within(sheet).getByText('Enter an amount like 12.50.')).toBeInTheDocument();
      expect(amount).toHaveAttribute('aria-invalid', 'true');
      expect(amount).toHaveAccessibleDescription('Enter an amount like 12.50.');
      expect(requestsTo(fetchMock, 'POST /api/expenses/month-bills/row-claude/pay')).toHaveLength(0);
    });

    it('shows the inline message for a pasted amount too large to store, instead of crashing', async () => {
      const user = userEvent.setup();
      const fetchMock = renderExpenses().fetchMock;
      const sheet = await openPaySheet(user, 'Claude');
      const amount = within(sheet).getByRole('textbox', { name: 'Amount in USD' });
      await user.clear(amount);
      await user.paste(TOO_LARGE_AMOUNT);

      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      expect(amount).toHaveAccessibleDescription('Enter an amount like 12.50.');
      expect(requestsTo(fetchMock, 'POST /api/expenses/month-bills/row-claude/pay')).toHaveLength(0);
    });

    it('sends one payment when Mark paid is tapped twice in the same tick', async () => {
      const user = userEvent.setup();
      const pay = deferred();
      const url = 'POST /api/expenses/month-bills/row-claude/pay';
      const fetchMock = renderExpenses('/expenses/monthly-bills', monthRoutes({ [url]: () => pay.promise })).fetchMock;
      const sheet = await openPaySheet(user, 'Claude');
      const button = within(sheet).getByRole('button', { name: 'Mark paid' });

      fireEvent.click(button);
      fireEvent.click(button);

      await waitFor(() => expect(requestsTo(fetchMock, url)).toHaveLength(1));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(requestsTo(fetchMock, url)).toHaveLength(1);
      pay.resolve(jsonResponse(201, { ...CLAUDE, paid: PAID_SPOTIFY }));
      expect(await screen.findByText('Marked paid')).toBeInTheDocument();
      expect(screen.queryByText('This bill is already marked paid.')).not.toBeInTheDocument();
    });

    it('keeps Mark paid from sending twice while a payment is on its way', async () => {
      const user = userEvent.setup();
      const pay = deferred();
      const url = 'POST /api/expenses/month-bills/row-claude/pay';
      const fetchMock = renderExpenses('/expenses/monthly-bills', monthRoutes({ [url]: () => pay.promise })).fetchMock;
      const sheet = await openPaySheet(user, 'Claude');

      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      const pending = within(sheet).getByRole('button', { name: 'Marking paid…' });
      expect(pending).toBeDisabled();
      await user.click(pending);
      expect(requestsTo(fetchMock, url)).toHaveLength(1);
      pay.resolve(jsonResponse(201, { ...CLAUDE, paid: PAID_SPOTIFY }));
      expect(await screen.findByText('Marked paid')).toBeInTheDocument();
      await waitFor(() => expect(requestsTo(fetchMock, URLS.month())).toHaveLength(2));
    });

    it.each([
      [409, 'already_paid', 'This bill is already marked paid.'],
      [503, 'rates_missing', 'Exchange rates aren’t loaded yet. Enter the amount yourself.'],
      [404, 'not_found', 'This bill isn’t on this month’s list any more.'],
      [409, 'account_archived', 'That account is archived. Pick another.'],
      [500, 'internal', 'Couldn’t mark it paid. Try again.'],
    ])('keeps the sheet open and explains a %i %s under the button', async (status, code, message) => {
      const user = userEvent.setup();
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({ 'POST /api/expenses/month-bills/row-claude/pay': jsonResponse(status, { error: code }) }),
      ).fetchMock;
      const sheet = await openPaySheet(user, 'Claude');

      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      expect(await within(sheet).findByRole('alert')).toHaveTextContent(message);
      expect(screen.getByRole('dialog', { name: 'Claude' })).toBeInTheDocument();
      expect(within(sheet).getByRole('button', { name: 'Mark paid' })).toBeEnabled();
      expect(screen.queryByText('Marked paid')).not.toBeInTheDocument();
      await waitFor(() => expect(requestsTo(fetchMock, URLS.month())).toHaveLength(2));
    });

    it('shows Varies on a bill without an amount and asks for the amount paid before sending', async () => {
      const user = userEvent.setup();
      const power = monthBill({ id: 'row-power', billId: 'bill-power', name: 'Electricity', amountMinor: null });
      const url = 'POST /api/expenses/month-bills/row-power/pay';
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          [URLS.month()]: jsonResponse(200, monthView({ bills: [...BILLS, power] })),
          [url]: jsonResponse(201, { ...power, paid: { ...PAID_SPOTIFY, amountMinor: -3140 } }),
        }),
      ).fetchMock;
      expect(await screen.findByRole('checkbox', { name: 'Electricity' })).toHaveAccessibleDescription(/Varies/);

      const sheet = await openPaySheet(user, 'Electricity');
      expect(within(sheet).getByText(/The amount varies/)).toBeInTheDocument();
      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));
      expect(within(sheet).getByText('Enter the amount paid.')).toBeInTheDocument();
      expect(requestsTo(fetchMock, url)).toHaveLength(0);

      await user.type(within(sheet).getByRole('textbox', { name: 'Amount in AZN' }), '31.40');
      await user.click(within(sheet).getByRole('button', { name: 'Mark paid' }));

      expect(await screen.findByText('Marked paid')).toBeInTheDocument();
      expect(requestsTo(fetchMock, url)).toEqual([{ accountId: 'acc-azn', amount: '31.40' }]);
    });

    it('says to add an account first when there are none', async () => {
      const user = userEvent.setup();
      renderExpenses('/expenses/monthly-bills', monthRoutes({ [URLS.accounts]: jsonResponse(200, []) }));

      const sheet = await openPaySheet(user, 'Claude');

      expect(within(sheet).getByText('Add an account in Accounts first.')).toBeInTheDocument();
      expect(within(sheet).queryByRole('button', { name: 'Mark paid' })).not.toBeInTheDocument();
    });

    it('says the accounts are loading while they are on their way', async () => {
      const user = userEvent.setup();
      const accounts = deferred();
      renderExpenses('/expenses/monthly-bills', monthRoutes({ [URLS.accounts]: () => accounts.promise }));

      const sheet = await openPaySheet(user, 'Claude');

      expect(within(sheet).getByText('Loading your accounts…')).toBeInTheDocument();
      expect(within(sheet).queryByRole('button', { name: 'Mark paid' })).not.toBeInTheDocument();
      accounts.resolve(jsonResponse(200, [USD_ACCOUNT, AZN_ACCOUNT]));
      expect(await within(sheet).findByRole('textbox', { name: 'Amount in USD' })).toHaveValue('100.00');
    });

    it('offers Try again in the sheet when the accounts fail to load', async () => {
      const user = userEvent.setup();
      let serverUp = false;
      renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          [URLS.accounts]: () =>
            serverUp ? jsonResponse(200, [USD_ACCOUNT, AZN_ACCOUNT]) : jsonResponse(500, { error: 'internal' }),
        }),
      );

      const sheet = await openPaySheet(user, 'Claude');
      expect(await within(sheet).findByText('Couldn’t load your accounts.')).toBeInTheDocument();
      serverUp = true;
      await user.click(within(sheet).getByRole('button', { name: 'Try again' }));

      expect(await within(sheet).findByRole('combobox', { name: 'Paid from' })).toHaveValue('acc-usd');
    });
  });

  describe('unpaying', () => {
    const spotifyUrl = 'DELETE /api/expenses/month-bills/row-spotify/pay';

    it('unticks a paid bill and removes its payment, saying Marked unpaid', async () => {
      const user = userEvent.setup();
      const month = monthServer(monthView({ bills: BILLS }));
      const fetchMock = renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({
          [URLS.month()]: month.route,
          [spotifyUrl]: () => {
            month.set({ bills: [CLAUDE, { ...SPOTIFY, paid: null }, RENT, INTERNET] });
            return jsonResponse(204);
          },
        }),
      ).fetchMock;
      const spotify = await screen.findByRole('checkbox', { name: 'Spotify' });

      await user.click(spotify);

      expect(spotify).toHaveAttribute('aria-checked', 'false');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(requestsTo(fetchMock, spotifyUrl)).toHaveLength(1);
      expect(await screen.findByText('0 of 4 paid')).toBeInTheDocument();
      expect(await screen.findByText('Marked unpaid')).toBeInTheDocument();
      await waitFor(() => expect(requestsTo(fetchMock, URLS.month())).toHaveLength(2));
      expect(screen.getByRole('checkbox', { name: 'Spotify' })).toHaveAttribute('aria-checked', 'false');
    });

    it('reloads Home, accounts, transactions, analytics, the bill pages and the month after unpaying', async () => {
      const user = userEvent.setup();
      const { client } = renderExpenses('/expenses/monthly-bills', monthRoutes({ [spotifyUrl]: jsonResponse(204) }));
      const invalidate = vi.spyOn(client, 'invalidateQueries');

      await user.click(await screen.findByRole('checkbox', { name: 'Spotify' }));

      await waitFor(() =>
        expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual(
          expect.arrayContaining(MONEY_AND_MONTH),
        ),
      );
    });

    it('ticks the row again and says so when undoing the payment fails', async () => {
      const user = userEvent.setup();
      renderExpenses(
        '/expenses/monthly-bills',
        monthRoutes({ [spotifyUrl]: jsonResponse(500, { error: 'internal' }) }),
      );
      const spotify = await screen.findByRole('checkbox', { name: 'Spotify' });

      await user.click(spotify);

      expect(await screen.findByText('Couldn’t undo the payment. Try again.')).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByRole('checkbox', { name: 'Spotify' })).toHaveAttribute('aria-checked', 'true'),
      );
      expect(screen.queryByText('Marked unpaid')).not.toBeInTheDocument();
    });

    describe('when several ticks overlap', () => {
      const PAID_RENT = monthBill({
        paid: { ...PAID_SPOTIFY, transactionId: 'tx-rent', accountId: 'acc-azn', currency: 'AZN' },
      });
      const rentUnpay = 'DELETE /api/expenses/month-bills/row-rent/pay';

      it('puts back only the bill whose undo failed and reloads the month once the last undo is over', async () => {
        const user = userEvent.setup();
        const saves = [deferred(), deferred()];
        const month = monthServer(monthView({ bills: [CLAUDE, SPOTIFY, PAID_RENT] }));
        const fetchMock = renderExpenses(
          '/expenses/monthly-bills',
          monthRoutes({
            [URLS.month()]: month.route,
            [spotifyUrl]: () => saves[0]!.promise,
            [rentUnpay]: () => saves[1]!.promise,
          }),
        ).fetchMock;
        await user.click(await screen.findByRole('checkbox', { name: 'Spotify' }));
        await user.click(screen.getByRole('checkbox', { name: 'Rent' }));

        saves[0]!.resolve(jsonResponse(500, { error: 'internal' }));

        expect(await screen.findByText('Couldn’t undo the payment. Try again.')).toBeInTheDocument();
        await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Spotify' })).toBeChecked());
        expect(screen.getByRole('checkbox', { name: 'Rent' })).not.toBeChecked();
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(requestsTo(fetchMock, URLS.month())).toHaveLength(1);

        month.set({ bills: [CLAUDE, SPOTIFY, { ...PAID_RENT, paid: null }] });
        saves[1]!.resolve(jsonResponse(204));
        await waitFor(() => expect(requestsTo(fetchMock, URLS.month())).toHaveLength(2));
        expect(screen.getByRole('checkbox', { name: 'Rent' })).not.toBeChecked();
        expect(screen.getByRole('checkbox', { name: 'Spotify' })).toBeChecked();
      });

      it('restores the row when the undo fails after the page was left', async () => {
        const user = userEvent.setup();
        const save = deferred();
        const { unmount, client } = renderExpenses(
          '/expenses/monthly-bills',
          monthRoutes({ [spotifyUrl]: () => save.promise }),
        );
        await user.click(await screen.findByRole('checkbox', { name: 'Spotify' }));

        unmount();
        save.resolve(jsonResponse(500, { error: 'internal' }));

        await waitFor(() =>
          expect(
            client
              .getQueryData<{ bills: MonthBillView[] }>(['bills-month', MONTH])
              ?.bills.find((bill) => bill.id === 'row-spotify')?.paid,
          ).toEqual(PAID_SPOTIFY),
        );
      });
    });
  });
});
