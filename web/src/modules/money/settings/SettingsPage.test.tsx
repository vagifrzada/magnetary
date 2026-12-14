import type { CategoryView } from '@magnetary/shared';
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
} from '../../../test-utils';
import {
  CATEGORIES,
  EATING_OUT,
  GIFTS,
  GROCERIES,
  renderSettings,
  SALARY,
  settingsRoutes,
  SUBSCRIPTIONS,
  URLS,
} from './settingsFixtures';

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

/** The page's lists, answering as the server would after a change. */
function server() {
  const categories = listServer<CategoryView>(CATEGORIES);
  return {
    categories,
    routes: settingsRoutes({ [URLS.categories]: categories.route }),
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

describe('SettingsPage states', () => {
  it('shows a quiet skeleton with the section marked busy while its list loads', async () => {
    const categories = deferred();
    mockApi(settingsRoutes({ [URLS.categories]: () => categories.promise }));
    const { container } = renderSettings();

    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
    expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(1);
    expect(screen.queryByText('No categories yet.')).not.toBeInTheDocument();

    categories.resolve(jsonResponse(200, CATEGORIES));
    expect(await findRow('Groceries')).toBeInTheDocument();
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('says the categories did not load and loads them on Try again', async () => {
    const user = userEvent.setup();
    let failing = true;
    mockApi(
      settingsRoutes({
        [URLS.categories]: () => (failing ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, CATEGORIES)),
      }),
    );
    renderSettings();

    expect(await screen.findByText('Couldn’t load your categories.')).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await findRow('Groceries')).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t load your categories.')).not.toBeInTheDocument();
  });

  it('says the categories did not load when the network fails', async () => {
    mockApi(settingsRoutes({ [URLS.categories]: new Error('offline') }));
    renderSettings();

    expect(await screen.findByText('Couldn’t load your categories.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('tells a new owner what to do when there are no categories', async () => {
    mockApi(settingsRoutes({ [URLS.categories]: jsonResponse(200, []) }));
    renderSettings();

    expect(await screen.findByText('No categories yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New category' })).toBeInTheDocument();
  });

  it('counts only the system category as no categories at all', async () => {
    mockApi(settingsRoutes({ [URLS.categories]: jsonResponse(200, [CATEGORIES[4]]) }));
    renderSettings();

    expect(await screen.findByText('No categories yet.')).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'Unrecorded' })).not.toBeInTheDocument();
  });

  it('has no bills section', async () => {
    mockApi(settingsRoutes());
    renderSettings();

    await findRow('Groceries');
    expect(screen.queryByRole('heading', { name: 'Bills' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New bill' })).not.toBeInTheDocument();
    expect(screen.queryByText(/bills/i)).not.toBeInTheDocument();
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

  it('puts the list in one white tile and draws no limit bar, since it knows no spending', async () => {
    mockApi(server().routes);
    renderSettings();

    const tile = (await screen.findByRole('heading', { name: 'Categories & limits' })).closest('section')!;
    expect(tile).toHaveClass('bg-white', 'rounded-[26px]');
    expect(within(await findRow('Groceries')).getByText('Limit 500.00 ₼')).toBeInTheDocument();
    expect(within(tile).queryByRole('progressbar', { hidden: true })).not.toBeInTheDocument();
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
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Archived/ })).not.toBeInTheDocument());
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
      'Couldn’t unarchive. Try again.',
    );
  });

  it('deletes an archived category nothing uses after the confirmation', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.usage('cat-gifts')]: jsonResponse(200, { transactions: 0, bills: 0 }),
      [URLS.deleteCategory('cat-gifts')]: () => {
        state.categories.remove('cat-gifts');
        return jsonResponse(204);
      },
    });
    renderSettings();
    await findRow('Groceries');
    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));

    await user.click(await screen.findByRole('button', { name: 'Delete Gifts' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Gifts?' });
    expect(await within(dialog).findByText('Gifts will be deleted for good. Are you sure?')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Move them to')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Delete category' }));

    expect(await screen.findByText('Category deleted')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.deleteCategory('cat-gifts'))).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Archived/ })).not.toBeInTheDocument());
  });

  it('moves what still uses a category to one picked from the same kind, then deletes it', async () => {
    const user = userEvent.setup();
    const state = server();
    const fetchMock = mockApi({
      ...state.routes,
      [URLS.usage('cat-gifts')]: jsonResponse(200, { transactions: 3, bills: 1 }),
      [URLS.deleteCategory('cat-gifts', 'cat-eating-out')]: () => {
        state.categories.remove('cat-gifts');
        return jsonResponse(204);
      },
    });
    renderSettings();
    await findRow('Groceries');
    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));
    await user.click(await screen.findByRole('button', { name: 'Delete Gifts' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Gifts?' });

    expect(
      await within(dialog).findByText(
        'Gifts is used by 3 transactions and 1 bill. They move to the category you pick, then Gifts is deleted for good.',
      ),
    ).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Delete category' });
    expect(confirm).toBeDisabled();
    const target = within(dialog).getByLabelText('Move them to');
    expect([...(target as HTMLSelectElement).options].map((option) => option.text)).toEqual([
      'Pick a category',
      'Groceries',
      'Eating out',
      'Subscriptions',
    ]);

    await user.selectOptions(target, 'cat-eating-out');
    await user.click(confirm);

    expect(await screen.findByText('Category deleted')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.deleteCategory('cat-gifts', 'cat-eating-out'))).toHaveLength(1);
  });

  it('keeps the category and says so when the delete fails, and Cancel leaves it be', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...server().routes,
      [URLS.usage('cat-gifts')]: jsonResponse(200, { transactions: 0, bills: 0 }),
      [URLS.deleteCategory('cat-gifts')]: jsonResponse(500, { error: 'internal' }),
    });
    renderSettings();
    await findRow('Groceries');
    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));
    await user.click(await screen.findByRole('button', { name: 'Delete Gifts' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Gifts?' });
    await within(dialog).findByText('Gifts will be deleted for good. Are you sure?');

    await user.click(within(dialog).getByRole('button', { name: 'Delete category' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Couldn’t delete the category. Try again.');

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(requestsTo(fetchMock, URLS.deleteCategory('cat-gifts'))).toHaveLength(1);
    expect(await findRow('Gifts')).toBeInTheDocument();
  });

  it('refreshes Home, the categories and the analytics after a change', async () => {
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
    expect(keys).toContainEqual(['home']);
    expect(keys).toContainEqual(['categories']);
    // The analytics name the categories and draw the limits.
    expect(keys).toContainEqual(['analytics']);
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
    expect(await within(await findRow('Eating out')).findByText('Limit $500.00')).toBeInTheDocument();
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

    await waitFor(() => expect(requestsTo(fetchMock, URLS.patchCategory('cat-eating-out'))).toHaveLength(1));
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

    await waitFor(() => expect(requestsTo(fetchMock, URLS.patchCategory('cat-groceries'))).toHaveLength(1));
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
    await waitFor(() => expect(requestsTo(fetchMock, URLS.patchCategory('cat-groceries'))).toHaveLength(1));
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
    expect(requestsTo(fetchMock, URLS.patchCategory('cat-eating-out'))).toEqual([{ archived: true }]);
    await waitFor(() => expect(screen.queryByRole('listitem', { name: 'Eating out' })).not.toBeInTheDocument());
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
    expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription('Use 40 characters or fewer.');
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

      expect(within(dialog).getByLabelText('Limit')).toHaveAccessibleDescription('Enter an amount like 500.00.');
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
        issues: [{ path: ['limitAmount'], message: 'Use a positive number with up to 2 decimals.' }],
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
    ['400 system_category', jsonResponse(400, { error: 'system_category' }), 'That category can’t be changed.'],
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
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Couldn’t save. Try again.');

    await user.click(within(dialog).getByRole('button', { name: 'Remove limit' }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('Couldn’t save. Try again.'));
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
    await waitFor(() => expect(requestsTo(fetchMock, URLS.patchCategory('cat-groceries'))).toHaveLength(1));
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
    expect(within(dialog).queryByRole('button', { name: 'Archive category' })).not.toBeInTheDocument();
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

  it.each(FAILURES)('keeps the sheet open and explains a failure (%s)', async (_name, failure, message) => {
    const user = userEvent.setup();
    mockApi({ ...server().routes, [URLS.createCategory]: failure });
    renderSettings();
    const dialog = await openNew(user);

    await user.type(within(dialog).getByLabelText('Name'), 'Pets');
    await user.click(within(dialog).getByRole('button', { name: 'Add category' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Pets');
  });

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
      open: (user) => findRow('Groceries').then(() => openSheet(user, 'Edit Groceries', 'Edit category')),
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

      expect(await within(dialog).findByRole('alert')).toHaveTextContent('Couldn’t save. Try again.');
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

    expect(await screen.findByText('Couldn’t log out. Try again.')).toBeInTheDocument();
    expect(screen.queryByText('Login page')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeEnabled();
  });
});
