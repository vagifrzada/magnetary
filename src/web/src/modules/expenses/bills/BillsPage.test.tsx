import type { BillView, CategoryView } from '@magnetary/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deferred,
  jsonResponse,
  listServer,
  mockApi,
  requestsTo,
  TOO_LARGE_AMOUNT,
  type Route,
} from '../../../test-utils';
import { CATEGORIES, SUBSCRIPTIONS } from '../../money/settings/settingsFixtures';
import { monthBill, monthView, NOW, URLS as MONTH_URLS } from '../monthFixtures';
import {
  BILLS,
  billsRoutes,
  CLAUDE_BILL,
  GYM_BILL,
  INSURANCE_BILL,
  location,
  OLD_BILL,
  renderBills,
  URLS,
} from '../billFixtures';

const AMOUNT_HINT = 'Leave empty if it changes every month.';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const OFFLINE = 'You’re offline. Try again when you’re back online.';

type User = ReturnType<typeof userEvent.setup>;

async function findRow(name: string) {
  return screen.findByRole('listitem', { name });
}

/** Sends the form twice before React can re-render, as a double tap can. */
function submitTwice(form: HTMLElement) {
  act(() => {
    fireEvent.submit(form);
    fireEvent.submit(form);
  });
}

async function openSheet(user: User, button: string, dialog: string) {
  await user.click(await screen.findByRole('button', { name: button }));
  return screen.findByRole('dialog', { name: dialog });
}

/** Opens a bill sheet once the categories have loaded, so its form is there at once. */
async function openBillSheet(user: User, button: string, dialog: string) {
  await screen.findByTestId('categories-ready');
  return openSheet(user, button, dialog);
}

/** The page's lists, answering as the server would after a change. */
function server() {
  const categories = listServer<CategoryView>(CATEGORIES);
  const bills = listServer<BillView>([...BILLS, OLD_BILL]);
  return {
    categories,
    bills,
    routes: billsRoutes({ [URLS.categories]: categories.route, [URLS.bills]: bills.route }),
  };
}

const FAILURES: [string, Route, string][] = [
  ['500', jsonResponse(500, { error: 'internal' }), 'Couldn’t save. Try again.'],
  ['a network failure', new Error('offline'), OFFLINE],
  [
    '503 rates_missing',
    jsonResponse(503, { error: 'rates_missing' }),
    'Exchange rates aren’t loaded yet. Try again in a minute.',
  ],
];

describe('BillsPage', () => {
  it('lists bills with their schedule, amount and state', async () => {
    const rent: BillView = {
      ...INSURANCE_BILL,
      id: 'bill-rent',
      name: 'Rent',
      amountMinor: 80000,
      schedule: { kind: 'monthly', day: 1 },
    };
    const domain: BillView = { ...INSURANCE_BILL, id: 'bill-domain', name: 'Domain', on: false, activeFrom: null };
    const gym: BillView = { ...GYM_BILL, on: true, activeFrom: '2027-01-01' };
    mockApi(billsRoutes({ [URLS.bills]: jsonResponse(200, [rent, domain, gym]) }));
    renderBills();

    expect(screen.getByRole('heading', { level: 1, name: 'All bills' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Monthly bills' })).toHaveAttribute('href', '/expenses/monthly-bills');

    const rentRow = await findRow('Rent');
    expect(within(rentRow).getByText('Monthly on the 1st')).toBeInTheDocument();
    expect(within(rentRow).getByText('800.00 ₼')).toHaveClass('num');
    expect(within(rentRow).queryByText('Off')).not.toBeInTheDocument();
    expect(within(rentRow).queryByText(/Starts/)).not.toBeInTheDocument();
    expect(within(rentRow).getByRole('link')).toHaveAttribute('href', '/expenses/bills/bill-rent');

    const domainRow = screen.getByRole('listitem', { name: 'Domain' });
    expect(within(domainRow).getByText('Yearly on Mar 15')).toBeInTheDocument();
    // The pill is drawn once for a phone and once for the desktop columns.
    expect(within(domainRow).getAllByText('Off').length).toBeGreaterThan(0);

    const gymRow = screen.getByRole('listitem', { name: 'Gym' });
    expect(within(gymRow).getAllByText('Starts Jan 1').length).toBeGreaterThan(0);
    expect(within(gymRow).queryByText('Off')).not.toBeInTheDocument();
  });

  describe('summary', () => {
    const rent: BillView = { ...CLAUDE_BILL, id: 'bill-rent', name: 'Rent', currency: 'AZN', amountMinor: 80000 };
    const utilities: BillView = {
      ...CLAUDE_BILL,
      id: 'bill-utilities',
      name: 'Utilities',
      amountMinor: null,
      schedule: { kind: 'monthly', day: 20 },
    };
    const claude: BillView = { ...CLAUDE_BILL, schedule: { kind: 'monthly', day: 10 } };
    const domain: BillView = { ...INSURANCE_BILL, id: 'bill-domain', name: 'Domain', on: false, activeFrom: null };
    // Today is Dec 8: rent (the 1st) is behind us, Claude (the 10th) and Utilities (the 20th) are still ahead.
    const bills = [rent, utilities, claude, domain, OLD_BILL];
    const stat = async (label: string) => (await screen.findByText(label)).parentElement!;

    it('adds up each currency’s fixed amounts of the bills that are on, and counts the ones that are on', async () => {
      mockApi(billsRoutes({ [URLS.bills]: jsonResponse(200, bills) }));
      renderBills();

      // Utilities has no amount, Domain is off and Old gym is archived: none of them adds to the totals.
      const every = await stat('Every month');
      expect(
        within(every)
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual(['800.00 ₼', '$100.00']);
      const active = await stat('Active bills');
      expect(active).toHaveTextContent('3');
      expect(active).toHaveTextContent('1 off');
    });

    it('names the bill that falls due next from today on', async () => {
      mockApi(billsRoutes({ [URLS.bills]: jsonResponse(200, bills) }));
      renderBills();

      const next = await stat('Due next');
      expect(next).toHaveTextContent('Dec 10');
      expect(next).toHaveTextContent('Claude');
    });

    it('moves on to the next bill when this month’s of the soonest one is paid', async () => {
      const paid = monthBill({
        id: 'row-claude',
        billId: 'bill-claude',
        name: 'Claude',
        dueDate: '2026-12-10',
        paid: { transactionId: 'tx-1', accountId: 'acc-usd', amountMinor: -10000, currency: 'USD', date: '2026-12-08' },
      });
      mockApi(
        billsRoutes({
          [URLS.bills]: jsonResponse(200, bills),
          [MONTH_URLS.month()]: jsonResponse(200, monthView({ bills: [paid] })),
        }),
      );
      renderBills();

      await screen.findByText('Every month');
      await waitFor(async () => expect(await stat('Due next')).toHaveTextContent('Dec 20'));
      expect(await stat('Due next')).toHaveTextContent('Utilities');
    });

    it('says so when no bill has a fixed amount, and when nothing is left to fall due', async () => {
      mockApi(billsRoutes({ [URLS.bills]: jsonResponse(200, [utilities, domain]) }));
      renderBills();

      const every = await stat('Every month');
      expect(every).toHaveTextContent('None');
      expect(every).toHaveTextContent('No fixed amounts yet');
      expect(await stat('Active bills')).toHaveTextContent('1 off');
    });
  });

  it('lists the bills that are on first, then the off ones, each group in the server’s order', async () => {
    const bill = (id: string, on: boolean): BillView => ({ ...INSURANCE_BILL, id, name: id, on });
    mockApi(
      billsRoutes({
        [URLS.bills]: jsonResponse(200, [
          bill('off-a', false),
          bill('on-a', true),
          bill('off-b', false),
          bill('on-b', true),
        ]),
      }),
    );
    renderBills();

    await findRow('on-a');
    const names = within(screen.getByRole('region', { name: 'Subscriptions' }))
      .getAllByRole('listitem')
      .map((row) => row.getAttribute('aria-label'));
    expect(names).toEqual(['on-a', 'on-b', 'off-a', 'off-b']);
  });

  it('says what to do when there are no bills', async () => {
    mockApi(billsRoutes({ [URLS.bills]: jsonResponse(200, []) }));
    renderBills();

    expect(await screen.findByText('No bills yet. Add the ones you pay every month.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add bill' })).toBeInTheDocument();
  });

  it('shows a quiet skeleton with the tile marked busy while the list loads', async () => {
    const bills = deferred();
    mockApi(billsRoutes({ [URLS.bills]: () => bills.promise }));
    const { container } = renderBills();

    expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(1);
    expect(screen.queryByText(/No bills yet/)).not.toBeInTheDocument();

    bills.resolve(jsonResponse(200, BILLS));
    expect(await findRow('Claude')).toBeInTheDocument();
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('says the bills did not load and loads them on Try again', async () => {
    const user = userEvent.setup();
    let failing = true;
    mockApi(
      billsRoutes({
        [URLS.bills]: () => (failing ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, BILLS)),
      }),
    );
    renderBills();

    expect(await screen.findByText('Couldn’t load your bills.')).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await findRow('Claude')).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t load your bills.')).not.toBeInTheDocument();
  });

  it('says the bills did not load when the network fails', async () => {
    mockApi(billsRoutes({ [URLS.bills]: new Error('offline') }));
    renderBills();

    expect(await screen.findByText('Couldn’t load your bills.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('wraps a 60-character name instead of cutting it, so it stays whole', async () => {
    const long: BillView = { ...CLAUDE_BILL, name: 'x'.repeat(60) };
    mockApi(billsRoutes({ [URLS.bills]: jsonResponse(200, [long]) }));
    renderBills();

    const row = await findRow(long.name);
    const name = within(row).getByRole('link', { name: long.name });
    expect(name).toHaveClass('[overflow-wrap:anywhere]');
    expect(name).not.toHaveClass('truncate');
    expect(name.parentElement).toHaveClass('min-w-0');
  });

  it('opens a bill’s page from its row', async () => {
    const user = userEvent.setup();
    mockApi({ ...server().routes, [URLS.bill('bill-claude')]: jsonResponse(200, { ...CLAUDE_BILL, payments: [] }) });
    renderBills();

    await user.click(within(await findRow('Claude')).getByRole('link'));

    await waitFor(() => expect(location()).toBe('/expenses/bills/bill-claude'));
  });

  it('says when a restored bill that is on starts', async () => {
    const user = userEvent.setup();
    const state = server();
    state.bills.update('bill-old', { on: true, activeFrom: '2026-11-01' });
    mockApi({
      ...state.routes,
      [URLS.patchBill('bill-old')]: () => {
        state.bills.update('bill-old', { archived: false, activeFrom: '2027-01-01' });
        return jsonResponse(200, { ...OLD_BILL, on: true, archived: false, activeFrom: '2027-01-01' });
      },
    });
    renderBills();

    await user.click(await screen.findByRole('button', { name: 'Archived (1)' }));
    await user.click(screen.getByRole('button', { name: 'Restore Old gym' }));

    expect(await screen.findByText('Bill restored. Starts Jan 1.')).toBeInTheDocument();
  });

  it('keeps archived bills under Archived and restores one', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.patchBill('bill-old')]: () => {
        state.bills.update('bill-old', { archived: false });
        return jsonResponse(200, { ...OLD_BILL, archived: false });
      },
    });
    renderBills();

    await findRow('Claude');
    expect(screen.queryByRole('listitem', { name: 'Old gym' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));
    expect(screen.getByRole('listitem', { name: 'Old gym' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore Old gym' }));

    expect(await screen.findByText('Bill restored')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patchBill('bill-old'))).toEqual([{ archived: false }]);
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Archived/ })).not.toBeInTheDocument());
    expect(await findRow('Old gym')).toBeInTheDocument();
  });

  it('says so when a bill cannot be restored', async () => {
    const user = userEvent.setup();
    mockApi({ ...server().routes, [URLS.patchBill('bill-old')]: jsonResponse(500, { error: 'internal' }) });
    renderBills();

    await findRow('Claude');
    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));
    await user.click(screen.getByRole('button', { name: 'Restore Old gym' }));

    expect(await screen.findByText('Couldn’t restore the bill. Try again.')).toBeInTheDocument();
  });

  it('refreshes Home, the bills and the month lists after adding a bill', async () => {
    const user = userEvent.setup();
    mockApi({ ...server().routes, [URLS.createBill]: jsonResponse(201, { ...CLAUDE_BILL, id: 'bill-new' }) });
    const { client } = renderBills();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await findRow('Claude');
    const dialog = await openBillSheet(user, 'Add bill', 'Add bill');

    await fillClaude(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    await screen.findByText('Bill added');
    const keys = invalidate.mock.calls.map(([filter]) => filter?.queryKey);
    expect(keys).toContainEqual(['home']);
    expect(keys).toContainEqual(['bills']);
    expect(keys).toContainEqual(['bills-month']);
    expect(keys).not.toContainEqual(['checklist']);
    expect(keys).not.toContainEqual(['bill', expect.any(String)]);
  });

  it('shows each spending category on its own card, with what it costs a month, and adds a bill straight into one', async () => {
    const user = userEvent.setup();
    mockApi(
      billsRoutes({
        [URLS.bills]: jsonResponse(200, [
          CLAUDE_BILL,
          { ...CLAUDE_BILL, id: 'bill-spotify', name: 'Spotify', amountMinor: 750 },
          { ...INSURANCE_BILL, categoryId: 'cat-groceries' },
        ]),
      }),
    );
    renderBills();
    await findRow('Claude');

    expect(
      within(screen.getByRole('region', { name: 'Bills by category' }))
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(['Groceries', 'Subscriptions']);
    const subscriptions = screen.getByRole('region', { name: 'Subscriptions' });
    expect(
      within(subscriptions)
        .getAllByRole('listitem')
        .map((row) => row.getAttribute('aria-label')),
    ).toEqual(['Claude', 'Spotify']);
    expect(subscriptions).toHaveTextContent('2 bills');
    expect(subscriptions).toHaveTextContent('$107.50a month');

    const dialog = await openBillSheet(user, 'Add a bill to Subscriptions', 'Add bill');
    expect(within(dialog).getByLabelText('Category')).toHaveValue('cat-subscriptions');
  });

  it('adds a bill whose amount varies, with no amount, and lists it as Varies', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.createBill]: () => {
        const created: BillView = { ...CLAUDE_BILL, id: 'bill-power', name: 'Electricity', amountMinor: null };
        state.bills.add(created);
        return jsonResponse(201, created);
      },
    });
    renderBills();
    await findRow('Claude');

    const dialog = await openBillSheet(user, 'Add bill', 'Add bill');
    await user.type(within(dialog).getByLabelText('Name'), 'Electricity');
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'Subscriptions');
    await user.type(within(dialog).getByLabelText('Due day'), '1');
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(await screen.findByText('Bill added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.createBill)).toEqual([expect.objectContaining({ amount: null })]);
    expect(await within(await findRow('Electricity')).findByText('Varies')).toBeInTheDocument();
  });

  it('adds a bill with its schedule', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.createBill]: () => {
        const created: BillView = {
          ...CLAUDE_BILL,
          id: 'bill-rent',
          name: 'Rent',
          amountMinor: 80000,
          currency: 'AZN',
        };
        state.bills.add(created);
        return jsonResponse(201, created);
      },
    });
    renderBills();
    await findRow('Claude');

    const dialog = await openBillSheet(user, 'Add bill', 'Add bill');
    await user.type(within(dialog).getByLabelText('Name'), 'Rent');
    await user.type(within(dialog).getByLabelText('Amount'), '800');
    await user.selectOptions(within(dialog).getByLabelText('Currency'), 'AZN');
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'Subscriptions');
    await user.type(within(dialog).getByLabelText('Due day'), '1');
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(await screen.findByText('Bill added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.createBill)).toEqual([
      {
        id: expect.any(String),
        name: 'Rent',
        amount: '800.00',
        currency: 'AZN',
        categoryId: 'cat-subscriptions',
        accountId: null,
        schedule: { kind: 'monthly', day: 1 },
      },
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await findRow('Rent')).toBeInTheDocument();
  });
});

async function fillClaude(user: User, dialog: HTMLElement) {
  await user.type(within(dialog).getByLabelText('Name'), '  Claude ');
  await user.type(within(dialog).getByLabelText('Amount'), '100');
  await user.selectOptions(within(dialog).getByLabelText('Category'), 'Subscriptions');
  await user.type(within(dialog).getByLabelText('Due day'), '1');
}

describe('Add bill', () => {
  async function openNew(user: User) {
    await findRow('Claude');
    return openBillSheet(user, 'Add bill', 'Add bill');
  }

  function optionsOf(select: HTMLElement) {
    return within(select)
      .getAllByRole('option')
      .map((option) => option.textContent);
  }

  it('starts as a monthly bill in the selected currency, with no category and no due month', async () => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderBills();
    const dialog = await openNew(user);

    expect(within(dialog).getByLabelText('Name')).toHaveValue('');
    expect(within(dialog).getByLabelText('Name')).toHaveFocus();
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('');
    expect(within(dialog).getByLabelText('Currency')).toHaveValue('USD');
    expect(within(dialog).getByLabelText('Category')).toHaveValue('');
    expect(within(dialog).getByLabelText('Default account')).toHaveValue('');
    expect(within(dialog).getByRole('radio', { name: 'Monthly' })).toBeChecked();
    expect(within(dialog).getByLabelText('Due day')).toHaveValue('');
    expect(within(dialog).queryByLabelText('Due month')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('switch')).not.toBeInTheDocument();
  });

  it('offers only active expense categories, and the active accounts with no default first', async () => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderBills();
    const dialog = await openNew(user);

    expect(optionsOf(within(dialog).getByLabelText('Category'))).toEqual([
      'Pick a category',
      'Groceries',
      'Eating out',
      'Subscriptions',
    ]);
    await waitFor(() =>
      expect(optionsOf(within(dialog).getByLabelText('Default account'))).toEqual([
        'No default account',
        'Kapital USD',
        'Pocket cash (AZN)',
      ]),
    );
  });

  it('sends the same id when a failed save is tried again, and a new one after id_conflict', async () => {
    const user = userEvent.setup();
    const answers = [
      jsonResponse(500, { error: 'internal' }),
      jsonResponse(409, { error: 'id_conflict' }),
      jsonResponse(201, { ...CLAUDE_BILL, id: 'bill-new' }),
    ];
    const fetchMock = mockApi({ ...server().routes, [URLS.createBill]: () => answers.shift()! });
    renderBills();
    const dialog = await openNew(user);
    await fillClaude(user, dialog);

    const failures = [
      'Couldn’t save. Try again.',
      'An earlier try may have been saved. Check the list, then save again.',
    ];
    for (const message of failures) {
      await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));
      expect(await within(dialog).findByText(message)).toBeInTheDocument();
    }
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));
    expect(await screen.findByText('Bill added')).toBeInTheDocument();

    const ids = requestsTo(fetchMock, URLS.createBill).map((body) => (body as { id: string }).id);
    expect(ids).toHaveLength(3);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('takes a comma amount, another currency and a default account', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.createBill]: jsonResponse(201, { ...CLAUDE_BILL, id: 'bill-new' }),
    });
    renderBills();
    const dialog = await openNew(user);

    await fillClaude(user, dialog);
    await user.clear(within(dialog).getByLabelText('Amount'));
    await user.type(within(dialog).getByLabelText('Amount'), '89,90');
    await user.selectOptions(within(dialog).getByLabelText('Currency'), 'AZN');
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Pocket cash (AZN)' })).toBeInTheDocument());
    await user.selectOptions(within(dialog).getByLabelText('Default account'), 'Pocket cash (AZN)');
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.createBill)).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.createBill)[0]).toMatchObject({
      amount: '89.90',
      currency: 'AZN',
      accountId: 'acc-azn',
    });
  });

  it('shows the due month only for a yearly bill, and asks for it before saving', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(server().routes);
    renderBills();
    const dialog = await openNew(user);
    await fillClaude(user, dialog);

    await user.click(within(dialog).getByRole('radio', { name: 'Yearly' }));
    expect(within(dialog).getByLabelText('Due month')).toHaveValue('');
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(within(dialog).getByLabelText('Due month')).toHaveAccessibleDescription('Pick the month it’s due.');
    expect(within(dialog).getByLabelText('Due month')).toBeInvalid();
    expect(requestsTo(fetchMock, URLS.createBill)).toHaveLength(0);

    await user.click(within(dialog).getByRole('radio', { name: 'Monthly' }));
    expect(within(dialog).queryByLabelText('Due month')).not.toBeInTheDocument();
  });

  it('adds a yearly bill with its schedule', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.createBill]: jsonResponse(201, { ...INSURANCE_BILL, id: 'bill-new' }),
    });
    renderBills();
    const dialog = await openNew(user);
    await fillClaude(user, dialog);
    await user.clear(within(dialog).getByLabelText('Due day'));
    await user.type(within(dialog).getByLabelText('Due day'), '15');

    await user.click(within(dialog).getByRole('radio', { name: 'Yearly' }));
    await user.selectOptions(within(dialog).getByLabelText('Due month'), 'March');
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.createBill)).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.createBill)[0]).toMatchObject({
      schedule: { kind: 'yearly', month: 3, day: 15 },
    });
  });

  it('asks for what is missing next to each field before sending anything', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(server().routes);
    renderBills();
    const dialog = await openNew(user);

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription('Enter a name.');
    // An empty amount is allowed: the bill's amount varies.
    expect(within(dialog).getByLabelText('Amount')).toHaveAccessibleDescription(AMOUNT_HINT);
    expect(within(dialog).getByLabelText('Category')).toHaveAccessibleDescription('Pick a category.');
    expect(within(dialog).getByLabelText('Due day')).toHaveAccessibleDescription('Enter a day from 1 to 31.');
    expect(requestsTo(fetchMock, URLS.createBill)).toHaveLength(0);
  });

  it('shows the inline message for a pasted amount too large to store', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(server().routes);
    renderBills();
    const dialog = await openNew(user);
    await fillClaude(user, dialog);
    await user.clear(within(dialog).getByLabelText('Amount'));
    await user.paste(TOO_LARGE_AMOUNT);

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(within(dialog).getByLabelText('Amount')).toHaveAccessibleDescription(
      `${AMOUNT_HINT} Enter an amount like 100.00.`,
    );
    expect(requestsTo(fetchMock, URLS.createBill)).toHaveLength(0);
  });

  it.each(['0', '32', 'x', '1.5'])('rejects the due day %s', async (typed) => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderBills();
    const dialog = await openNew(user);

    await user.type(within(dialog).getByLabelText('Due day'), typed);
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(within(dialog).getByLabelText('Due day')).toHaveAccessibleDescription('Enter a day from 1 to 31.');
  });

  it('rejects a name longer than 60 characters', async () => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderBills();
    const dialog = await openNew(user);

    await user.type(within(dialog).getByLabelText('Name'), 'x'.repeat(61));
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription('Use 60 characters or fewer.');
  });

  it('shows the server’s message under Due day', async () => {
    const user = userEvent.setup();
    mockApi({
      ...server().routes,
      [URLS.createBill]: jsonResponse(400, {
        error: 'validation',
        issues: [
          { path: ['name'], message: 'Too small: expected string to have >=1 characters' },
          { path: ['schedule', 'day'], message: 'Too big: expected int to be <=31' },
        ],
      }),
    });
    renderBills();
    const dialog = await openNew(user);
    await fillClaude(user, dialog);

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    await waitFor(() =>
      expect(within(dialog).getByLabelText('Due day')).toHaveAccessibleDescription('Too big: expected int to be <=31'),
    );
    expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription(
      'Too small: expected string to have >=1 characters',
    );
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['400 unknown_category', jsonResponse(400, { error: 'unknown_category' }), 'Category', 'Pick an expense category.'],
    [
      '400 category_kind_mismatch',
      jsonResponse(400, { error: 'category_kind_mismatch' }),
      'Category',
      'Pick an expense category.',
    ],
    [
      '409 account_archived',
      jsonResponse(409, { error: 'account_archived' }),
      'Default account',
      'This account is archived.',
    ],
  ])('puts a known server code next to its field (%s)', async (_name, failure, field, message) => {
    const user = userEvent.setup();
    mockApi({ ...server().routes, [URLS.createBill]: failure });
    renderBills();
    const dialog = await openNew(user);
    await fillClaude(user, dialog);

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    await waitFor(() => expect(within(dialog).getByLabelText(field)).toHaveAccessibleDescription(message));
    expect(screen.getByRole('dialog', { name: 'Add bill' })).toBeInTheDocument();
  });

  it.each([
    ['404 not_found', jsonResponse(404, { error: 'not_found' }), 'That account no longer exists.'],
    ...FAILURES,
  ])('keeps the sheet open and explains a failure (%s)', async (_name, failure, message) => {
    const user = userEvent.setup();
    mockApi({ ...server().routes, [URLS.createBill]: failure });
    renderBills();
    const dialog = await openNew(user);
    await fillClaude(user, dialog);

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(within(dialog).getByLabelText('Name')).toHaveValue('  Claude ');
  });

  it('sends one request for a double tap and shows the saving state', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    const fetchMock = mockApi({ ...server().routes, [URLS.createBill]: () => pending.promise });
    renderBills();
    const dialog = await openNew(user);
    await fillClaude(user, dialog);

    submitTwice(within(dialog).getByRole('button', { name: 'Add bill' }).closest('form')!);

    expect(await within(dialog).findByRole('button', { name: 'Adding bill…' })).toBeDisabled();
    expect(requestsTo(fetchMock, URLS.createBill)).toHaveLength(1);
    pending.resolve(jsonResponse(201, { ...CLAUDE_BILL, id: 'bill-new' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('says the accounts did not load, with Try again, while the rest of the form works', async () => {
    const user = userEvent.setup();
    let failing = true;
    mockApi({
      ...server().routes,
      [URLS.accounts]: () =>
        failing
          ? jsonResponse(500, { error: 'internal' })
          : jsonResponse(200, [
              {
                id: 'acc-usd',
                name: 'Kapital USD',
                type: 'bank',
                currency: 'USD',
                balanceMinor: 0,
                archived: false,
              },
            ]),
    });
    renderBills();
    const dialog = await openNew(user);

    expect(await within(dialog).findByText('Couldn’t load your accounts.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Name')).toBeInTheDocument();
    failing = false;
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(within(dialog).getByLabelText('Default account')).toBeInTheDocument());
  });

  it('says the categories did not load, with Try again, when they failed', async () => {
    const user = userEvent.setup();
    let failing = true;
    mockApi({
      ...server().routes,
      [URLS.categories]: () =>
        failing ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, [SUBSCRIPTIONS]),
    });
    renderBills();
    await findRow('Claude');
    const dialog = await openSheet(user, 'Add bill', 'Add bill');

    expect(await within(dialog).findByText('Couldn’t load your categories.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Add bill' })).not.toBeInTheDocument();
    failing = false;
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }));

    expect(await within(dialog).findByLabelText('Category')).toBeInTheDocument();
  });

  it('works from the keyboard: Enter saves, arrows pick Monthly or Yearly, Escape closes', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.createBill]: jsonResponse(201, { ...CLAUDE_BILL, id: 'bill-new' }),
    });
    renderBills();
    const dialog = await openNew(user);

    within(dialog).getByRole('radio', { name: 'Monthly' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(within(dialog).getByRole('radio', { name: 'Yearly' })).toBeChecked();
    expect(within(dialog).getByLabelText('Due month')).toBeInTheDocument();
    await user.keyboard('{ArrowLeft}');
    expect(within(dialog).getByRole('radio', { name: 'Monthly' })).toBeChecked();

    await fillClaude(user, dialog);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(requestsTo(fetchMock, URLS.createBill)).toHaveLength(1));
  });

  it('closes on Escape without sending anything and returns focus to the Add bill button', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(server().routes);
    renderBills();
    await openNew(user);

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Add bill' })).toHaveFocus();
    expect(requestsTo(fetchMock, URLS.createBill)).toHaveLength(0);
  });
});

describe('Typing while a save is in flight', () => {
  const body = {
    open: async (user: User) => {
      await findRow('Claude');
      return openBillSheet(user, 'Add bill', 'Add bill');
    },
  };

  it('still finishes a new bill: the toast shows and the sheet closes', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    mockApi({ ...server().routes, [URLS.createBill]: () => pending.promise });
    renderBills();
    const dialog = await body.open(user);
    await fillClaude(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));
    expect(await within(dialog).findByRole('button', { name: /…$/ })).toBeDisabled();

    await user.type(within(dialog).getByLabelText('Name'), '5');
    pending.resolve(jsonResponse(201, { ...CLAUDE_BILL, id: 'bill-new' }));

    expect(await screen.findByText('Bill added')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows the failure of a new bill inline and sends again on the next Add bill', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    let calls = 0;
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.createBill]: () => (++calls === 1 ? pending.promise : jsonResponse(500, { error: 'internal' })),
    });
    renderBills();
    const dialog = await body.open(user);
    await fillClaude(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));
    expect(await within(dialog).findByRole('button', { name: /…$/ })).toBeDisabled();

    await user.type(within(dialog).getByLabelText('Name'), '5');
    pending.resolve(jsonResponse(500, { error: 'internal' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Couldn’t save. Try again.');
    expect(screen.getByRole('dialog', { name: 'Add bill' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));
    await waitFor(() => expect(requestsTo(fetchMock, URLS.createBill)).toHaveLength(2));
  });
});
