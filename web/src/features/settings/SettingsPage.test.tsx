import type { BillView, CategoryView } from '@board/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi, TOO_LARGE_AMOUNT, type Route } from '../../test-utils';
import { deferred, requestsTo } from '../board/boardFixtures';
import {
  BILLS,
  CATEGORIES,
  CLAUDE_BILL,
  EATING_OUT,
  GIFTS,
  GROCERIES,
  GYM_BILL,
  INSURANCE_BILL,
  listServer,
  renderSettings,
  SALARY,
  settingsRoutes,
  SUBSCRIPTIONS,
  URLS,
} from './settingsFixtures';

afterEach(() => {
  vi.unstubAllGlobals();
});

const OFFLINE = "You're offline. Try again when you're back online.";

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

/** The page's lists, answering as the server would after a change. */
function server() {
  const categories = listServer<CategoryView>(CATEGORIES);
  const bills = listServer<BillView>(BILLS);
  return {
    categories,
    bills,
    routes: settingsRoutes({ [URLS.categories]: categories.route, [URLS.bills]: bills.route }),
  };
}

const FAILURES: [string, Route, string][] = [
  ['500', jsonResponse(500, { error: 'internal' }), "Couldn't save. Try again."],
  ['a network failure', new Error('offline'), OFFLINE],
  [
    '503 rates_missing',
    jsonResponse(503, { error: 'rates_missing' }),
    "Exchange rates aren't loaded yet. Try again in a minute.",
  ],
];

describe('SettingsPage states', () => {
  it('shows a quiet skeleton with each section marked busy while its list loads', async () => {
    const categories = deferred();
    const bills = deferred();
    mockApi(
      settingsRoutes({
        [URLS.categories]: () => categories.promise,
        [URLS.bills]: () => bills.promise,
      }),
    );
    const { container } = renderSettings();

    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(2);
    expect(screen.queryByText('No categories yet.')).not.toBeInTheDocument();
    expect(screen.queryByText(/No bills yet/)).not.toBeInTheDocument();

    categories.resolve(jsonResponse(200, CATEGORIES));
    bills.resolve(jsonResponse(200, BILLS));
    expect(await findRow('Groceries')).toBeInTheDocument();
    expect(await findRow('Claude')).toBeInTheDocument();
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('says the categories did not load, keeps the bills, and loads them on Try again', async () => {
    const user = userEvent.setup();
    let failing = true;
    mockApi(
      settingsRoutes({
        [URLS.categories]: () =>
          failing ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, CATEGORIES),
      }),
    );
    renderSettings();

    expect(await screen.findByText("Couldn't load your categories.")).toBeInTheDocument();
    expect(await findRow('Claude')).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load your bills.")).not.toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await findRow('Groceries')).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load your categories.")).not.toBeInTheDocument();
  });

  it('says the bills did not load, keeps the categories, and loads them on Try again', async () => {
    const user = userEvent.setup();
    let failing = true;
    mockApi(
      settingsRoutes({
        [URLS.bills]: () =>
          failing ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, BILLS),
      }),
    );
    renderSettings();

    expect(await screen.findByText("Couldn't load your bills.")).toBeInTheDocument();
    expect(await findRow('Groceries')).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await findRow('Claude')).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load your bills.")).not.toBeInTheDocument();
  });

  it('says both did not load when the network fails', async () => {
    mockApi(
      settingsRoutes({
        [URLS.categories]: new Error('offline'),
        [URLS.bills]: new Error('offline'),
      }),
    );
    renderSettings();

    expect(await screen.findByText("Couldn't load your categories.")).toBeInTheDocument();
    expect(await screen.findByText("Couldn't load your bills.")).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(2);
  });

  it('tells a new owner what to do when there are no categories and no bills', async () => {
    mockApi(
      settingsRoutes({
        [URLS.categories]: jsonResponse(200, []),
        [URLS.bills]: jsonResponse(200, []),
      }),
    );
    renderSettings();

    expect(await screen.findByText('No categories yet.')).toBeInTheDocument();
    expect(
      await screen.findByText('No bills yet. Add the ones you pay every month.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New category' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New bill' })).toBeInTheDocument();
  });

  it('counts only the system category as no categories at all', async () => {
    mockApi(settingsRoutes({ [URLS.categories]: jsonResponse(200, [CATEGORIES[4]]) }));
    renderSettings();

    expect(await screen.findByText('No categories yet.')).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'Unrecorded' })).not.toBeInTheDocument();
  });
});

describe('Categories and limits list', () => {
  it('groups expense and income categories, leaves out the system one, and shows each limit', async () => {
    mockApi(server().routes);
    renderSettings();

    await findRow('Groceries');
    const expenses = screen.getByRole('list', { name: 'Expenses' });
    const income = screen.getByRole('list', { name: 'Income' });
    expect(
      within(expenses)
        .getAllByRole('listitem')
        .map((row) => row.getAttribute('aria-label')),
    ).toEqual(['Groceries', 'Eating out', 'Subscriptions']);
    expect(
      within(income)
        .getAllByRole('listitem')
        .map((row) => row.getAttribute('aria-label')),
    ).toEqual(['Salary']);
    expect(screen.queryByRole('listitem', { name: 'Unrecorded' })).not.toBeInTheDocument();
    expect(within(await findRow('Groceries')).getByText('Limit 500.00 ₼')).toBeInTheDocument();
    expect(within(await findRow('Eating out')).getByText('No limit')).toBeInTheDocument();
    expect(within(await findRow('Salary')).queryByText(/limit/i)).not.toBeInTheDocument();
  });

  it('keeps archived categories in a collapsed group that opens with Unarchive', async () => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderSettings();
    await findRow('Groceries');

    const toggle = screen.getByRole('button', { name: 'Archived (1)' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listitem', { name: 'Gifts' })).not.toBeInTheDocument();

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const gifts = await findRow('Gifts');
    expect(within(gifts).getByRole('button', { name: 'Unarchive Gifts' })).toBeInTheDocument();
    expect(within(gifts).queryByRole('button', { name: 'Edit Gifts' })).not.toBeInTheDocument();
    await user.click(toggle);
    expect(screen.queryByRole('listitem', { name: 'Gifts' })).not.toBeInTheDocument();
  });

  it('opens and closes the archived group from the keyboard', async () => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderSettings();
    await findRow('Groceries');

    screen.getByRole('button', { name: 'Archived (1)' }).focus();
    await user.keyboard('{Enter}');
    expect(await findRow('Gifts')).toBeInTheDocument();
    await user.keyboard(' ');
    expect(screen.queryByRole('listitem', { name: 'Gifts' })).not.toBeInTheDocument();
  });

  it('has no archived group when nothing is archived', async () => {
    mockApi(settingsRoutes({ [URLS.categories]: jsonResponse(200, [GROCERIES, SALARY]) }));
    renderSettings();

    await findRow('Groceries');
    expect(screen.queryByRole('button', { name: /^Archived/ })).not.toBeInTheDocument();
  });

  it('unarchives a category, says so, and files it with the active ones again', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.patchCategory('cat-gifts')]: () => {
        state.categories.update('cat-gifts', { archived: false });
        return jsonResponse(200, { ...GIFTS, archived: false });
      },
    });
    renderSettings();
    await findRow('Groceries');
    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));

    await user.click(await screen.findByRole('button', { name: 'Unarchive Gifts' }));

    expect(await screen.findByText('Category unarchived')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patchCategory('cat-gifts'))).toEqual([{ archived: false }]);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /^Archived/ })).not.toBeInTheDocument(),
    );
    expect(
      within(screen.getByRole('list', { name: 'Expenses' })).getByRole('listitem', {
        name: 'Gifts',
      }),
    ).toBeInTheDocument();
  });

  it('says it could not unarchive when the request fails', async () => {
    const user = userEvent.setup();
    mockApi({
      ...server().routes,
      [URLS.patchCategory('cat-gifts')]: jsonResponse(500, { error: 'internal' }),
    });
    renderSettings();
    await findRow('Groceries');
    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));

    await user.click(await screen.findByRole('button', { name: 'Unarchive Gifts' }));

    expect(await within(await findRow('Gifts')).findByRole('alert')).toHaveTextContent(
      "Couldn't unarchive. Try again.",
    );
  });

  it('refreshes the board and the categories after a change', async () => {
    const user = userEvent.setup();
    mockApi({
      ...server().routes,
      [URLS.patchCategory('cat-gifts')]: jsonResponse(200, { ...GIFTS, archived: false }),
    });
    const { client } = renderSettings();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await findRow('Groceries');
    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));

    await user.click(await screen.findByRole('button', { name: 'Unarchive Gifts' }));

    await screen.findByText('Category unarchived');
    const keys = invalidate.mock.calls.map(([filter]) => filter?.queryKey);
    expect(keys).toContainEqual(['board']);
    expect(keys).toContainEqual(['categories']);
  });
});

describe('Edit category', () => {
  async function openEdit(user: User, name: string) {
    await findRow(name);
    return openSheet(user, `Edit ${name}`, 'Edit category');
  }

  it('starts from the current name and limit, with the limit currency picked', async () => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderSettings();
    const dialog = await openEdit(user, 'Groceries');

    expect(within(dialog).getByLabelText('Name')).toHaveValue('Groceries');
    expect(within(dialog).getByLabelText('Name')).toHaveFocus();
    expect(within(dialog).getByLabelText('Limit')).toHaveValue('500.00');
    expect(within(dialog).getByRole('radiogroup', { name: 'Limit currency' })).toBeInTheDocument();
    expect(within(dialog).getByRole('radio', { name: 'AZN' })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: 'USD' })).not.toBeChecked();
  });

  it('starts a category without a limit empty, with the selected currency picked', async () => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderSettings();
    const dialog = await openEdit(user, 'Eating out');

    expect(within(dialog).getByLabelText('Limit')).toHaveValue('');
    expect(within(dialog).getByRole('radio', { name: 'USD' })).toBeChecked();
    expect(within(dialog).queryByRole('button', { name: 'Remove limit' })).not.toBeInTheDocument();
  });

  it('sets a limit of 500 in USD and sends exactly the two limit fields', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.patchCategory('cat-eating-out')]: () => {
        state.categories.update('cat-eating-out', { limitMinor: 50000, limitCurrency: 'USD' });
        return jsonResponse(200, { ...EATING_OUT, limitMinor: 50000, limitCurrency: 'USD' });
      },
    });
    renderSettings();
    const dialog = await openEdit(user, 'Eating out');

    await user.type(within(dialog).getByLabelText('Limit'), '500');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Category saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patchCategory('cat-eating-out'))).toEqual([
      { limitAmount: '500.00', limitCurrency: 'USD' },
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(
      await within(await findRow('Eating out')).findByText('Limit $500.00'),
    ).toBeInTheDocument();
  });

  it('takes a comma amount and the AZN choice', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchCategory('cat-eating-out')]: jsonResponse(200, EATING_OUT),
    });
    renderSettings();
    const dialog = await openEdit(user, 'Eating out');

    await user.click(within(dialog).getByRole('radio', { name: 'AZN' }));
    await user.type(within(dialog).getByLabelText('Limit'), '1 200,5');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(requestsTo(fetchMock, URLS.patchCategory('cat-eating-out'))).toHaveLength(1),
    );
    expect(requestsTo(fetchMock, URLS.patchCategory('cat-eating-out'))[0]).toEqual({
      limitAmount: '1200.50',
      limitCurrency: 'AZN',
    });
  });

  it('switches the limit currency with the arrow keys', async () => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderSettings();
    const dialog = await openEdit(user, 'Eating out');

    within(dialog).getByRole('radio', { name: 'USD' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(within(dialog).getByRole('radio', { name: 'AZN' })).toBeChecked();
    await user.keyboard('{ArrowLeft}');
    expect(within(dialog).getByRole('radio', { name: 'USD' })).toBeChecked();
  });

  it('sends both limit fields when only the amount changes', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchCategory('cat-groceries')]: jsonResponse(200, GROCERIES),
    });
    renderSettings();
    const dialog = await openEdit(user, 'Groceries');

    await user.clear(within(dialog).getByLabelText('Limit'));
    await user.type(within(dialog).getByLabelText('Limit'), '600');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(requestsTo(fetchMock, URLS.patchCategory('cat-groceries'))).toHaveLength(1),
    );
    expect(requestsTo(fetchMock, URLS.patchCategory('cat-groceries'))[0]).toEqual({
      limitAmount: '600.00',
      limitCurrency: 'AZN',
    });
  });

  it('renames a category and sends only the new name, trimmed', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.patchCategory('cat-groceries')]: () => {
        state.categories.update('cat-groceries', { name: 'Food' });
        return jsonResponse(200, { ...GROCERIES, name: 'Food' });
      },
    });
    renderSettings();
    const dialog = await openEdit(user, 'Groceries');

    await user.clear(within(dialog).getByLabelText('Name'));
    await user.type(within(dialog).getByLabelText('Name'), ' Food ');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Category saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patchCategory('cat-groceries'))).toEqual([{ name: 'Food' }]);
    expect(await findRow('Food')).toBeInTheDocument();
  });

  it('closes without a request when nothing changed', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(server().routes);
    renderSettings();
    const dialog = await openEdit(user, 'Groceries');

    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(0);
  });

  it('has no limit fields for an income category', async () => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderSettings();
    const dialog = await openEdit(user, 'Salary');

    expect(within(dialog).getByLabelText('Name')).toHaveValue('Salary');
    expect(within(dialog).queryByLabelText('Limit')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('radiogroup')).not.toBeInTheDocument();
  });

  it('removes the limit by sending both limit fields as null', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.patchCategory('cat-groceries')]: () => {
        state.categories.update('cat-groceries', { limitMinor: null, limitCurrency: null });
        return jsonResponse(200, { ...GROCERIES, limitMinor: null, limitCurrency: null });
      },
    });
    renderSettings();
    const dialog = await openEdit(user, 'Groceries');

    await user.click(within(dialog).getByRole('button', { name: 'Remove limit' }));

    expect(await screen.findByText('Limit removed')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patchCategory('cat-groceries'))).toEqual([
      { limitAmount: null, limitCurrency: null },
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await within(await findRow('Groceries')).findByText('No limit')).toBeInTheDocument();
  });

  it('removes the limit when the amount is cleared and saved', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchCategory('cat-groceries')]: jsonResponse(200, GROCERIES),
    });
    renderSettings();
    const dialog = await openEdit(user, 'Groceries');

    await user.clear(within(dialog).getByLabelText('Limit'));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Limit removed')).toBeInTheDocument();
    expect(screen.queryByText('Category saved')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(requestsTo(fetchMock, URLS.patchCategory('cat-groceries'))).toHaveLength(1),
    );
    expect(requestsTo(fetchMock, URLS.patchCategory('cat-groceries'))[0]).toEqual({
      limitAmount: null,
      limitCurrency: null,
    });
  });

  it('archives the category, says so, and moves it into the archived group', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.patchCategory('cat-eating-out')]: () => {
        state.categories.update('cat-eating-out', { archived: true });
        return jsonResponse(200, { ...EATING_OUT, archived: true });
      },
    });
    renderSettings();
    const dialog = await openEdit(user, 'Eating out');

    await user.click(within(dialog).getByRole('button', { name: 'Archive category' }));

    expect(await screen.findByText('Category archived')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patchCategory('cat-eating-out'))).toEqual([
      { archived: true },
    ]);
    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: 'Eating out' })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'Archived (2)' })).toBeInTheDocument();
  });

  it('asks for a name, and rejects one longer than 40 characters', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(server().routes);
    renderSettings();
    const dialog = await openEdit(user, 'Groceries');

    await user.clear(within(dialog).getByLabelText('Name'));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription('Enter a name.');
    expect(within(dialog).getByLabelText('Name')).toBeInvalid();

    await user.type(within(dialog).getByLabelText('Name'), 'x'.repeat(41));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription(
      'Use 40 characters or fewer.',
    );
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(0);
  });

  it.each(['abc', '0', '1.234', '-5', TOO_LARGE_AMOUNT])(
    'rejects the limit %s and clears the message when it is fixed',
    async (typed) => {
      const user = userEvent.setup();
      const fetchMock = mockApi(server().routes);
      renderSettings();
      const dialog = await openEdit(user, 'Eating out');

      await user.type(within(dialog).getByLabelText('Limit'), typed);
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));

      expect(within(dialog).getByLabelText('Limit')).toHaveAccessibleDescription(
        'Enter an amount like 500.00.',
      );
      expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(0);
      await user.clear(within(dialog).getByLabelText('Limit'));
      expect(within(dialog).getByLabelText('Limit')).not.toHaveAccessibleDescription();
    },
  );

  it('says the name is taken next to the name (409 duplicate_name)', async () => {
    const user = userEvent.setup();
    mockApi({
      ...server().routes,
      [URLS.patchCategory('cat-groceries')]: jsonResponse(409, { error: 'duplicate_name' }),
    });
    renderSettings();
    const dialog = await openEdit(user, 'Groceries');

    await user.type(within(dialog).getByLabelText('Name'), '2');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription(
        'A category with that name already exists.',
      ),
    );
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Edit category' })).toBeInTheDocument();
  });

  it('shows a server validation message next to the limit (400 validation)', async () => {
    const user = userEvent.setup();
    mockApi({
      ...server().routes,
      [URLS.patchCategory('cat-eating-out')]: jsonResponse(400, {
        error: 'validation',
        issues: [
          { path: ['limitAmount'], message: 'Use a positive number with up to 2 decimals.' },
        ],
      }),
    });
    renderSettings();
    const dialog = await openEdit(user, 'Eating out');

    await user.type(within(dialog).getByLabelText('Limit'), '5');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(within(dialog).getByLabelText('Limit')).toHaveAccessibleDescription(
        'Use a positive number with up to 2 decimals.',
      ),
    );
  });

  it.each([
    [
      '400 system_category',
      jsonResponse(400, { error: 'system_category' }),
      "That category can't be changed.",
    ],
    ['404 not_found', jsonResponse(404, { error: 'not_found' }), 'That category no longer exists.'],
    ...FAILURES,
  ])('keeps the sheet open and explains a failure (%s)', async (_name, failure, message) => {
    const user = userEvent.setup();
    mockApi({ ...server().routes, [URLS.patchCategory('cat-groceries')]: failure });
    renderSettings();
    const dialog = await openEdit(user, 'Groceries');

    await user.type(within(dialog).getByLabelText('Name'), '2');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('dialog', { name: 'Edit category' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Groceries2');
  });

  it('explains a failed archive and a failed limit removal inside the sheet', async () => {
    const user = userEvent.setup();
    mockApi({
      ...server().routes,
      [URLS.patchCategory('cat-groceries')]: jsonResponse(500, { error: 'internal' }),
    });
    renderSettings();
    const dialog = await openEdit(user, 'Groceries');

    await user.click(within(dialog).getByRole('button', { name: 'Archive category' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent("Couldn't save. Try again.");

    await user.click(within(dialog).getByRole('button', { name: 'Remove limit' }));
    await waitFor(() =>
      expect(within(dialog).getByRole('alert')).toHaveTextContent("Couldn't save. Try again."),
    );
  });

  it('sends one request for a double tap and shows the saving state', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchCategory('cat-groceries')]: () => pending.promise,
    });
    renderSettings();
    const dialog = await openEdit(user, 'Groceries');
    await user.type(within(dialog).getByLabelText('Name'), '2');

    submitTwice(within(dialog).getByRole('button', { name: 'Save' }).closest('form')!);

    expect(await within(dialog).findByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(requestsTo(fetchMock, URLS.patchCategory('cat-groceries'))).toHaveLength(1);
    pending.resolve(jsonResponse(200, GROCERIES));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('saves with Enter and closes on Escape with focus back on the row button', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchCategory('cat-groceries')]: jsonResponse(200, GROCERIES),
    });
    renderSettings();
    await openEdit(user, 'Groceries');

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Edit Groceries' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Edit Groceries' }));
    await user.keyboard('2{Enter}');
    await waitFor(() =>
      expect(requestsTo(fetchMock, URLS.patchCategory('cat-groceries'))).toHaveLength(1),
    );
    expect(requestsTo(fetchMock, URLS.patchCategory('cat-groceries'))[0]).toEqual({
      name: 'Groceries2',
    });
  });
});

describe('New category', () => {
  async function openNew(user: User) {
    return openSheet(user, 'New category', 'New category');
  }

  it('starts as an empty expense category in the selected currency', async () => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderSettings();
    const dialog = await openNew(user);

    expect(within(dialog).getByLabelText('Name')).toHaveValue('');
    expect(within(dialog).getByLabelText('Name')).toHaveFocus();
    expect(within(dialog).getByRole('radio', { name: 'Expense' })).toBeChecked();
    expect(within(dialog).getByLabelText('Limit')).toHaveValue('');
    expect(within(dialog).getByRole('radio', { name: 'USD' })).toBeChecked();
    expect(
      within(dialog).queryByRole('button', { name: 'Archive category' }),
    ).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Remove limit' })).not.toBeInTheDocument();
  });

  it('adds a category without a limit and lists it', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.createCategory]: () => {
        const created = { ...EATING_OUT, id: 'cat-new', name: 'Pets', position: 9 };
        state.categories.add(created);
        return jsonResponse(201, created);
      },
    });
    renderSettings();
    await findRow('Groceries');
    const dialog = await openNew(user);

    await user.type(within(dialog).getByLabelText('Name'), '  Pets ');
    await user.click(within(dialog).getByRole('button', { name: 'Add category' }));

    expect(await screen.findByText('Category added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.createCategory)).toEqual([{ name: 'Pets', kind: 'expense' }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await findRow('Pets')).toBeInTheDocument();
  });

  it('adds an expense category with a limit', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.createCategory]: jsonResponse(201, { ...EATING_OUT, id: 'cat-new' }),
    });
    renderSettings();
    const dialog = await openNew(user);

    await user.type(within(dialog).getByLabelText('Name'), 'Pets');
    await user.type(within(dialog).getByLabelText('Limit'), '80,50');
    await user.click(within(dialog).getByRole('radio', { name: 'AZN' }));
    await user.click(within(dialog).getByRole('button', { name: 'Add category' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.createCategory)).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.createCategory)[0]).toEqual({
      name: 'Pets',
      kind: 'expense',
      limitAmount: '80.50',
      limitCurrency: 'AZN',
    });
  });

  it('hides the limit for an income category and sends no limit', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.createCategory]: jsonResponse(201, { ...SALARY, id: 'cat-new' }),
    });
    renderSettings();
    const dialog = await openNew(user);

    await user.type(within(dialog).getByLabelText('Limit'), '80');
    await user.click(within(dialog).getByRole('radio', { name: 'Income' }));
    expect(within(dialog).queryByLabelText('Limit')).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Name'), 'Freelance');
    await user.click(within(dialog).getByRole('button', { name: 'Add category' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.createCategory)).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.createCategory)[0]).toEqual({
      name: 'Freelance',
      kind: 'income',
    });
  });

  it('asks for a name before sending anything', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(server().routes);
    renderSettings();
    const dialog = await openNew(user);

    await user.click(within(dialog).getByRole('button', { name: 'Add category' }));

    expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription('Enter a name.');
    expect(requestsTo(fetchMock, URLS.createCategory)).toHaveLength(0);
  });

  it('says the name is taken next to the name (409 duplicate_name)', async () => {
    const user = userEvent.setup();
    mockApi({
      ...server().routes,
      [URLS.createCategory]: jsonResponse(409, { error: 'duplicate_name' }),
    });
    renderSettings();
    const dialog = await openNew(user);

    await user.type(within(dialog).getByLabelText('Name'), 'Groceries');
    await user.click(within(dialog).getByRole('button', { name: 'Add category' }));

    await waitFor(() =>
      expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription(
        'A category with that name already exists.',
      ),
    );
    expect(screen.getByRole('dialog', { name: 'New category' })).toBeInTheDocument();
  });

  it.each(FAILURES)(
    'keeps the sheet open and explains a failure (%s)',
    async (_name, failure, message) => {
      const user = userEvent.setup();
      mockApi({ ...server().routes, [URLS.createCategory]: failure });
      renderSettings();
      const dialog = await openNew(user);

      await user.type(within(dialog).getByLabelText('Name'), 'Pets');
      await user.click(within(dialog).getByRole('button', { name: 'Add category' }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
      expect(within(dialog).getByLabelText('Name')).toHaveValue('Pets');
    },
  );

  it('sends one request for a double tap', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    const fetchMock = mockApi({ ...server().routes, [URLS.createCategory]: () => pending.promise });
    renderSettings();
    const dialog = await openNew(user);
    await user.type(within(dialog).getByLabelText('Name'), 'Pets');

    submitTwice(within(dialog).getByRole('button', { name: 'Add category' }).closest('form')!);

    expect(await within(dialog).findByRole('button', { name: 'Adding category…' })).toBeDisabled();
    expect(requestsTo(fetchMock, URLS.createCategory)).toHaveLength(1);
    pending.resolve(jsonResponse(201, { ...EATING_OUT, id: 'cat-new' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('works from the keyboard: Enter saves and arrows pick the kind', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.createCategory]: jsonResponse(201, { ...SALARY, id: 'cat-new' }),
    });
    renderSettings();
    const dialog = await openNew(user);

    await user.type(within(dialog).getByLabelText('Name'), 'Freelance');
    await user.tab();
    expect(within(dialog).getByRole('radio', { name: 'Expense' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(within(dialog).getByRole('radio', { name: 'Income' })).toBeChecked();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(requestsTo(fetchMock, URLS.createCategory)).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.createCategory)[0]).toMatchObject({
      name: 'Freelance',
      kind: 'income',
    });
  });
});

describe('Bills list', () => {
  it('lists active bills first, then paused ones, each with its amount and schedule', async () => {
    mockApi(
      settingsRoutes({ [URLS.bills]: jsonResponse(200, [GYM_BILL, CLAUDE_BILL, INSURANCE_BILL]) }),
    );
    renderSettings();

    await findRow('Claude');
    const rows = within(screen.getByRole('list', { name: 'Bills' })).getAllByRole('listitem');
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      'Claude',
      'Car insurance',
      'Gym',
    ]);

    const claude = await findRow('Claude');
    expect(within(claude).getByText('$100.00')).toBeInTheDocument();
    expect(within(claude).getByText('Monthly, day 1')).toBeInTheDocument();
    expect(within(claude).queryByText('Paused')).not.toBeInTheDocument();
    const insurance = await findRow('Car insurance');
    expect(within(insurance).getByText('450.00 ₼')).toBeInTheDocument();
    expect(within(insurance).getByText('Yearly, Mar 15')).toBeInTheDocument();
    const gym = await findRow('Gym');
    expect(within(gym).getByText('Monthly, day 31')).toBeInTheDocument();
    expect(within(gym).getByText('Paused')).toBeInTheDocument();
  });

  it('refreshes the board, the bills and the checklist after saving a bill', async () => {
    const user = userEvent.setup();
    mockApi({
      ...server().routes,
      [URLS.patchBill('bill-claude')]: jsonResponse(200, CLAUDE_BILL),
    });
    const { client } = renderSettings();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await findRow('Claude');
    await findRow('Groceries');
    const dialog = await openSheet(user, 'Edit Claude', 'Edit bill');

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
    await findRow('Groceries');
    return openSheet(user, 'New bill', 'New bill');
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
    renderSettings();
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
    renderSettings();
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
    renderSettings();
    const dialog = await openNew(user);

    await fillClaude(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(await screen.findByText('Bill added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.createBill)).toEqual([
      {
        name: 'Claude',
        amount: '100.00',
        currency: 'USD',
        categoryId: 'cat-subscriptions',
        accountId: null,
        cadence: 'monthly',
        dueDay: 1,
        dueMonth: null,
      },
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await findRow('Netflix')).toBeInTheDocument();
  });

  it('takes a comma amount, another currency and a default account', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.createBill]: jsonResponse(201, { ...CLAUDE_BILL, id: 'bill-new' }),
    });
    renderSettings();
    const dialog = await openNew(user);

    await fillClaude(user, dialog);
    await user.clear(within(dialog).getByLabelText('Amount'));
    await user.type(within(dialog).getByLabelText('Amount'), '89,90');
    await user.selectOptions(within(dialog).getByLabelText('Currency'), 'AZN');
    await waitFor(() =>
      expect(within(dialog).getByRole('option', { name: 'Pocket cash (AZN)' })).toBeInTheDocument(),
    );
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
    renderSettings();
    const dialog = await openNew(user);
    await fillClaude(user, dialog);

    await user.click(within(dialog).getByRole('radio', { name: 'Yearly' }));
    expect(within(dialog).getByLabelText('Due month')).toHaveValue('');
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(within(dialog).getByLabelText('Due month')).toHaveAccessibleDescription(
      "Pick the month it's due.",
    );
    expect(within(dialog).getByLabelText('Due month')).toBeInvalid();
    expect(requestsTo(fetchMock, URLS.createBill)).toHaveLength(0);

    await user.click(within(dialog).getByRole('radio', { name: 'Monthly' }));
    expect(within(dialog).queryByLabelText('Due month')).not.toBeInTheDocument();
  });

  it('creates a yearly bill with its due month', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.createBill]: jsonResponse(201, { ...INSURANCE_BILL, id: 'bill-new' }),
    });
    renderSettings();
    const dialog = await openNew(user);
    await fillClaude(user, dialog);

    await user.click(within(dialog).getByRole('radio', { name: 'Yearly' }));
    await user.selectOptions(within(dialog).getByLabelText('Due month'), 'March');
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.createBill)).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.createBill)[0]).toMatchObject({
      cadence: 'yearly',
      dueMonth: 3,
    });
  });

  it('asks for what is missing next to each field before sending anything', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(server().routes);
    renderSettings();
    const dialog = await openNew(user);

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription('Enter a name.');
    expect(within(dialog).getByLabelText('Amount')).toHaveAccessibleDescription(
      'Enter an amount like 100.00.',
    );
    expect(within(dialog).getByLabelText('Category')).toHaveAccessibleDescription(
      'Pick a category.',
    );
    expect(within(dialog).getByLabelText('Due day')).toHaveAccessibleDescription(
      'Enter a day from 1 to 31.',
    );
    expect(requestsTo(fetchMock, URLS.createBill)).toHaveLength(0);
  });

  it('shows the inline message for a pasted amount too large to store', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(server().routes);
    renderSettings();
    const dialog = await openNew(user);
    await fillClaude(user, dialog);
    await user.clear(within(dialog).getByLabelText('Amount'));
    await user.paste(TOO_LARGE_AMOUNT);

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(within(dialog).getByLabelText('Amount')).toHaveAccessibleDescription(
      'Enter an amount like 100.00.',
    );
    expect(requestsTo(fetchMock, URLS.createBill)).toHaveLength(0);
  });

  it.each(['0', '32', 'x', '1.5'])('rejects the due day %s', async (typed) => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderSettings();
    const dialog = await openNew(user);

    await user.type(within(dialog).getByLabelText('Due day'), typed);
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(within(dialog).getByLabelText('Due day')).toHaveAccessibleDescription(
      'Enter a day from 1 to 31.',
    );
  });

  it('rejects a name longer than 60 characters', async () => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderSettings();
    const dialog = await openNew(user);

    await user.type(within(dialog).getByLabelText('Name'), 'x'.repeat(61));
    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription(
      'Use 60 characters or fewer.',
    );
  });

  it('shows server messages next to the fields they belong to (400 validation)', async () => {
    const user = userEvent.setup();
    mockApi({
      ...server().routes,
      [URLS.createBill]: jsonResponse(400, {
        error: 'validation',
        issues: [
          { path: ['name'], message: 'Too small: expected string to have >=1 characters' },
          { path: ['dueDay'], message: 'Too big: expected int to be <=31' },
        ],
      }),
    });
    renderSettings();
    const dialog = await openNew(user);
    await fillClaude(user, dialog);

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    await waitFor(() =>
      expect(within(dialog).getByLabelText('Due day')).toHaveAccessibleDescription(
        'Too big: expected int to be <=31',
      ),
    );
    expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription(
      'Too small: expected string to have >=1 characters',
    );
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    [
      '400 unknown_category',
      jsonResponse(400, { error: 'unknown_category' }),
      'Category',
      'Pick an expense category.',
    ],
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
    renderSettings();
    const dialog = await openNew(user);
    await fillClaude(user, dialog);

    await user.click(within(dialog).getByRole('button', { name: 'Add bill' }));

    await waitFor(() =>
      expect(within(dialog).getByLabelText(field)).toHaveAccessibleDescription(message),
    );
    expect(screen.getByRole('dialog', { name: 'New bill' })).toBeInTheDocument();
  });

  it.each([
    ['404 not_found', jsonResponse(404, { error: 'not_found' }), 'That account no longer exists.'],
    ...FAILURES,
  ])('keeps the sheet open and explains a failure (%s)', async (_name, failure, message) => {
    const user = userEvent.setup();
    mockApi({ ...server().routes, [URLS.createBill]: failure });
    renderSettings();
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
    renderSettings();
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
    renderSettings();
    const dialog = await openNew(user);

    expect(await within(dialog).findByText("Couldn't load your accounts.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Name')).toBeInTheDocument();
    failing = false;
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }));

    await waitFor(() =>
      expect(within(dialog).getByLabelText('Default account')).toBeInTheDocument(),
    );
  });

  it('says the categories did not load, with Try again, when they failed', async () => {
    const user = userEvent.setup();
    let failing = true;
    mockApi({
      ...server().routes,
      [URLS.categories]: () =>
        failing ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, [SUBSCRIPTIONS]),
    });
    renderSettings();
    await findRow('Claude');
    const dialog = await openSheet(user, 'New bill', 'New bill');

    expect(await within(dialog).findByText("Couldn't load your categories.")).toBeInTheDocument();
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
    renderSettings();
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
    renderSettings();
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
    await findRow('Groceries');
    return openSheet(user, `Edit ${name}`, 'Edit bill');
  }

  it('starts from the current values, with an Active switch', async () => {
    const user = userEvent.setup();
    mockApi(server().routes);
    renderSettings();
    const dialog = await openEdit(user, 'Car insurance');

    expect(within(dialog).getByLabelText('Name')).toHaveValue('Car insurance');
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('450.00');
    expect(within(dialog).getByLabelText('Currency')).toHaveValue('AZN');
    expect(within(dialog).getByLabelText('Category')).toHaveValue('cat-subscriptions');
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Default account')).toHaveValue('acc-azn'),
    );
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
    renderSettings();
    const dialog = await openEdit(user, 'Claude');

    await user.clear(within(dialog).getByLabelText('Amount'));
    await user.type(within(dialog).getByLabelText('Amount'), '120');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Bill saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))).toEqual([{ amount: '120.00' }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await within(await findRow('Claude')).findByText('$120.00')).toBeInTheDocument();
  });

  it('switches a yearly bill to monthly and clears its due month with dueMonth null', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchBill('bill-insurance')]: jsonResponse(200, INSURANCE_BILL),
    });
    renderSettings();
    const dialog = await openEdit(user, 'Car insurance');

    await user.click(within(dialog).getByRole('radio', { name: 'Monthly' }));
    expect(within(dialog).queryByLabelText('Due month')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(requestsTo(fetchMock, URLS.patchBill('bill-insurance'))).toHaveLength(1),
    );
    expect(requestsTo(fetchMock, URLS.patchBill('bill-insurance'))[0]).toEqual({
      cadence: 'monthly',
      dueMonth: null,
    });
  });

  it('switches a monthly bill to yearly and needs the month', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchBill('bill-claude')]: jsonResponse(200, CLAUDE_BILL),
    });
    renderSettings();
    const dialog = await openEdit(user, 'Claude');

    await user.click(within(dialog).getByRole('radio', { name: 'Yearly' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByLabelText('Due month')).toHaveAccessibleDescription(
      "Pick the month it's due.",
    );
    expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))).toHaveLength(0);

    await user.selectOptions(within(dialog).getByLabelText('Due month'), 'June');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))).toHaveLength(1),
    );
    expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))[0]).toEqual({
      cadence: 'yearly',
      dueMonth: 6,
    });
  });

  it('changes the due month of a yearly bill', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchBill('bill-insurance')]: jsonResponse(200, INSURANCE_BILL),
    });
    renderSettings();
    const dialog = await openEdit(user, 'Car insurance');

    await user.selectOptions(within(dialog).getByLabelText('Due month'), 'April');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(requestsTo(fetchMock, URLS.patchBill('bill-insurance'))).toHaveLength(1),
    );
    expect(requestsTo(fetchMock, URLS.patchBill('bill-insurance'))[0]).toEqual({
      cadence: 'yearly',
      dueMonth: 4,
    });
  });

  it('clears the default account with null', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchBill('bill-insurance')]: jsonResponse(200, INSURANCE_BILL),
    });
    renderSettings();
    const dialog = await openEdit(user, 'Car insurance');
    await waitFor(() =>
      expect(within(dialog).getByLabelText('Default account')).toHaveValue('acc-azn'),
    );

    await user.selectOptions(
      within(dialog).getByLabelText('Default account'),
      'No default account',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(requestsTo(fetchMock, URLS.patchBill('bill-insurance'))).toHaveLength(1),
    );
    expect(requestsTo(fetchMock, URLS.patchBill('bill-insurance'))[0]).toEqual({ accountId: null });
  });

  it('resumes a paused bill with the Active switch', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.patchBill('bill-gym')]: () => {
        state.bills.update('bill-gym', { active: true });
        return jsonResponse(200, { ...GYM_BILL, active: true });
      },
    });
    renderSettings();
    const dialog = await openEdit(user, 'Gym');

    expect(within(dialog).getByRole('switch', { name: 'Active' })).not.toBeChecked();
    await user.click(within(dialog).getByRole('switch', { name: 'Active' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Bill saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patchBill('bill-gym'))).toEqual([{ active: true }]);
    await waitFor(() =>
      expect(
        within(screen.getByRole('listitem', { name: 'Gym' })).queryByText('Paused'),
      ).not.toBeInTheDocument(),
    );
  });

  it('pauses a bill with the Active switch from the keyboard', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchBill('bill-claude')]: jsonResponse(200, CLAUDE_BILL),
    });
    renderSettings();
    const dialog = await openEdit(user, 'Claude');

    within(dialog).getByRole('switch', { name: 'Active' }).focus();
    await user.keyboard(' ');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))).toHaveLength(1),
    );
    expect(requestsTo(fetchMock, URLS.patchBill('bill-claude'))[0]).toEqual({ active: false });
  });

  it('keeps a category that has been archived since, marked as archived, and does not resend it', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.patchBill('bill-gym')]: jsonResponse(200, GYM_BILL),
    });
    renderSettings();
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
    renderSettings();
    const dialog = await openEdit(user, 'Car insurance');

    await waitFor(() =>
      expect(within(dialog).getByRole('option', { name: 'Archived account' })).toBeInTheDocument(),
    );
    expect(within(dialog).getByLabelText('Default account')).toHaveValue('acc-azn');
  });

  it('closes without a request when nothing changed', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(server().routes);
    renderSettings();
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
    renderSettings();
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
    renderSettings();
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
      name: 'a category edit',
      open: (user) =>
        findRow('Groceries').then(() => openSheet(user, 'Edit Groceries', 'Edit category')),
      fill: typeInName,
      button: 'Save',
      route: URLS.patchCategory('cat-groceries'),
      done: GROCERIES,
      toast: 'Category saved',
      dialogName: 'Edit category',
    },
    {
      name: 'a new category',
      open: (user) => openSheet(user, 'New category', 'New category'),
      fill: typeInName,
      button: 'Add category',
      route: URLS.createCategory,
      done: { ...EATING_OUT, id: 'cat-new', name: 'Pets' },
      toast: 'Category added',
      dialogName: 'New category',
    },
    {
      name: 'a new bill',
      open: async (user) => {
        await findRow('Claude');
        await findRow('Groceries');
        return openSheet(user, 'New bill', 'New bill');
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
        await findRow('Groceries');
        return openSheet(user, 'Edit Claude', 'Edit bill');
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
      renderSettings();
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
      renderSettings();
      const dialog = await open(user);
      const field = await fill(user, dialog);
      await user.click(within(dialog).getByRole('button', { name: button }));
      expect(await within(dialog).findByRole('button', { name: /…$/ })).toBeDisabled();

      await user.type(field, '5');
      pending.resolve(jsonResponse(500, { error: 'internal' }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        "Couldn't save. Try again.",
      );
      expect(screen.getByRole('dialog', { name: dialogName })).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: button }));
      await waitFor(() => expect(requestsTo(fetchMock, route)).toHaveLength(2));
    },
  );
});

describe('Log out', () => {
  const LOGOUT = 'POST /api/auth/logout';

  it('ends the session, forgets every loaded list and goes to the login page', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(settingsRoutes({ [LOGOUT]: jsonResponse(204) }));
    const { client } = renderSettings();
    await findRow('Groceries');
    expect(client.getQueryCache().getAll().length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Log out' }));

    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(requestsTo(fetchMock, LOGOUT)).toHaveLength(1);
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it('goes to the login page when the session had already ended', async () => {
    const user = userEvent.setup();
    mockApi(settingsRoutes({ [LOGOUT]: jsonResponse(401, { error: 'unauthorized' }) }));
    renderSettings();

    await user.click(await screen.findByRole('button', { name: 'Log out' }));

    expect(await screen.findByText('Login page')).toBeInTheDocument();
  });

  it('stays and says so when the server cannot be reached', async () => {
    const user = userEvent.setup();
    mockApi(settingsRoutes({ [LOGOUT]: new Error('offline') }));
    renderSettings();

    await user.click(await screen.findByRole('button', { name: 'Log out' }));

    expect(await screen.findByText("Couldn't log out. Try again.")).toBeInTheDocument();
    expect(screen.queryByText('Login page')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeEnabled();
  });
});
