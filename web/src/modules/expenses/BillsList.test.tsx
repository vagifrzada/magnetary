import type { BillView, CategoryView } from '@board/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deferred,
  jsonResponse,
  listServer,
  mockApi,
  requestsTo,
  TOO_LARGE_AMOUNT,
  type Route,
} from '../../test-utils';
import { CATEGORIES, EATING_OUT, GIFTS, GROCERIES, SALARY, SUBSCRIPTIONS } from '../money/settings/settingsFixtures';
import { BILLS, billsRoutes, CLAUDE_BILL, GYM_BILL, INSURANCE_BILL, renderBills, URLS } from './billFixtures';

afterEach(() => {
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
  const bills = listServer<BillView>(BILLS);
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

describe('Bills list states', () => {
  it('shows a quiet skeleton with the section marked busy while the list loads', async () => {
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

  it('tells a new owner what to do when there are no bills', async () => {
    mockApi(billsRoutes({ [URLS.bills]: jsonResponse(200, []) }));
    renderBills();

    expect(await screen.findByText('No bills yet. Add the ones you pay every month.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New bill' })).toBeInTheDocument();
  });
});

describe('Bills list', () => {
  it('lists bills that are on first, then those that are off, each with its amount and schedule', async () => {
    mockApi(billsRoutes({ [URLS.bills]: jsonResponse(200, [GYM_BILL, CLAUDE_BILL, INSURANCE_BILL]) }));
    renderBills();

    await findRow('Claude');
    const rows = within(screen.getByRole('list', { name: 'Bills' })).getAllByRole('listitem');
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual(['Claude', 'Car insurance', 'Gym']);

    const claude = await findRow('Claude');
    expect(within(claude).getByText('$100.00')).toBeInTheDocument();
    expect(within(claude).getByText('Monthly on the 1st')).toBeInTheDocument();
    expect(within(claude).queryByText('Off')).not.toBeInTheDocument();
    const insurance = await findRow('Car insurance');
    expect(within(insurance).getByText('450.00 ₼')).toBeInTheDocument();
    expect(within(insurance).getByText('Yearly on Mar 15')).toBeInTheDocument();
    const gym = await findRow('Gym');
    expect(within(gym).getByText('Monthly on the 31st')).toBeInTheDocument();
    expect(within(gym).getByText('Off')).toBeInTheDocument();
  });

  it('refreshes the board, the bills and the checklist after saving a bill', async () => {
    const user = userEvent.setup();
    mockApi({
      ...server().routes,
      [URLS.patchBill('bill-claude')]: jsonResponse(200, CLAUDE_BILL),
    });
    const { client } = renderBills();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await findRow('Claude');
    const dialog = await openBillSheet(user, 'Edit Claude', 'Edit bill');

    await user.type(within(dialog).getByLabelText('Name'), '2');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await screen.findByText('Bill saved');
    const keys = invalidate.mock.calls.map(([filter]) => filter?.queryKey);
    expect(keys).toContainEqual(['board']);
    expect(keys).toContainEqual(['bills']);
    expect(keys).toContainEqual(['checklist']);
  });
});

describe('New bill', () => {
  async function openNew(user: User) {
    await findRow('Claude');
    return openBillSheet(user, 'New bill', 'New bill');
  }

  function optionsOf(select: HTMLElement) {
    return within(select)
      .getAllByRole('option')
      .map((option) => option.textContent);
  }

  async function fillClaude(user: User, dialog: HTMLElement) {
    await user.type(within(dialog).getByLabelText('Name'), '  Claude ');
    await user.type(within(dialog).getByLabelText('Amount'), '100');
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'Subscriptions');
    await user.type(within(dialog).getByLabelText('Due day'), '1');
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

  it('creates a monthly bill, says so, closes and lists it', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.createBill]: () => {
        const created = { ...CLAUDE_BILL, id: 'bill-new', name: 'Netflix' };
        state.bills.add(created);
        return jsonResponse(201, created);
      },
    });
    renderBills();
    const dialog = await openNew(user);

    await fillClaude(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(await screen.findByText('Bill added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.createBill)).toEqual([
      {
        id: expect.any(String),
        name: 'Claude',
        amount: '100.00',
        currency: 'USD',
        categoryId: 'cat-subscriptions',
        accountId: null,
        schedule: { kind: 'monthly', day: 1 },
      },
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await findRow('Netflix')).toBeInTheDocument();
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
    expect(within(dialog).getByLabelText('Amount')).toHaveAccessibleDescription('Enter an amount like 100.00.');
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

    expect(within(dialog).getByLabelText('Amount')).toHaveAccessibleDescription('Enter an amount like 100.00.');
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

  it('shows server messages next to the fields they belong to (400 validation)', async () => {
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
    expect(screen.getByRole('dialog', { name: 'New bill' })).toBeInTheDocument();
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
    const dialog = await openSheet(user, 'New bill', 'New bill');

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

  it('closes on Escape without sending anything and returns focus to the New bill button', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(server().routes);
    renderBills();
    await openNew(user);

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'New bill' })).toHaveFocus();
    expect(requestsTo(fetchMock, URLS.createBill)).toHaveLength(0);
  });
});

describe('Edit bill', () => {
  async function openEdit(user: User, name: string) {
    await findRow(name);
    return openBillSheet(user, `Edit ${name}`, 'Edit bill');
  }

  it('starts from the current values, with an Active switch', async () => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderBills();
    const dialog = await openEdit(user, 'Car insurance');

    expect(within(dialog).getByLabelText('Name')).toHaveValue('Car insurance');
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('450.00');
    expect(within(dialog).getByLabelText('Currency')).toHaveValue('AZN');
    expect(within(dialog).getByLabelText('Category')).toHaveValue('cat-subscriptions');
    await waitFor(() => expect(within(dialog).getByLabelText('Default account')).toHaveValue('acc-azn'));
    expect(within(dialog).getByRole('radio', { name: 'Yearly' })).toBeChecked();
    expect(within(dialog).getByLabelText('Due day')).toHaveValue('15');
    expect(within(dialog).getByLabelText('Due month')).toHaveValue('3');
    expect(within(dialog).getByRole('switch', { name: 'Active' })).toBeChecked();
  });

  it('sends only the fields that changed', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.patchBill('bill-claude')]: () => {
        state.bills.update('bill-claude', { amountMinor: 12000 });
        return jsonResponse(200, { ...CLAUDE_BILL, amountMinor: 12000 });
      },
    });
    renderBills();
    const dialog = await openEdit(user, 'Claude');

    await user.clear(within(dialog).getByLabelText('Amount'));
    await user.type(within(dialog).getByLabelText('Amount'), '120');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Bill saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))).toEqual([{ amount: '120.00' }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await within(await findRow('Claude')).findByText('$120.00')).toBeInTheDocument();
  });

  it('switches a yearly bill to monthly and sends the schedule whole', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchBill('bill-insurance')]: jsonResponse(200, INSURANCE_BILL),
    });
    renderBills();
    const dialog = await openEdit(user, 'Car insurance');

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
      ...server().routes,
      [URLS.patchBill('bill-claude')]: jsonResponse(200, CLAUDE_BILL),
    });
    renderBills();
    const dialog = await openEdit(user, 'Claude');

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
      ...server().routes,
      [URLS.patchBill('bill-insurance')]: jsonResponse(200, INSURANCE_BILL),
    });
    renderBills();
    const dialog = await openEdit(user, 'Car insurance');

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
      ...server().routes,
      [URLS.patchBill('bill-insurance')]: jsonResponse(200, INSURANCE_BILL),
    });
    renderBills();
    const dialog = await openEdit(user, 'Car insurance');
    await waitFor(() => expect(within(dialog).getByLabelText('Default account')).toHaveValue('acc-azn'));

    await user.selectOptions(within(dialog).getByLabelText('Default account'), 'No default account');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.patchBill('bill-insurance'))).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.patchBill('bill-insurance'))[0]).toEqual({ accountId: null });
  });

  it('switches a bill that is off back on with the Active switch', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.patchBill('bill-gym')]: () => {
        state.bills.update('bill-gym', { on: true, activeFrom: '2027-01-01' });
        return jsonResponse(200, { ...GYM_BILL, on: true, activeFrom: '2027-01-01' });
      },
    });
    renderBills();
    const dialog = await openEdit(user, 'Gym');

    expect(within(dialog).getByRole('switch', { name: 'Active' })).not.toBeChecked();
    await user.click(within(dialog).getByRole('switch', { name: 'Active' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Bill saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patchBill('bill-gym'))).toEqual([{ on: true }]);
    await waitFor(() =>
      expect(within(screen.getByRole('listitem', { name: 'Gym' })).queryByText('Off')).not.toBeInTheDocument(),
    );
  });

  it('switches a bill off with the Active switch from the keyboard', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchBill('bill-claude')]: jsonResponse(200, CLAUDE_BILL),
    });
    renderBills();
    const dialog = await openEdit(user, 'Claude');

    within(dialog).getByRole('switch', { name: 'Active' }).focus();
    await user.keyboard(' ');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))[0]).toEqual({ on: false });
  });

  it('keeps a category that has been archived since, marked as archived, and does not resend it', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchBill('bill-gym')]: jsonResponse(200, GYM_BILL),
    });
    renderBills();
    const dialog = await openEdit(user, 'Gym');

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
      ...server().routes,
      [URLS.accounts]: jsonResponse(200, [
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
    const dialog = await openEdit(user, 'Car insurance');

    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'Archived account' })).toBeInTheDocument());
    expect(within(dialog).getByLabelText('Default account')).toHaveValue('acc-azn');
  });

  it('closes without a request when nothing changed', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(server().routes);
    renderBills();
    const dialog = await openEdit(user, 'Claude');

    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(0);
  });

  it.each([
    ['404 not_found', jsonResponse(404, { error: 'not_found' }), 'That account no longer exists.'],
    ...FAILURES,
  ])('keeps the sheet open and explains a failure (%s)', async (_name, failure, message) => {
    const user = userEvent.setup();
    mockApi({ ...server().routes, [URLS.patchBill('bill-claude')]: failure });
    renderBills();
    const dialog = await openEdit(user, 'Claude');

    await user.type(within(dialog).getByLabelText('Name'), '2');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('dialog', { name: 'Edit bill' })).toBeInTheDocument();
  });

  it('sends one request for a double tap and shows the saving state', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchBill('bill-claude')]: () => pending.promise,
    });
    renderBills();
    const dialog = await openEdit(user, 'Claude');
    await user.type(within(dialog).getByLabelText('Name'), '2');

    submitTwice(within(dialog).getByRole('button', { name: 'Save' }).closest('form')!);

    expect(await within(dialog).findByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))).toHaveLength(1);
    pending.resolve(jsonResponse(200, CLAUDE_BILL));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('Typing while a save is in flight', () => {
  type Case = {
    name: string;
    open: (user: User) => Promise<HTMLElement>;
    /** Types what the form needs, then returns the field to keep typing in. */
    fill: (user: User, dialog: HTMLElement) => Promise<HTMLElement>;
    button: string;
    route: string;
    done: unknown;
    toast: string;
    dialogName: string;
  };

  const typeInName = async (user: User, dialog: HTMLElement) => {
    await user.type(within(dialog).getByLabelText('Name'), '2');
    return within(dialog).getByLabelText('Name');
  };

  const cases: Case[] = [
    {
      name: 'a new bill',
      open: async (user) => {
        await findRow('Claude');
        return openBillSheet(user, 'New bill', 'New bill');
      },
      fill: async (user, dialog) => {
        await user.type(within(dialog).getByLabelText('Name'), 'Claude');
        await user.type(within(dialog).getByLabelText('Amount'), '100');
        await user.selectOptions(within(dialog).getByLabelText('Category'), 'Subscriptions');
        await user.type(within(dialog).getByLabelText('Due day'), '1');
        return within(dialog).getByLabelText('Name');
      },
      button: 'Add bill',
      route: URLS.createBill,
      done: { ...CLAUDE_BILL, id: 'bill-new' },
      toast: 'Bill added',
      dialogName: 'New bill',
    },
    {
      name: 'a bill edit',
      open: async (user) => {
        await findRow('Claude');
        return openBillSheet(user, 'Edit Claude', 'Edit bill');
      },
      fill: typeInName,
      button: 'Save',
      route: URLS.patchBill('bill-claude'),
      done: CLAUDE_BILL,
      toast: 'Bill saved',
      dialogName: 'Edit bill',
    },
  ];

  it.each(cases)(
    'still finishes $name: the toast shows and the sheet closes',
    async ({ open, fill, button, route, done, toast }) => {
      const user = userEvent.setup();
      const pending = deferred();
      mockApi({ ...server().routes, [route]: () => pending.promise });
      renderBills();
      const dialog = await open(user);
      const field = await fill(user, dialog);
      await user.click(within(dialog).getByRole('button', { name: button }));
      expect(await within(dialog).findByRole('button', { name: /…$/ })).toBeDisabled();

      await user.type(field, '5');
      pending.resolve(jsonResponse(200, done));

      expect(await screen.findByText(toast)).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    },
  );

  it.each(cases)(
    'shows the failure of $name inline and sends again on the next Save',
    async ({ open, fill, button, route, dialogName }) => {
      const user = userEvent.setup();
      const pending = deferred();
      let calls = 0;
      const fetchMock = mockApi({
        ...server().routes,
        [route]: () => (++calls === 1 ? pending.promise : jsonResponse(500, { error: 'internal' })),
      });
      renderBills();
      const dialog = await open(user);
      const field = await fill(user, dialog);
      await user.click(within(dialog).getByRole('button', { name: button }));
      expect(await within(dialog).findByRole('button', { name: /…$/ })).toBeDisabled();

      await user.type(field, '5');
      pending.resolve(jsonResponse(500, { error: 'internal' }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent('Couldn’t save. Try again.');
      expect(screen.getByRole('dialog', { name: dialogName })).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: button }));
      await waitFor(() => expect(requestsTo(fetchMock, route)).toHaveLength(2));
    },
  );
});
