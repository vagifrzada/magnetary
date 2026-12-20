import type { BillDetailView, BillView } from '@magnetary/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred, jsonResponse, mockApi, requestsTo, type Route } from '../../../test-utils';
import {
  billsRoutes,
  CLAUDE_BILL,
  detailOf,
  detailServer,
  GYM_BILL,
  INSURANCE_BILL,
  location,
  OLD_BILL,
  PAID_DECEMBER,
  PAID_NOVEMBER,
  renderBills,
  URLS,
} from '../billFixtures';
import { NOW } from '../monthFixtures';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type User = ReturnType<typeof userEvent.setup>;

const OFFLINE = 'You’re offline. Try again when you’re back online.';
const FAILURES: [string, Route, string][] = [
  ['500', jsonResponse(500, { error: 'internal' }), 'Couldn’t save. Try again.'],
  ['a network failure', new Error('offline'), OFFLINE],
  [
    '503 rates_missing',
    jsonResponse(503, { error: 'rates_missing' }),
    'Exchange rates aren’t loaded yet. Try again in a minute.',
  ],
];

const open = (bill: BillView = CLAUDE_BILL) => renderBills(`/expenses/bills/${bill.id}`);

/** The bill's page route, answering with what the test last set, as the server would. */
function pageOf(bill: BillView, payments: BillDetailView['payments'] = []) {
  const detail = detailServer(detailOf(bill, payments));
  return { detail, routes: billsRoutes({ [URLS.bill(bill.id)]: detail.route }) };
}

describe('BillPage', () => {
  it('shows the bill’s details and every month it was paid, newest first', async () => {
    mockApi(pageOf({ ...CLAUDE_BILL, accountId: 'acc-usd' }, [PAID_DECEMBER, PAID_NOVEMBER]).routes);
    open();

    expect(await screen.findByRole('heading', { level: 1, name: 'Claude' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bills' })).toHaveAttribute('href', '/expenses/bills');
    const details = screen.getByRole('region', { name: 'Details' });
    const amount = within(details).getByText('$100.00');
    expect(amount).toHaveClass('num', 'text-[34px]', 'font-extrabold');
    expect(within(details).getByText('Monthly on the 1st')).toBeInTheDocument();
    expect(await within(details).findByText('Subscriptions')).toBeInTheDocument();
    expect(await within(details).findByText('Paid from Kapital USD')).toBeInTheDocument();

    const toggle = screen.getByRole('switch', { name: 'Fills monthly bills' });
    expect(toggle).toBeChecked();
    expect(toggle).toHaveAccessibleDescription('Joins each month it’s due in.');

    const paid = screen.getByRole('region', { name: 'Paid' });
    const rows = within(paid).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText('December 2026')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Dec 1 from Kapital USD')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('$100.00')).toHaveClass('num');
    expect(within(rows[1]!).getByText('November 2026')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Nov 3 from Pocket cash')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('95.00 ₼')).toBeInTheDocument();
  });

  it('shows an archived account’s name, in the default account and in a payment', async () => {
    mockApi(pageOf({ ...CLAUDE_BILL, accountId: 'acc-old' }, [{ ...PAID_DECEMBER, accountId: 'acc-old' }]).routes);
    open();

    expect(await screen.findByText('Paid from Closed wallet')).toBeInTheDocument();
    expect(screen.getByText('Dec 1 from Closed wallet')).toBeInTheDocument();
    expect(screen.queryByText(/archived account/)).not.toBeInTheDocument();
  });

  it('shows no account wording while the accounts load', async () => {
    const accounts = deferred();
    mockApi({
      ...pageOf({ ...CLAUDE_BILL, accountId: 'acc-usd' }, [PAID_DECEMBER]).routes,
      [URLS.allAccounts]: () => accounts.promise,
    });
    open();

    expect(await screen.findByRole('heading', { level: 1, name: 'Claude' })).toBeInTheDocument();
    expect(await screen.findByText('Dec 1')).toBeInTheDocument();
    expect(screen.queryByText(/Paid from/)).not.toBeInTheDocument();
    expect(screen.queryByText(/account/)).not.toBeInTheDocument();

    await act(async () => accounts.resolve(jsonResponse(200, [{ id: 'acc-usd', name: 'Kapital USD' }])));
    expect(await screen.findByText('Paid from Kapital USD')).toBeInTheDocument();
    expect(screen.getByText('Dec 1 from Kapital USD')).toBeInTheDocument();
  });

  it('says an account when the accounts fail to load or one is missing from them', async () => {
    mockApi({
      ...pageOf({ ...CLAUDE_BILL, accountId: 'acc-usd' }, [PAID_DECEMBER]).routes,
      [URLS.allAccounts]: jsonResponse(500, { error: 'internal' }),
    });
    const { unmount } = open();

    expect(await screen.findByText('Paid from an account')).toBeInTheDocument();
    expect(screen.getByText('Dec 1 from an account')).toBeInTheDocument();
    expect(screen.queryByText(/archived/)).not.toBeInTheDocument();
    unmount();

    mockApi(pageOf({ ...CLAUDE_BILL, accountId: 'acc-gone' }).routes);
    open();
    expect(await screen.findByText('Paid from an account')).toBeInTheDocument();
  });

  it('says so when the bill has no default account and was never paid', async () => {
    mockApi(pageOf(CLAUDE_BILL).routes);
    open();

    expect(await screen.findByText('No default account')).toBeInTheDocument();
    expect(screen.getByText('Not paid in any month yet.')).toBeInTheDocument();
  });

  it('says when a switched-on bill has not started yet', async () => {
    mockApi(pageOf({ ...CLAUDE_BILL, activeFrom: '2027-01-01' }).routes);
    open();

    const toggle = await screen.findByRole('switch', { name: 'Fills monthly bills' });
    expect(toggle).toHaveAccessibleDescription('Starts Jan 1.');
  });

  it('switches off and on, saying when it starts', async () => {
    const user = userEvent.setup();
    const { detail, routes } = pageOf(CLAUDE_BILL);
    const fetchMock = mockApi({
      ...routes,
      [URLS.patchBill('bill-claude')]: vi
        .fn()
        .mockImplementationOnce(() => {
          detail.set({ on: false, activeFrom: null });
          return jsonResponse(200, { ...CLAUDE_BILL, on: false, activeFrom: null });
        })
        .mockImplementationOnce(() => {
          detail.set({ on: true, activeFrom: '2027-01-01' });
          return jsonResponse(200, { ...CLAUDE_BILL, on: true, activeFrom: '2027-01-01' });
        }),
    });
    open();

    await user.click(await screen.findByRole('switch', { name: 'Fills monthly bills' }));
    expect(await screen.findByText('Bill switched off')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'Fills monthly bills' })).toHaveAccessibleDescription(
        'Switch on to start next month.',
      ),
    );
    expect(screen.getByRole('switch', { name: 'Fills monthly bills' })).not.toBeChecked();

    await user.click(screen.getByRole('switch', { name: 'Fills monthly bills' }));
    expect(await screen.findByText('Bill switched on. Starts Jan 1.')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'Fills monthly bills' })).toHaveAccessibleDescription('Starts Jan 1.'),
    );
    expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))).toEqual([{ on: false }, { on: true }]);
  });

  it('says so when the switch cannot be changed', async () => {
    const user = userEvent.setup();
    mockApi({
      ...pageOf(CLAUDE_BILL).routes,
      [URLS.patchBill('bill-claude')]: jsonResponse(500, { error: 'internal' }),
    });
    open();

    await user.click(await screen.findByRole('switch', { name: 'Fills monthly bills' }));

    expect(await screen.findByText('Couldn’t switch the bill. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Fills monthly bills' })).toBeChecked();
  });

  it('says the server’s reason when switching an archived bill', async () => {
    const user = userEvent.setup();
    mockApi({
      ...pageOf(CLAUDE_BILL).routes,
      [URLS.patchBill('bill-claude')]: jsonResponse(409, { error: 'bill_archived' }),
    });
    open();

    await user.click(await screen.findByRole('switch', { name: 'Fills monthly bills' }));

    expect(await screen.findByText('This bill is archived. Restore it to change it.')).toBeInTheDocument();
    expect(screen.queryByText(/Try again/)).not.toBeInTheDocument();
  });

  it('archives the bill and goes back to Bills', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...pageOf(CLAUDE_BILL).routes,
      [URLS.patchBill('bill-claude')]: jsonResponse(200, { ...CLAUDE_BILL, archived: true }),
    });
    open();

    await user.click(await screen.findByRole('button', { name: 'Archive Claude' }));

    expect(await screen.findByText('Bill archived')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))).toEqual([{ archived: true }]);
    await waitFor(() => expect(location()).toBe('/expenses/bills'));
    expect(await screen.findByRole('heading', { level: 1, name: 'All bills' })).toBeInTheDocument();
  });

  it('says when a restored bill that is on starts', async () => {
    const user = userEvent.setup();
    const onOld: BillView = { ...OLD_BILL, on: true, activeFrom: '2026-11-01' };
    const { detail, routes } = pageOf(onOld);
    mockApi({
      ...routes,
      [URLS.patchBill('bill-old')]: () => {
        detail.set({ archived: false, activeFrom: '2027-01-01' });
        return jsonResponse(200, { ...onOld, archived: false, activeFrom: '2027-01-01' });
      },
    });
    open(onOld);

    await user.click(await screen.findByRole('button', { name: 'Restore Old gym' }));

    expect(await screen.findByText('Bill restored. Starts Jan 1.')).toBeInTheDocument();
  });

  it('shows an archived bill read-only with Restore bill', async () => {
    const user = userEvent.setup();
    const { detail, routes } = pageOf(OLD_BILL, [PAID_NOVEMBER]);
    const fetchMock = mockApi({
      ...routes,
      [URLS.patchBill('bill-old')]: () => {
        detail.set({ archived: false });
        return jsonResponse(200, { ...OLD_BILL, archived: false });
      },
    });
    open(OLD_BILL);

    expect(await screen.findByText('This bill is archived.')).toBeInTheDocument();
    expect(screen.getByText('November 2026')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive Claude' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Restore Old gym' }));

    // It is switched off, so nothing starts.
    expect(await screen.findByText('Bill restored')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patchBill('bill-old'))).toEqual([{ archived: false }]);
    await waitFor(() => expect(screen.queryByText('This bill is archived.')).not.toBeInTheDocument());
    expect(screen.getByRole('switch', { name: 'Fills monthly bills' })).toBeInTheDocument();
  });

  it('says Bill not found. for an unknown bill', async () => {
    mockApi({ ...billsRoutes(), [URLS.bill('nope')]: jsonResponse(404, { error: 'not_found' }) });
    renderBills('/expenses/bills/nope');

    expect(await screen.findByText('Bill not found.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bills' })).toHaveAttribute('href', '/expenses/bills');
  });

  it('says Bill not found. for an id that is not a bill id at all', async () => {
    mockApi({ ...billsRoutes(), [URLS.bill('nope')]: jsonResponse(400, { error: 'validation', issues: [] }) });
    renderBills('/expenses/bills/nope');

    expect(await screen.findByText('Bill not found.')).toBeInTheDocument();
  });

  it('says it could not load the bill for any other failure, and tries again on request', async () => {
    const user = userEvent.setup();
    const answers = [jsonResponse(500, { error: 'internal' }), jsonResponse(200, detailOf(CLAUDE_BILL))];
    mockApi({ ...billsRoutes(), [URLS.bill('bill-claude')]: () => answers.shift()! });
    open();

    expect(await screen.findByText('Couldn’t load this bill.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Claude' })).toBeInTheDocument();
  });

  it('lets a long unbroken name wrap inside the title', async () => {
    mockApi(pageOf({ ...CLAUDE_BILL, name: 'Supercalifragilisticexpialidocious'.repeat(2) }).routes);
    open();

    expect(await screen.findByRole('heading', { level: 1 })).toHaveClass('[overflow-wrap:anywhere]');
  });
});

describe('Edit bill', () => {
  async function openEdit(user: User, bill: BillView) {
    open(bill);
    await screen.findByRole('heading', { level: 1, name: bill.name });
    await screen.findByTestId('categories-ready');
    await user.click(screen.getByRole('button', { name: `Edit ${bill.name}` }));
    return screen.findByRole('dialog', { name: 'Edit bill' });
  }

  it('starts from the current values, with no switch', async () => {
    const user = userEvent.setup();
    mockApi(pageOf(INSURANCE_BILL).routes);
    const dialog = await openEdit(user, INSURANCE_BILL);

    expect(within(dialog).getByLabelText('Name')).toHaveValue('Car insurance');
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('450.00');
    expect(within(dialog).getByLabelText('Currency')).toHaveValue('AZN');
    expect(within(dialog).getByLabelText('Category')).toHaveValue('cat-subscriptions');
    await waitFor(() => expect(within(dialog).getByLabelText('Default account')).toHaveValue('acc-azn'));
    expect(within(dialog).getByRole('radio', { name: 'Yearly' })).toBeChecked();
    expect(within(dialog).getByLabelText('Due day')).toHaveValue('15');
    expect(within(dialog).getByLabelText('Due month')).toHaveValue('3');
    expect(within(dialog).queryByRole('switch')).not.toBeInTheDocument();
  });

  it('edits the bill in Edit bill and shows the change on its page', async () => {
    const user = userEvent.setup();
    const { detail, routes } = pageOf(CLAUDE_BILL);
    const fetchMock = mockApi({
      ...routes,
      [URLS.patchBill('bill-claude')]: () => {
        detail.set({ amountMinor: 12000 });
        return jsonResponse(200, { ...CLAUDE_BILL, amountMinor: 12000 });
      },
    });
    const dialog = await openEdit(user, CLAUDE_BILL);

    await user.clear(within(dialog).getByLabelText('Amount'));
    await user.type(within(dialog).getByLabelText('Amount'), '120');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Bill saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))).toEqual([{ amount: '120.00' }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('$120.00')).toBeInTheDocument();
  });

  it('refreshes Home, the bills and the month lists after saving a bill', async () => {
    const user = userEvent.setup();
    mockApi({ ...pageOf(CLAUDE_BILL).routes, [URLS.patchBill('bill-claude')]: jsonResponse(200, CLAUDE_BILL) });
    const { client } = open();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await screen.findByRole('heading', { level: 1, name: 'Claude' });
    await screen.findByTestId('categories-ready');
    await user.click(screen.getByRole('button', { name: `Edit Claude` }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit bill' });

    await user.type(within(dialog).getByLabelText('Name'), '2');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await screen.findByText('Bill saved');
    const keys = invalidate.mock.calls.map(([filter]) => filter?.queryKey);
    expect(keys).toContainEqual(['home']);
    expect(keys).toContainEqual(['bills']);
    expect(keys).toContainEqual(['bill', 'bill-claude']);
    expect(keys).toContainEqual(['bills-month']);
    expect(keys).not.toContainEqual(['checklist']);
  });

  it('switches a yearly bill to monthly and sends the schedule whole', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...pageOf(INSURANCE_BILL).routes,
      [URLS.patchBill('bill-insurance')]: jsonResponse(200, INSURANCE_BILL),
    });
    const dialog = await openEdit(user, INSURANCE_BILL);

    await user.click(within(dialog).getByRole('radio', { name: 'Monthly' }));
    expect(within(dialog).queryByLabelText('Due month')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.patchBill('bill-insurance'))).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.patchBill('bill-insurance'))[0]).toEqual({
      schedule: { kind: 'monthly', day: 15 },
    });
  });

  it('switches a monthly bill to yearly and needs the month', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...pageOf(CLAUDE_BILL).routes,
      [URLS.patchBill('bill-claude')]: jsonResponse(200, CLAUDE_BILL),
    });
    const dialog = await openEdit(user, CLAUDE_BILL);

    await user.click(within(dialog).getByRole('radio', { name: 'Yearly' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByLabelText('Due month')).toHaveAccessibleDescription('Pick the month it’s due.');
    expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))).toHaveLength(0);

    await user.selectOptions(within(dialog).getByLabelText('Due month'), 'June');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))[0]).toEqual({
      schedule: { kind: 'yearly', month: 6, day: 1 },
    });
  });

  it('changes the due month of a yearly bill', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...pageOf(INSURANCE_BILL).routes,
      [URLS.patchBill('bill-insurance')]: jsonResponse(200, INSURANCE_BILL),
    });
    const dialog = await openEdit(user, INSURANCE_BILL);

    await user.selectOptions(within(dialog).getByLabelText('Due month'), 'April');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.patchBill('bill-insurance'))).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.patchBill('bill-insurance'))[0]).toEqual({
      schedule: { kind: 'yearly', month: 4, day: 15 },
    });
  });

  it('clears the default account with null', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...pageOf(INSURANCE_BILL).routes,
      [URLS.patchBill('bill-insurance')]: jsonResponse(200, INSURANCE_BILL),
    });
    const dialog = await openEdit(user, INSURANCE_BILL);
    await waitFor(() => expect(within(dialog).getByLabelText('Default account')).toHaveValue('acc-azn'));

    await user.selectOptions(within(dialog).getByLabelText('Default account'), 'No default account');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.patchBill('bill-insurance'))).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.patchBill('bill-insurance'))[0]).toEqual({ accountId: null });
  });

  it('keeps a category that has been archived since, marked as archived, and does not resend it', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...pageOf(GYM_BILL).routes,
      [URLS.patchBill('bill-gym')]: jsonResponse(200, GYM_BILL),
    });
    const dialog = await openEdit(user, GYM_BILL);

    expect(within(dialog).getByLabelText('Category')).toHaveValue('cat-gifts');
    expect(within(dialog).getByRole('option', { name: 'Gifts (archived)' })).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Name'), '2');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.patchBill('bill-gym'))).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.patchBill('bill-gym'))[0]).toEqual({ name: 'Gym2' });
  });

  it('keeps a default account that is no longer offered, marked as archived', async () => {
    const user = userEvent.setup();
    mockApi({
      ...pageOf(INSURANCE_BILL).routes,
      [URLS.accounts]: jsonResponse(200, [
        { id: 'acc-usd', name: 'Kapital USD', type: 'bank', currency: 'USD', balanceMinor: 0, archived: false },
      ]),
    });
    const dialog = await openEdit(user, INSURANCE_BILL);

    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Archived account' })).toBeInTheDocument());
    expect(within(dialog).getByLabelText('Default account')).toHaveValue('acc-azn');
  });

  it('closes without a request when nothing changed', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(pageOf(CLAUDE_BILL).routes);
    const dialog = await openEdit(user, CLAUDE_BILL);

    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(0);
  });

  it.each([
    ['404 not_found', jsonResponse(404, { error: 'not_found' }), 'That account no longer exists.'],
    [
      '409 bill_archived',
      jsonResponse(409, { error: 'bill_archived' }),
      'This bill is archived. Restore it to change it.',
    ],
    ...FAILURES,
  ])('keeps the sheet open and explains a failure (%s)', async (_name, failure, message) => {
    const user = userEvent.setup();
    mockApi({ ...pageOf(CLAUDE_BILL).routes, [URLS.patchBill('bill-claude')]: failure });
    const dialog = await openEdit(user, CLAUDE_BILL);

    await user.type(within(dialog).getByLabelText('Name'), '2');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('dialog', { name: 'Edit bill' })).toBeInTheDocument();
  });

  it('sends one request for a double tap and shows the saving state', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    const fetchMock = mockApi({
      ...pageOf(CLAUDE_BILL).routes,
      [URLS.patchBill('bill-claude')]: () => pending.promise,
    });
    const dialog = await openEdit(user, CLAUDE_BILL);
    await user.type(within(dialog).getByLabelText('Name'), '2');

    const form = within(dialog).getByRole('button', { name: 'Save' }).closest('form')!;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });

    expect(await within(dialog).findByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))).toHaveLength(1);
    pending.resolve(jsonResponse(200, CLAUDE_BILL));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('still finishes the edit when the name is typed in while it saves: the toast shows and the sheet closes', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    mockApi({ ...pageOf(CLAUDE_BILL).routes, [URLS.patchBill('bill-claude')]: () => pending.promise });
    const dialog = await openEdit(user, CLAUDE_BILL);
    await user.type(within(dialog).getByLabelText('Name'), '2');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('button', { name: /…$/ })).toBeDisabled();

    await user.type(within(dialog).getByLabelText('Name'), '5');
    pending.resolve(jsonResponse(200, CLAUDE_BILL));

    expect(await screen.findByText('Bill saved')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows the failure inline when it was typed in while saving, and sends again on the next Save', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    let calls = 0;
    const fetchMock = mockApi({
      ...pageOf(CLAUDE_BILL).routes,
      [URLS.patchBill('bill-claude')]: () =>
        ++calls === 1 ? pending.promise : jsonResponse(500, { error: 'internal' }),
    });
    const dialog = await openEdit(user, CLAUDE_BILL);
    await user.type(within(dialog).getByLabelText('Name'), '2');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('button', { name: /…$/ })).toBeDisabled();

    await user.type(within(dialog).getByLabelText('Name'), '5');
    pending.resolve(jsonResponse(500, { error: 'internal' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Couldn’t save. Try again.');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))).toHaveLength(2));
  });
});
