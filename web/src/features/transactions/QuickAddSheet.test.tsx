import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAST_ACCOUNT_KEY } from '../../lib/storage';
import { jsonResponse, mockApi, TOO_LARGE_AMOUNT } from '../../test-utils';
import { deferred, requestsTo } from '../board/boardFixtures';
import { OLD_WALLET, SOL_WALLET } from '../crypto/cryptoFixtures';
import {
  ACCOUNTS,
  CASH,
  CATEGORIES,
  EATING_OUT,
  GROCERIES,
  KAPITAL_AZN,
  KAPITAL_USD,
  NOW,
  quickAddRoutes,
  renderWithApp,
  SALARY,
  TODAY,
  TRANSPORT,
  transaction,
  UNRECORDED,
  URLS,
} from './fixtures';
import { QuickAddSheet } from './QuickAddSheet';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';
const ID_3 = '33333333-3333-4333-8333-333333333333';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The sheet opens from a button like the shell's, and closing it is reported through `onClose`. */
function Harness({ initiallyOpen, onClose }: { initiallyOpen: boolean; onClose: () => void }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Add expense
      </button>
      <QuickAddSheet
        open={open}
        onClose={() => {
          setOpen(false);
          onClose();
        }}
      />
    </>
  );
}

function renderQuickAdd({ initiallyOpen = true } = {}) {
  const onClose = vi.fn();
  const view = renderWithApp(
    [
      { path: '/', element: <Harness initiallyOpen={initiallyOpen} onClose={onClose} /> },
      { path: '/accounts', element: <h1>Accounts page</h1> },
    ],
    '/',
  );
  return { ...view, onClose };
}

function stubIds(...ids: string[]) {
  const spy = vi.spyOn(globalThis.crypto, 'randomUUID');
  for (const id of ids)
    spy.mockReturnValueOnce(id as `${string}-${string}-${string}-${string}-${string}`);
  return spy;
}

const findAmount = () => screen.findByLabelText('Amount');
const save = () => screen.getByRole('button', { name: 'Save' });
const chip = (name: string) => screen.getByRole('radio', { name });
const chipNames = () =>
  within(screen.getByRole('radiogroup', { name: 'Category' }))
    .getAllByRole('radio')
    .map((radio) => (radio as HTMLInputElement).labels?.[0]?.textContent);

/** A fresh answer each time: a Response body can only be read once. */
const CREATED = () => jsonResponse(201, transaction());

/** Types an amount, picks a category and presses Save, as the owner does on the phone. */
async function fill(user: ReturnType<typeof userEvent.setup>, amount: string, category: string) {
  await user.type(await findAmount(), amount);
  await user.click(chip(category));
}

describe('QuickAddSheet', () => {
  it('renders nothing while closed and opens from the button', async () => {
    const user = userEvent.setup();
    mockApi(quickAddRoutes());
    renderQuickAdd({ initiallyOpen: false });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    expect(await screen.findByRole('dialog', { name: 'Add expense' })).toBeInTheDocument();
  });

  it('puts the cursor in the amount field, which brings up the decimal keypad', async () => {
    mockApi(quickAddRoutes());
    renderQuickAdd();

    const amount = await findAmount();

    await waitFor(() => expect(amount).toHaveFocus());
    expect(amount).toHaveAttribute('inputmode', 'decimal');
  });

  it('puts the cursor in the amount field even when the accounts arrive after the sheet opens', async () => {
    const accounts = deferred();
    mockApi(quickAddRoutes({ [URLS.accounts]: () => accounts.promise }));
    renderQuickAdd();
    await screen.findByRole('dialog');

    accounts.resolve(jsonResponse(200, ACCOUNTS));

    await waitFor(() => expect(screen.getByLabelText('Amount')).toHaveFocus());
  });

  it('posts the typed 12,50 as 12.50 in the picked category and closes with a toast', async () => {
    const user = userEvent.setup();
    stubIds(ID_1);
    const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
    const { onClose } = renderQuickAdd();

    await fill(user, '12,50', 'Groceries');
    await user.click(save());

    expect(await screen.findByText('Expense added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.create)).toEqual([
      {
        id: ID_1,
        accountId: KAPITAL_USD.id,
        kind: 'expense',
        amount: '12.50',
        categoryId: GROCERIES.id,
        date: TODAY,
      },
    ]);
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('adds income from the Income side with its own categories and toast', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
    renderQuickAdd();
    await findAmount();

    await user.click(screen.getByRole('button', { name: 'Income' }));

    expect(screen.getByRole('dialog', { name: 'Add income' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Income' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Expense' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(chipNames()).toEqual(['Salary', 'Freelance']);
    expect(screen.getByLabelText('Paid into')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Amount'), '2000');
    await user.click(chip('Salary'));
    await user.click(save());

    expect(await screen.findByText('Income added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.create)[0]).toMatchObject({
      kind: 'income',
      amount: '2000.00',
      categoryId: SALARY.id,
    });
  });

  describe('wallets', () => {
    const WALLETS = 'GET /api/crypto/wallets?currency=USD';
    const options = (select: HTMLElement) =>
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent);

    it('lists the wallets after the accounts on Income and posts the wallet’s id', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(
        quickAddRoutes({
          [WALLETS]: jsonResponse(200, [SOL_WALLET, OLD_WALLET]),
          [URLS.create]: CREATED,
        }),
      );
      renderQuickAdd();
      await findAmount();

      await user.click(screen.getByRole('button', { name: 'Income' }));
      await screen.findByRole('option', { name: 'Main Solana · wallet' });

      const paidInto = screen.getByLabelText('Paid into');
      expect(options(paidInto)).toEqual(['Kapital USD', 'Kapital AZN', 'Cash (AZN)', 'Main Solana · wallet']);
      await user.selectOptions(paidInto, 'Main Solana · wallet');
      await user.type(screen.getByLabelText('Amount'), '75');
      await user.click(chip('Salary'));
      await user.click(save());

      expect(await screen.findByText('Income added')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.create)[0]).toMatchObject({
        accountId: SOL_WALLET.id,
        kind: 'income',
        amount: '75.00',
        categoryId: SALARY.id,
      });
      // A wallet cannot be paid from, so the next expense still starts on the last bank or cash account.
      expect(window.localStorage.getItem(LAST_ACCOUNT_KEY)).toBeNull();
    });

    it('does not ask for the wallets or list them on Expense', async () => {
      const fetchMock = mockApi(quickAddRoutes({ [WALLETS]: jsonResponse(200, [SOL_WALLET]) }));
      renderQuickAdd();
      await findAmount();

      expect(options(screen.getByLabelText('Paid from'))).toEqual(['Kapital USD', 'Kapital AZN', 'Cash (AZN)']);
      expect(requestsTo(fetchMock, WALLETS)).toHaveLength(0);
    });

    it('falls back to the first account when a chosen wallet is left behind for Expense', async () => {
      const user = userEvent.setup();
      mockApi(quickAddRoutes({ [WALLETS]: jsonResponse(200, [SOL_WALLET]) }));
      renderQuickAdd();
      await findAmount();
      await user.click(screen.getByRole('button', { name: 'Income' }));
      await screen.findByRole('option', { name: 'Main Solana · wallet' });
      await user.selectOptions(screen.getByLabelText('Paid into'), 'Main Solana · wallet');

      await user.click(screen.getByRole('button', { name: 'Expense' }));

      expect(screen.getByLabelText('Paid from')).toHaveDisplayValue('Kapital USD');
    });

    it('still lists the accounts when the wallets cannot be loaded', async () => {
      const user = userEvent.setup();
      mockApi(quickAddRoutes({ [WALLETS]: jsonResponse(500, { error: 'boom' }) }));
      renderQuickAdd();
      await findAmount();

      await user.click(screen.getByRole('button', { name: 'Income' }));

      expect(options(screen.getByLabelText('Paid into'))).toEqual(['Kapital USD', 'Kapital AZN', 'Cash (AZN)']);
    });
  });

  it('keeps the typed amount when switching between Expense and Income but drops the category', async () => {
    const user = userEvent.setup();
    mockApi(quickAddRoutes());
    renderQuickAdd();
    await fill(user, '30', 'Groceries');

    await user.click(screen.getByRole('button', { name: 'Income' }));
    await user.click(screen.getByRole('button', { name: 'Expense' }));

    expect(screen.getByLabelText('Amount')).toHaveValue('30');
    expect(chip('Groceries')).not.toBeChecked();
  });

  it('opens as an expense again after being closed on Income', async () => {
    const user = userEvent.setup();
    mockApi(quickAddRoutes());
    renderQuickAdd();
    await findAmount();
    await user.click(screen.getByRole('button', { name: 'Income' }));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    expect(await screen.findByRole('dialog', { name: 'Add expense' })).toBeInTheDocument();
  });

  describe('categories', () => {
    it('shows only the active categories of the chosen kind, never the system one', async () => {
      mockApi(quickAddRoutes());
      renderQuickAdd();

      await findAmount();

      expect(chipNames()).toEqual(['Groceries', 'Eating out', 'Transport']);
    });

    it('lists the last used categories first (most recent first, ignoring deleted ones), then the rest by position', async () => {
      window.localStorage.setItem(
        'board.recentCategories',
        JSON.stringify([TRANSPORT.id, 'a-category-that-was-deleted', GROCERIES.id, SALARY.id]),
      );
      mockApi(quickAddRoutes());
      renderQuickAdd();

      await findAmount();

      expect(chipNames()).toEqual(['Transport', 'Groceries', 'Eating out']);
    });

    it('does not put an income category among the expense ones just because it was used lately', async () => {
      window.localStorage.setItem(
        'board.recentCategories',
        JSON.stringify([SALARY.id, EATING_OUT.id]),
      );
      const user = userEvent.setup();
      mockApi(quickAddRoutes());
      renderQuickAdd();
      await findAmount();

      expect(chipNames()).toEqual(['Eating out', 'Groceries', 'Transport']);

      await user.click(screen.getByRole('button', { name: 'Income' }));

      expect(chipNames()).toEqual(['Salary', 'Freelance']);
    });

    it('remembers the category as the most recent one and keeps only the last five', async () => {
      const user = userEvent.setup();
      window.localStorage.setItem(
        'board.recentCategories',
        JSON.stringify(['c1', 'c2', 'c3', 'c4', TRANSPORT.id]),
      );
      mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      renderQuickAdd();
      await fill(user, '5', 'Eating out');

      await user.click(save());

      await screen.findByText('Expense added');
      expect(JSON.parse(window.localStorage.getItem('board.recentCategories')!)).toEqual([
        EATING_OUT.id,
        'c1',
        'c2',
        'c3',
        'c4',
      ]);
    });

    it('moves a category that is already remembered to the front instead of listing it twice', async () => {
      const user = userEvent.setup();
      window.localStorage.setItem(
        'board.recentCategories',
        JSON.stringify([TRANSPORT.id, GROCERIES.id]),
      );
      mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      renderQuickAdd();
      await fill(user, '5', 'Groceries');

      await user.click(save());

      await screen.findByText('Expense added');
      expect(JSON.parse(window.localStorage.getItem('board.recentCategories')!)).toEqual([
        GROCERIES.id,
        TRANSPORT.id,
      ]);
    });

    it.each([
      ['text that is not JSON', 'not json'],
      ['JSON that is not a list', '{"a":1}'],
      ['a list with things that are not ids', '[1,null,{"x":2}]'],
    ])('falls back to the position order when the saved list is %s', async (_name, stored) => {
      window.localStorage.setItem('board.recentCategories', stored);
      mockApi(quickAddRoutes());
      renderQuickAdd();

      await findAmount();

      expect(chipNames()).toEqual(['Groceries', 'Eating out', 'Transport']);
    });

    it('shows the first six categories and keeps the rest behind More categories, so Save stays in reach', async () => {
      const user = userEvent.setup();
      const many = Array.from({ length: 10 }, (_, n) => ({
        ...GROCERIES,
        id: `00000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`,
        name: `Category ${n + 1}`,
        position: n,
      }));
      mockApi(quickAddRoutes({ [URLS.categories]: jsonResponse(200, many) }));
      renderQuickAdd();
      await findAmount();

      expect(chipNames()).toEqual(many.slice(0, 6).map((category) => category.name));
      const more = screen.getByRole('button', { name: 'More categories' });
      // The button goes away once pressed, so it has no expanded state to report.
      expect(more).not.toHaveAttribute('aria-expanded');

      await user.click(more);

      expect(chipNames()).toEqual(many.map((category) => category.name));
      expect(screen.queryByRole('button', { name: 'More categories' })).not.toBeInTheDocument();
      // Focus lands on the first category that just appeared, not back at the top of the sheet.
      expect(chip('Category 7')).toHaveFocus();
    });

    it('puts a recently used category among the first six even when it is last by position', async () => {
      const many = Array.from({ length: 10 }, (_, n) => ({
        ...GROCERIES,
        id: `00000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`,
        name: `Category ${n + 1}`,
        position: n,
      }));
      window.localStorage.setItem('board.recentCategories', JSON.stringify([many[9]!.id]));
      mockApi(quickAddRoutes({ [URLS.categories]: jsonResponse(200, many) }));
      renderQuickAdd();
      await findAmount();

      expect(chipNames()[0]).toBe('Category 10');
    });

    it('says to add a category in Settings when the chosen kind has none', async () => {
      const user = userEvent.setup();
      mockApi(quickAddRoutes({ [URLS.categories]: jsonResponse(200, [GROCERIES, UNRECORDED]) }));
      renderQuickAdd();
      await findAmount();

      expect(screen.queryByText('Add a category in Settings first.')).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Income' }));

      expect(screen.getByText('Add a category in Settings first.')).toBeInTheDocument();
      expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    });
  });

  describe('accounts', () => {
    it('offers the active accounts and starts on the first one', async () => {
      mockApi(quickAddRoutes());
      renderQuickAdd();

      const select = await screen.findByLabelText('Paid from');

      expect(select).toHaveValue(KAPITAL_USD.id);
      expect(
        within(select)
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(['Kapital USD', 'Kapital AZN', 'Cash (AZN)']);
    });

    it('starts on the account used last time and remembers the one used now', async () => {
      const user = userEvent.setup();
      window.localStorage.setItem('board.lastAccount', CASH.id);
      mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      renderQuickAdd();
      const select = await screen.findByLabelText('Paid from');
      expect(select).toHaveValue(CASH.id);

      await user.selectOptions(select, KAPITAL_AZN.id);
      await user.type(screen.getByLabelText('Amount'), '9');
      await user.click(chip('Transport'));
      await user.click(save());

      await screen.findByText('Expense added');
      expect(window.localStorage.getItem('board.lastAccount')).toBe(KAPITAL_AZN.id);
    });

    it('starts on the first account when the remembered one no longer exists', async () => {
      window.localStorage.setItem('board.lastAccount', 'an-account-that-was-archived');
      mockApi(quickAddRoutes());
      renderQuickAdd();

      expect(await screen.findByLabelText('Paid from')).toHaveValue(KAPITAL_USD.id);
    });

    it('works when the saved choices cannot be read at all', async () => {
      const user = userEvent.setup();
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('storage disabled');
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('storage disabled');
      });
      mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      const { onClose } = renderQuickAdd();

      await fill(user, '4', 'Groceries');
      await user.click(save());

      expect(await screen.findByText('Expense added')).toBeInTheDocument();
      expect(onClose).toHaveBeenCalled();
    });

    it('asks to add an account first, with a link to Accounts, instead of the form', async () => {
      const user = userEvent.setup();
      mockApi(quickAddRoutes({ [URLS.accounts]: jsonResponse(200, []) }));
      const { router, onClose } = renderQuickAdd();

      expect(await screen.findByText('Add an account first.')).toBeInTheDocument();
      expect(screen.queryByLabelText('Amount')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();

      await user.click(screen.getByRole('link', { name: 'Go to Accounts' }));

      expect(router.state.location.pathname).toBe('/accounts');
      expect(onClose).toHaveBeenCalled();
    });
  });

  describe('amount', () => {
    it.each([
      ['empty', ''],
      ['spaces only', '   '],
      ['zero', '0'],
      ['zero with decimals', '0,00'],
      ['negative', '-5'],
      ['more than 2 decimals', '1.234'],
      ['letters', 'abc'],
    ])('shows an inline message and sends nothing when the amount is %s', async (_name, typed) => {
      const user = userEvent.setup();
      const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      renderQuickAdd();
      const amount = await findAmount();
      if (typed) await user.type(amount, typed);
      await user.click(chip('Groceries'));

      await user.click(save());

      expect(screen.getByText('Enter an amount like 12.50.')).toBeInTheDocument();
      expect(amount).toHaveAttribute('aria-invalid', 'true');
      expect(amount).toHaveAccessibleDescription('Enter an amount like 12.50.');
      expect(requestsTo(fetchMock, URLS.create)).toEqual([]);
      expect(amount).toHaveFocus();
    });

    it('shows the inline message for a pasted amount too large to store, instead of crashing', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      renderQuickAdd();
      const amount = await findAmount();
      await user.click(amount);
      await user.paste(TOO_LARGE_AMOUNT);
      await user.click(chip('Groceries'));

      await user.click(save());

      expect(amount).toHaveAccessibleDescription('Enter an amount like 12.50.');
      expect(requestsTo(fetchMock, URLS.create)).toEqual([]);
    });

    it('clears the message once a good amount is typed', async () => {
      const user = userEvent.setup();
      mockApi(quickAddRoutes());
      renderQuickAdd();
      const amount = await findAmount();
      await user.type(amount, '1.234');
      await user.click(save());
      expect(screen.getByText('Enter an amount like 12.50.')).toBeInTheDocument();

      await user.clear(amount);
      await user.type(amount, '1.23');

      expect(screen.queryByText('Enter an amount like 12.50.')).not.toBeInTheDocument();
      expect(amount).not.toHaveAttribute('aria-invalid');
    });

    it('flags a bad amount when the field is left, before Save', async () => {
      const user = userEvent.setup();
      mockApi(quickAddRoutes());
      renderQuickAdd();
      await user.type(await findAmount(), '1.234');

      await user.tab();

      expect(screen.getByText('Enter an amount like 12.50.')).toBeInTheDocument();
    });

    it('asks for a category when none is picked and sends nothing', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      renderQuickAdd();
      await user.type(await findAmount(), '12');

      await user.click(save());

      expect(screen.getByText('Pick a category.')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.create)).toEqual([]);

      await user.click(chip('Transport'));

      expect(screen.queryByText('Pick a category.')).not.toBeInTheDocument();
    });
  });

  describe('saving', () => {
    it('sends one request when Save is double-clicked and disables it while the request is out', async () => {
      const user = userEvent.setup();
      const pending = deferred();
      const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: () => pending.promise }));
      renderQuickAdd();
      await fill(user, '12.50', 'Groceries');

      await user.dblClick(save());

      expect(requestsTo(fetchMock, URLS.create)).toHaveLength(1);
      const busy = screen.getByRole('button', { name: 'Saving…' });
      expect(busy).toBeDisabled();

      pending.resolve(CREATED());

      expect(await screen.findByText('Expense added')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.create)).toHaveLength(1);
    });

    it('sends one request when Save is clicked twice in the same instant', async () => {
      const user = userEvent.setup();
      const pending = deferred();
      const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: () => pending.promise }));
      renderQuickAdd();
      await fill(user, '12.50', 'Groceries');

      const button = save();
      // Both taps arrive before React has re-rendered the button as disabled.
      act(() => {
        fireEvent.click(button);
        fireEvent.click(button);
      });

      await waitFor(() => expect(requestsTo(fetchMock, URLS.create)).toHaveLength(1));
      pending.resolve(CREATED());
      await screen.findByText('Expense added');
      expect(requestsTo(fetchMock, URLS.create)).toHaveLength(1);
    });

    it('saves from the keyboard alone: type the amount, tab to a category, pick it, tab to Save', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      renderQuickAdd();
      const amount = await findAmount();
      await waitFor(() => expect(amount).toHaveFocus());

      await user.keyboard('7,5');
      await user.tab();
      expect(
        within(screen.getByRole('radiogroup', { name: 'Category' })).getAllByRole('radio')[0],
      ).toHaveFocus();
      await user.keyboard('{ArrowRight}');
      expect(chip('Eating out')).toBeChecked();
      await user.tab();
      expect(screen.getByLabelText('Paid from')).toHaveFocus();
      await user.tab();
      expect(screen.getByRole('button', { name: 'More' })).toHaveFocus();
      await user.tab();
      expect(save()).toHaveFocus();
      await user.keyboard('{Enter}');

      expect(await screen.findByText('Expense added')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.create)[0]).toMatchObject({
        amount: '7.50',
        categoryId: EATING_OUT.id,
      });
    });

    it('saves when Enter is pressed in the amount field', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      renderQuickAdd();
      await findAmount();
      await user.click(chip('Transport'));
      await user.type(screen.getByLabelText('Amount'), '3{Enter}');

      expect(await screen.findByText('Expense added')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.create)).toHaveLength(1);
    });

    it('still saves, with a made-up version 4 id, where the browser has no randomUUID', async () => {
      const user = userEvent.setup();
      const realCrypto = globalThis.crypto;
      vi.stubGlobal('crypto', {
        getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => realCrypto.getRandomValues(bytes),
      });
      const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      renderQuickAdd();
      await fill(user, '12.50', 'Groceries');

      await user.click(save());

      expect(await screen.findByText('Expense added')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.create)[0]).toMatchObject({
        id: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
      });
    });

    it('refreshes the board, accounts, transactions, spending and net worth after a save', async () => {
      const user = userEvent.setup();
      mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      const { client } = renderQuickAdd();
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      await fill(user, '12.50', 'Groceries');

      await user.click(save());

      await screen.findByText('Expense added');
      const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
      expect(keys).toEqual(
        expect.arrayContaining([
          ['board'],
          ['accounts'],
          ['transactions'],
          ['spending'],
          ['networth'],
        ]),
      );
    });

    describe('when the save fails', () => {
      it('keeps the sheet open with the message under Save and posts the same id on the next try', async () => {
        const user = userEvent.setup();
        stubIds(ID_1, ID_2);
        let calls = 0;
        const fetchMock = mockApi(
          quickAddRoutes({
            [URLS.create]: () =>
              ++calls === 1 ? jsonResponse(500, { error: 'internal' }) : CREATED(),
          }),
        );
        const { onClose } = renderQuickAdd();
        await fill(user, '12.50', 'Groceries');

        await user.click(save());

        expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save. Try again.');
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(save()).toBeEnabled();
        expect(onClose).not.toHaveBeenCalled();
        expect(screen.getByLabelText('Amount')).toHaveValue('12.50');

        await user.click(save());

        expect(await screen.findByText('Expense added')).toBeInTheDocument();
        const bodies = requestsTo(fetchMock, URLS.create) as { id: string }[];
        expect(bodies.map((body) => body.id)).toEqual([ID_1, ID_1]);
      });

      it('treats a retry that the server answers with 200 (it saved the first time) as a success', async () => {
        const user = userEvent.setup();
        stubIds(ID_1);
        let calls = 0;
        const fetchMock = mockApi(
          quickAddRoutes({
            [URLS.create]: () => {
              if (++calls === 1) throw new TypeError('Failed to fetch');
              return jsonResponse(200, transaction());
            },
          }),
        );
        const { onClose } = renderQuickAdd();
        await fill(user, '12.50', 'Groceries');

        await user.click(save());

        expect(await screen.findByRole('alert')).toHaveTextContent(
          'You’re offline. Try again when you’re back online.',
        );

        await user.click(save());

        expect(await screen.findByText('Expense added')).toBeInTheDocument();
        expect(onClose).toHaveBeenCalledTimes(1);
        expect((requestsTo(fetchMock, URLS.create) as { id: string }[]).map((b) => b.id)).toEqual([
          ID_1,
          ID_1,
        ]);
      });

      it('uses a new id for the next expense after a success', async () => {
        const user = userEvent.setup();
        stubIds(ID_1, ID_2);
        const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
        renderQuickAdd();
        await fill(user, '1', 'Groceries');
        await user.click(save());
        await screen.findByText('Expense added');
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

        await user.click(screen.getByRole('button', { name: 'Add expense' }));
        await fill(user, '2', 'Transport');
        await user.click(save());

        await waitFor(() => expect(requestsTo(fetchMock, URLS.create)).toHaveLength(2));
        expect((requestsTo(fetchMock, URLS.create) as { id: string }[]).map((b) => b.id)).toEqual([
          ID_1,
          ID_2,
        ]);
      });

      it('treats opening the sheet again after a failure as a new expense with a new id', async () => {
        const user = userEvent.setup();
        stubIds(ID_1, ID_2);
        const fetchMock = mockApi(
          quickAddRoutes({ [URLS.create]: jsonResponse(500, { error: 'internal' }) }),
        );
        renderQuickAdd();
        await fill(user, '1', 'Groceries');
        await user.click(save());
        await screen.findByRole('alert');
        await user.click(screen.getByRole('button', { name: 'Close' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

        await user.click(screen.getByRole('button', { name: 'Add expense' }));
        await fill(user, '1', 'Groceries');
        await user.click(save());

        await waitFor(() => expect(requestsTo(fetchMock, URLS.create)).toHaveLength(2));
        expect((requestsTo(fetchMock, URLS.create) as { id: string }[]).map((b) => b.id)).toEqual([
          ID_1,
          ID_2,
        ]);
      });

      it('keeps the id when only the amount was corrected after a failure', async () => {
        const user = userEvent.setup();
        stubIds(ID_1, ID_2);
        let calls = 0;
        const fetchMock = mockApi(
          quickAddRoutes({
            [URLS.create]: () =>
              ++calls === 1 ? jsonResponse(400, { error: 'unknown_category' }) : CREATED(),
          }),
        );
        renderQuickAdd();
        await fill(user, '12.50', 'Groceries');
        await user.click(save());
        await screen.findByRole('alert');

        await user.click(chip('Transport'));
        await user.click(save());

        await screen.findByText('Expense added');
        expect((requestsTo(fetchMock, URLS.create) as { id: string }[]).map((b) => b.id)).toEqual([
          ID_1,
          ID_1,
        ]);
      });

      it('says an earlier try may have saved when the server reports an id conflict, and starts a new expense', async () => {
        const user = userEvent.setup();
        stubIds(ID_1, ID_2);
        let calls = 0;
        const fetchMock = mockApi(
          quickAddRoutes({
            [URLS.create]: () =>
              ++calls === 1 ? jsonResponse(409, { error: 'id_conflict' }) : CREATED(),
          }),
        );
        renderQuickAdd();
        await fill(user, '12.50', 'Groceries');

        await user.click(save());

        expect(await screen.findByRole('alert')).toHaveTextContent(
          'An earlier try may have been saved. Check Transactions, then save again.',
        );

        await user.click(save());

        await screen.findByText('Expense added');
        expect((requestsTo(fetchMock, URLS.create) as { id: string }[]).map((b) => b.id)).toEqual([
          ID_1,
          ID_2,
        ]);
      });

      it.each([
        [409, 'account_archived', 'This account is archived.'],
        [404, 'not_found', 'That account doesn’t exist anymore. Pick another.'],
        [400, 'unknown_category', 'That category isn’t available. Pick another.'],
        [400, 'category_kind_mismatch', 'That category isn’t available. Pick another.'],
        [503, 'rates_missing', 'Exchange rates aren’t loaded yet. Try again in a minute.'],
        [500, 'internal', 'Couldn’t save. Try again.'],
      ])('explains a %i %s answer', async (status, code, message) => {
        const user = userEvent.setup();
        mockApi(quickAddRoutes({ [URLS.create]: jsonResponse(status, { error: code }) }));
        renderQuickAdd();
        await fill(user, '12.50', 'Groceries');

        await user.click(save());

        expect(await screen.findByRole('alert')).toHaveTextContent(message);
        expect(screen.getByRole('dialog')).toBeInTheDocument();
      });

      it('shows a validation message from the server next to the field it names', async () => {
        const user = userEvent.setup();
        mockApi(
          quickAddRoutes({
            [URLS.create]: jsonResponse(400, {
              error: 'validation',
              issues: [
                { path: ['note'], message: 'Too big: expected string to have <=500 characters' },
              ],
            }),
          }),
        );
        renderQuickAdd();
        await fill(user, '12.50', 'Groceries');
        await user.click(screen.getByRole('button', { name: 'More' }));
        await user.type(screen.getByLabelText('Note'), 'lunch');

        await user.click(save());

        const note = screen.getByLabelText('Note');
        await waitFor(() => expect(note).toHaveAttribute('aria-invalid', 'true'));
        expect(note).toHaveAccessibleDescription(
          'Too big: expected string to have <=500 characters',
        );
      });

      it('opens More when the server finds a problem with a field kept behind it', async () => {
        const user = userEvent.setup();
        mockApi(
          quickAddRoutes({
            [URLS.create]: jsonResponse(400, {
              error: 'validation',
              issues: [{ path: ['date'], message: 'Invalid ISO date' }],
            }),
          }),
        );
        renderQuickAdd();
        await fill(user, '12.50', 'Groceries');

        await user.click(save());

        const date = await screen.findByLabelText('Date');
        expect(date).toHaveAccessibleDescription('Invalid ISO date');
        expect(screen.getByRole('button', { name: 'More' })).toHaveAttribute(
          'aria-expanded',
          'true',
        );
      });

      it('says it could not save when a validation answer names no field', async () => {
        const user = userEvent.setup();
        mockApi(
          quickAddRoutes({ [URLS.create]: jsonResponse(400, { error: 'validation', issues: [] }) }),
        );
        renderQuickAdd();
        await fill(user, '12.50', 'Groceries');

        await user.click(save());

        expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save. Try again.');
      });

      it('says it could not save when a validation answer names a field the sheet does not show', async () => {
        const user = userEvent.setup();
        mockApi(
          quickAddRoutes({
            [URLS.create]: jsonResponse(400, {
              error: 'validation',
              issues: [{ path: ['accountId'], message: 'Invalid UUID' }],
            }),
          }),
        );
        renderQuickAdd();
        await fill(user, '12.50', 'Groceries');

        await user.click(save());

        expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save. Try again.');
      });

      it('clears the message when something is changed', async () => {
        const user = userEvent.setup();
        mockApi(quickAddRoutes({ [URLS.create]: jsonResponse(500, { error: 'internal' }) }));
        renderQuickAdd();
        await fill(user, '12.50', 'Groceries');
        await user.click(save());
        await screen.findByRole('alert');

        await user.type(screen.getByLabelText('Amount'), '0');

        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      });
    });
  });

  describe('more options', () => {
    it('hides date, note and the other currency until More is opened', async () => {
      const user = userEvent.setup();
      mockApi(quickAddRoutes());
      renderQuickAdd();
      await findAmount();
      const more = screen.getByRole('button', { name: 'More' });

      expect(more).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByLabelText('Date')).not.toBeInTheDocument();

      await user.click(more);

      expect(more).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByLabelText('Date')).toHaveValue(TODAY);
      expect(screen.getByLabelText('Note')).toHaveValue('');
      expect(screen.getByRole('group', { name: 'Paid in another currency' })).toBeInTheDocument();
    });

    it('speaks of money received, not paid, on the Income side', async () => {
      const user = userEvent.setup();
      mockApi(quickAddRoutes());
      renderQuickAdd();
      await findAmount();

      await user.click(screen.getByRole('button', { name: 'Income' }));
      await user.click(screen.getByRole('button', { name: 'More' }));

      expect(
        screen.getByRole('group', { name: 'Received in another currency' }),
      ).toBeInTheDocument();
      expect(screen.getByLabelText('Amount received')).toBeDisabled();
      expect(screen.queryByText('Paid in another currency')).not.toBeInTheDocument();
    });

    it('sends the chosen date and the note', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      renderQuickAdd();
      await fill(user, '12.50', 'Groceries');
      await user.click(screen.getByRole('button', { name: 'More' }));
      fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-05' } });
      await user.type(screen.getByLabelText('Note'), '  fish and bread ');

      await user.click(save());

      await screen.findByText('Expense added');
      expect(requestsTo(fetchMock, URLS.create)[0]).toMatchObject({
        date: '2026-12-05',
        note: 'fish and bread',
      });
    });

    it('asks for a date when it is cleared', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      renderQuickAdd();
      await fill(user, '12.50', 'Groceries');
      await user.click(screen.getByRole('button', { name: 'More' }));
      fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } });

      await user.click(save());

      expect(screen.getByText('Pick a date.')).toBeInTheDocument();
      expect(requestsTo(fetchMock, URLS.create)).toEqual([]);
    });

    it('sends the amount paid in another currency with that currency', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      renderQuickAdd();
      await fill(user, '17', 'Groceries');
      await user.click(screen.getByRole('button', { name: 'More' }));

      const currency = screen.getByLabelText('Currency');
      expect(screen.getByLabelText('Amount paid')).toBeDisabled();
      expect(
        within(currency)
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(['Same as account', 'AZN', 'EUR', 'GEL', 'TRY', 'RUB', 'GBP']);

      await user.selectOptions(currency, 'EUR');
      await user.type(screen.getByLabelText('Amount paid'), '9,90');
      await user.click(save());

      await screen.findByText('Expense added');
      expect(requestsTo(fetchMock, URLS.create)[0]).toMatchObject({
        amount: '17.00',
        originalAmount: '9.90',
        originalCurrency: 'EUR',
      });
    });

    it('does not offer the account currency as the other currency, and follows a changed account', async () => {
      const user = userEvent.setup();
      mockApi(quickAddRoutes());
      renderQuickAdd();
      await findAmount();
      await user.click(screen.getByRole('button', { name: 'More' }));
      await user.selectOptions(screen.getByLabelText('Currency'), 'AZN');

      await user.selectOptions(screen.getByLabelText('Paid from'), KAPITAL_AZN.id);

      const options = within(screen.getByLabelText('Currency')).getAllByRole('option');
      expect(options.map((option) => option.textContent)).toEqual([
        'Same as account',
        'USD',
        'EUR',
        'GEL',
        'TRY',
        'RUB',
        'GBP',
      ]);
      expect(screen.getByLabelText('Currency')).toHaveValue('');
    });

    it('asks for the amount paid when another currency is picked without one', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      renderQuickAdd();
      await fill(user, '17', 'Groceries');
      await user.click(screen.getByRole('button', { name: 'More' }));
      await user.selectOptions(screen.getByLabelText('Currency'), 'EUR');

      await user.click(save());

      const paid = screen.getByLabelText('Amount paid');
      expect(paid).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getAllByText('Enter an amount like 12.50.')).toHaveLength(1);
      expect(requestsTo(fetchMock, URLS.create)).toEqual([]);
    });

    it('shows the inline message for a pasted amount paid too large to store', async () => {
      const user = userEvent.setup();
      const fetchMock = mockApi(quickAddRoutes({ [URLS.create]: CREATED }));
      renderQuickAdd();
      await fill(user, '17', 'Groceries');
      await user.click(screen.getByRole('button', { name: 'More' }));
      await user.selectOptions(screen.getByLabelText('Currency'), 'EUR');
      await user.click(screen.getByLabelText('Amount paid'));
      await user.paste(TOO_LARGE_AMOUNT);

      await user.click(save());

      expect(screen.getByLabelText('Amount paid')).toHaveAccessibleDescription(
        'Enter an amount like 12.50.',
      );
      expect(requestsTo(fetchMock, URLS.create)).toEqual([]);
    });
  });

  describe('loading and errors', () => {
    it('shows a quiet loading state while the accounts and categories load', async () => {
      const accounts = deferred();
      mockApi(quickAddRoutes({ [URLS.accounts]: () => accounts.promise }));
      renderQuickAdd();

      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Loading…')).toBeInTheDocument();
      expect(within(dialog).getByText('Loading…').closest('[aria-busy]')).toHaveAttribute(
        'aria-busy',
        'true',
      );
      expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();

      accounts.resolve(jsonResponse(200, ACCOUNTS));

      expect(await screen.findByLabelText('Amount')).toBeInTheDocument();
      expect(dialog.querySelector('[aria-busy]')).toBeNull();
    });

    it('says the accounts did not load and recovers on Try again', async () => {
      const user = userEvent.setup();
      let calls = 0;
      mockApi(
        quickAddRoutes({
          [URLS.accounts]: () =>
            ++calls === 1 ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, ACCOUNTS),
        }),
      );
      renderQuickAdd();

      expect(await screen.findByText('Couldn’t load your accounts.')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Try again' }));

      expect(await screen.findByLabelText('Amount')).toBeInTheDocument();
    });

    it('says the categories did not load and recovers on Try again', async () => {
      const user = userEvent.setup();
      let calls = 0;
      mockApi(
        quickAddRoutes({
          [URLS.categories]: () =>
            ++calls === 1
              ? jsonResponse(500, { error: 'internal' })
              : jsonResponse(200, CATEGORIES),
        }),
      );
      renderQuickAdd();

      expect(await screen.findByText('Couldn’t load your categories.')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Try again' }));

      expect(await screen.findByLabelText('Amount')).toBeInTheDocument();
    });

    it('closes on Escape', async () => {
      const user = userEvent.setup();
      mockApi(quickAddRoutes());
      const { onClose } = renderQuickAdd();
      await findAmount();

      await user.keyboard('{Escape}');

      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
