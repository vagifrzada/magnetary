import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAppLocale } from '../../../lib/i18n';
import { deferred, jsonResponse, mockApi, requestsTo, TOO_LARGE_AMOUNT, walletsList } from '../../../test-utils';
import {
  accountsServer,
  CASH_AZN,
  KAPITAL_USD,
  NOW,
  OLD_WALLET,
  renderAccounts,
  REVOLUT_EUR,
  TODAY,
  URLS,
} from './accountFixtures';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const OFFLINE = 'You’re offline. Try again when you’re back online.';
const ANY_ID = expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

/** The ids the next new records get, in order. */
function stubIds(...ids: string[]) {
  const spy = vi.spyOn(globalThis.crypto, 'randomUUID');
  for (const id of ids) spy.mockReturnValueOnce(id as `${string}-${string}-${string}-${string}-${string}`);
}

const ID_1 = '00000000-0000-4000-8000-000000000001';
const ID_2 = '00000000-0000-4000-8000-000000000002';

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

describe('AccountsPage in Azerbaijani', () => {
  it('draws the page, the account type and the add card in Azerbaijani, and leaves the account name alone', async () => {
    setAppLocale('az');
    mockApi({ [URLS.listUsd]: jsonResponse(200, [KAPITAL_USD]), [URLS.walletsUsd]: walletsList([]) });
    renderAccounts();

    expect(screen.getByRole('heading', { level: 1, name: 'Hesablar' })).toBeInTheDocument();
    const row = await findRow('Kapital USD');
    expect(within(row).getByText('Bank hesabı')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Redaktə et: Kapital USD' })).toBeInTheDocument();
    expect(screen.getByText('Yeni hesab')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pul köçür' })).toBeInTheDocument();
  });
});

describe('AccountsPage states', () => {
  it('shows a quiet skeleton with the page marked busy while accounts load', async () => {
    const pending = deferred();
    mockApi({ [URLS.listUsd]: () => pending.promise });
    const { container } = renderAccounts();

    expect(screen.getByRole('heading', { level: 1, name: 'Accounts' })).toBeInTheDocument();
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByText(/No accounts yet/)).not.toBeInTheDocument();

    pending.resolve(jsonResponse(200, [KAPITAL_USD]));
    expect(await findRow('Kapital USD')).toBeInTheDocument();
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('says the accounts did not load and loads them on Try again', async () => {
    const user = userEvent.setup();
    let failing = true;
    mockApi({
      [URLS.listUsd]: () => (failing ? jsonResponse(500, { error: 'internal' }) : jsonResponse(200, [KAPITAL_USD])),
      [URLS.walletsUsd]: walletsList([]),
    });
    renderAccounts();

    expect(await screen.findByText('Couldn’t load your accounts.')).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await findRow('Kapital USD')).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t load your accounts.')).not.toBeInTheDocument();
  });

  it('says the same when the network fails', async () => {
    mockApi({ [URLS.listUsd]: new Error('offline'), [URLS.walletsUsd]: walletsList([]) });
    renderAccounts();

    expect(await screen.findByText('Couldn’t load your accounts.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('lists the accounts in their own currencies when exchange rates are missing (503 rates_missing)', async () => {
    const fetchMock = mockApi({
      [URLS.listUsd]: jsonResponse(503, { error: 'rates_missing' }),
      'GET /api/money/accounts?all=1': jsonResponse(200, [KAPITAL_USD, CASH_AZN]),
      [URLS.walletsUsd]: walletsList([]),
    });
    renderAccounts();

    // Only the balance in the account's own currency: there is no rate to convert it with.
    const cash = await findRow('Pocket cash');
    expect(within(cash).getByText('1,500.00 ₼')).toBeInTheDocument();
    expect(within(cash).queryByText(/\$/)).not.toBeInTheDocument();
    expect(within(await findRow('Kapital USD')).getAllByText('$4,200.00')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    expect(requestsTo(fetchMock, 'GET /api/money/accounts?all=1')).toHaveLength(1);
  });

  it('tells a new owner what to do, for accounts and for wallets, when there are none', async () => {
    mockApi({ [URLS.listUsd]: jsonResponse(200, []), [URLS.walletsUsd]: walletsList([]) });
    renderAccounts();

    expect(await screen.findByText('No accounts yet. Add your first bank account or cash.')).toBeInTheDocument();
    expect(await screen.findByText('No wallets yet. Add a public address to follow its balance.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New account' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move money' })).not.toBeInTheDocument();
  });

  it('shows the crypto section below the accounts', async () => {
    mockApi(accountsServer().routes);
    renderAccounts();

    const accountRow = await findRow('Kapital USD');
    const heading = await screen.findByRole('heading', { level: 2, name: 'Crypto' });
    expect(accountRow.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await screen.findByRole('listitem', { name: 'Main Solana' })).toBeInTheDocument();
  });

  it('still asks for a first account when only archived ones exist, with the archived group below', async () => {
    mockApi({ [URLS.listUsd]: jsonResponse(200, [REVOLUT_EUR]) });
    renderAccounts();

    expect(await screen.findByText('No accounts yet. Add your first bank account or cash.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archived (1)' })).toBeInTheDocument();
  });
});

describe('AccountsPage list', () => {
  it('shows each balance in its own currency, with the selected currency underneath when it differs', async () => {
    mockApi(accountsServer().routes);
    renderAccounts();

    const kapital = await findRow('Kapital USD');
    expect(within(kapital).getByText('Bank account')).toBeInTheDocument();
    expect(within(kapital).getAllByText('$4,200.00')).toHaveLength(1);

    const cash = await findRow('Pocket cash');
    expect(within(cash).getByText('Cash')).toBeInTheDocument();
    expect(within(cash).getByText('1,500.00 ₼')).toBeInTheDocument();
    expect(within(cash).getByText('$882.35')).toBeInTheDocument();
  });

  it('writes a negative balance in pomegranate and a positive one in ink', async () => {
    mockApi({
      ...accountsServer().routes,
      [URLS.listUsd]: jsonResponse(200, [
        { ...KAPITAL_USD, balanceMinor: -12550 },
        { ...CASH_AZN, balanceMinor: 150000 },
      ]),
    });
    renderAccounts();

    expect(within(await findRow('Kapital USD')).getByText('-$125.50')).toHaveClass('text-pomegranate');
    expect(within(await findRow('Pocket cash')).getByText('1,500.00 ₼')).toHaveClass('text-ink');
    expect(within(await findRow('Pocket cash')).getByText('1,500.00 ₼')).not.toHaveClass('text-pomegranate');
  });

  it('asks for the converted balances in the selected currency and follows a switch to AZN', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(accountsServer().routes);
    renderAccounts();
    await findRow('Kapital USD');

    await user.click(screen.getByRole('button', { name: 'AZN' }));

    const kapital = await within(await findRow('Kapital USD')).findByText('7,140.00 ₼');
    expect(kapital).toBeInTheDocument();
    expect(within(await findRow('Kapital USD')).getByText('$4,200.00')).toBeInTheDocument();
    expect(within(await findRow('Pocket cash')).getAllByText('1,500.00 ₼')).toHaveLength(1);
    expect(requestsTo(fetchMock, URLS.listAzn)).toHaveLength(1);
  });

  it('keeps the old amounts with their own currency symbol while the other currency loads', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    mockApi({ ...accountsServer().routes, [URLS.listAzn]: () => pending.promise });
    renderAccounts();
    await findRow('Kapital USD');

    await user.click(screen.getByRole('button', { name: 'AZN' }));

    const cash = await findRow('Pocket cash');
    expect(within(cash).getByText('$882.35')).toBeInTheDocument();
    expect(screen.queryByText('882.35 ₼')).not.toBeInTheDocument();

    pending.resolve(jsonResponse(200, [CASH_AZN]));
    await waitFor(() => expect(within(cash).queryByText('$882.35')).not.toBeInTheDocument());
  });

  it('shows Archive only on an account whose balance is exactly 0', async () => {
    mockApi(accountsServer().routes);
    renderAccounts();

    await findRow('Old wallet');
    expect(screen.getByRole('button', { name: 'Archive Old wallet' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive Kapital USD' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive Pocket cash' })).not.toBeInTheDocument();
  });

  it('offers no Archive for a balance of one cent', async () => {
    mockApi({
      [URLS.listUsd]: jsonResponse(200, [{ ...OLD_WALLET, balanceMinor: 1, displayMinor: 1 }]),
    });
    renderAccounts();

    await findRow('Old wallet');
    expect(screen.queryByRole('button', { name: /^Archive/ })).not.toBeInTheDocument();
  });
});

describe('Bank and cash total', () => {
  const banks = () => screen.getByRole('region', { name: 'Bank and cash' });
  const UNAVAILABLE = 'Total unavailable without exchange rates';

  it('adds up the active accounts in the display currency, converted by the server, and follows the switch', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    await findRow('Kapital USD');

    // $4,200.00 + 1,500.00 ₼ ($882.35) + an empty wallet; the archived euro account adds nothing.
    expect(within(banks()).getByLabelText('$5,082.35')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'AZN' }));

    // 7,140.00 ₼ + 1,500.00 ₼.
    expect(await within(banks()).findByLabelText('8,640.00 ₼')).toBeInTheDocument();
  });

  it('leaves out archived accounts, however much they hold', async () => {
    mockApi({
      ...accountsServer().routes,
      [URLS.listUsd]: jsonResponse(200, [
        { ...KAPITAL_USD, displayMinor: 420000 },
        { ...CASH_AZN, displayMinor: 88235 },
        {
          ...CASH_AZN,
          id: 'acc-closed',
          name: 'Closed cash',
          archived: true,
          balanceMinor: 99999900,
          displayMinor: 58823470,
        },
      ]),
    });
    renderAccounts();
    await findRow('Kapital USD');

    expect(within(banks()).getByLabelText('$5,082.35')).toBeInTheDocument();
  });

  it('lets a negative balance take away from the total', async () => {
    mockApi({
      ...accountsServer().routes,
      [URLS.listUsd]: jsonResponse(200, [
        { ...KAPITAL_USD, displayMinor: 420000 },
        { ...CASH_AZN, balanceMinor: -150000, displayMinor: -88235 },
      ]),
    });
    renderAccounts();

    expect(await within(banks()).findByLabelText('$3,317.65')).toBeInTheDocument();
  });

  it('says the total is unavailable when an account has no amount in the display currency', async () => {
    mockApi({
      [URLS.listUsd]: jsonResponse(503, { error: 'rates_missing' }),
      'GET /api/money/accounts?all=1': jsonResponse(200, [KAPITAL_USD, CASH_AZN]),
      [URLS.walletsUsd]: walletsList([]),
    });
    renderAccounts();
    await findRow('Pocket cash');

    expect(within(banks()).getByText(UNAVAILABLE)).toBeInTheDocument();
    expect(within(banks()).queryByLabelText(/\$/)).not.toBeInTheDocument();
  });

  it('still adds up accounts that are in the display currency when rates are missing', async () => {
    mockApi({
      [URLS.listUsd]: jsonResponse(503, { error: 'rates_missing' }),
      'GET /api/money/accounts?all=1': jsonResponse(200, [
        KAPITAL_USD,
        { ...KAPITAL_USD, id: 'acc-usd-2', name: 'Savings', balanceMinor: 1050 },
      ]),
      [URLS.walletsUsd]: walletsList([]),
    });
    renderAccounts();
    await findRow('Savings');

    expect(within(banks()).getByLabelText('$4,210.50')).toBeInTheDocument();
    expect(within(banks()).queryByText(UNAVAILABLE)).not.toBeInTheDocument();
  });

  it('shows no total without an active account', async () => {
    mockApi({ [URLS.listUsd]: jsonResponse(200, [REVOLUT_EUR]), [URLS.walletsUsd]: walletsList([]) });
    renderAccounts();
    await screen.findByText('No accounts yet. Add your first bank account or cash.');

    expect(within(banks()).queryByText(UNAVAILABLE)).not.toBeInTheDocument();
    expect(within(banks()).queryByLabelText(/\$/)).not.toBeInTheDocument();
  });
});

describe('Archive and Unarchive', () => {
  it('archives an empty account, says so and moves it into the archived group', async () => {
    const user = userEvent.setup();
    const server = accountsServer();
    const fetchMock = mockApi({
      ...server.routes,
      [URLS.patch('acc-wallet')]: () => {
        server.update('acc-wallet', { archived: true });
        return jsonResponse(200, { ...OLD_WALLET, archived: true });
      },
    });
    renderAccounts();
    await findRow('Old wallet');

    await user.click(screen.getByRole('button', { name: 'Archive Old wallet' }));

    expect(await screen.findByText('Account archived')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patch('acc-wallet'))).toEqual([{ archived: true }]);
    await waitFor(() => expect(screen.queryByRole('listitem', { name: 'Old wallet' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Archived (2)' })).toBeInTheDocument();
  });

  it('refreshes the board and the accounts after archiving and after unarchiving', async () => {
    const user = userEvent.setup();
    mockApi({
      ...accountsServer().routes,
      [URLS.patch('acc-wallet')]: jsonResponse(200, { ...OLD_WALLET, archived: true }),
      [URLS.patch('acc-eur')]: jsonResponse(200, { ...REVOLUT_EUR, archived: false }),
    });
    const { client } = renderAccounts();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await findRow('Old wallet');

    await user.click(screen.getByRole('button', { name: 'Archive Old wallet' }));
    await screen.findByText('Account archived');
    const afterArchive = invalidate.mock.calls.map(([filter]) => filter?.queryKey);
    expect(afterArchive).toContainEqual(['home']);
    expect(afterArchive).toContainEqual(['accounts']);

    invalidate.mockClear();
    await user.click(screen.getByRole('button', { name: /^Archived/ }));
    await user.click(await screen.findByRole('button', { name: 'Unarchive Revolut EUR' }));
    await screen.findByText('Account unarchived');
    const afterUnarchive = invalidate.mock.calls.map(([filter]) => filter?.queryKey);
    expect(afterUnarchive).toContainEqual(['home']);
    expect(afterUnarchive).toContainEqual(['accounts']);
  });

  it('keeps the account and says to set the balance to 0 when the server refuses (409 balance_not_zero)', async () => {
    const user = userEvent.setup();
    mockApi({
      ...accountsServer().routes,
      [URLS.patch('acc-wallet')]: jsonResponse(409, { error: 'balance_not_zero' }),
    });
    renderAccounts();
    const row = await findRow('Old wallet');

    await user.click(within(row).getByRole('button', { name: 'Archive Old wallet' }));

    expect(await within(row).findByRole('alert')).toHaveTextContent('Set the balance to 0 before archiving.');
    expect(screen.getByRole('listitem', { name: 'Old wallet' })).toBeInTheDocument();
  });

  it('says it could not archive on a server failure and when offline', async () => {
    const user = userEvent.setup();
    let failure: Response | Error = jsonResponse(500, { error: 'internal' });
    mockApi({
      ...accountsServer().routes,
      [URLS.patch('acc-wallet')]: () => {
        if (failure instanceof Error) throw failure;
        return failure.clone();
      },
    });
    renderAccounts();
    const row = await findRow('Old wallet');

    await user.click(within(row).getByRole('button', { name: 'Archive Old wallet' }));
    expect(await within(row).findByRole('alert')).toHaveTextContent('Couldn’t archive. Try again.');

    failure = new Error('offline');
    await user.click(within(row).getByRole('button', { name: 'Archive Old wallet' }));
    await waitFor(() => expect(within(row).getByRole('alert')).toHaveTextContent(OFFLINE));
  });

  it('keeps the archived group collapsed until it is opened, then lists the archived accounts', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    await findRow('Kapital USD');

    const toggle = screen.getByRole('button', { name: 'Archived (1)' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listitem', { name: 'Revolut EUR' })).not.toBeInTheDocument();

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const archived = await findRow('Revolut EUR');
    expect(within(archived).getByText('0.00 EUR')).toBeInTheDocument();
    expect(within(archived).getByRole('button', { name: 'Unarchive Revolut EUR' })).toBeInTheDocument();
    expect(within(archived).queryByRole('button', { name: 'Edit Revolut EUR' })).not.toBeInTheDocument();

    await user.click(toggle);
    expect(screen.queryByRole('listitem', { name: 'Revolut EUR' })).not.toBeInTheDocument();
  });

  it('opens and closes the archived group from the keyboard', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    await findRow('Kapital USD');

    screen.getByRole('button', { name: 'Archived (1)' }).focus();
    await user.keyboard('{Enter}');
    expect(await findRow('Revolut EUR')).toBeInTheDocument();
    await user.keyboard(' ');
    expect(screen.queryByRole('listitem', { name: 'Revolut EUR' })).not.toBeInTheDocument();
  });

  it('has no archived group when nothing is archived', async () => {
    mockApi(accountsServer([KAPITAL_USD]).routes);
    renderAccounts();

    await findRow('Kapital USD');
    expect(screen.queryByRole('button', { name: /^Archived/ })).not.toBeInTheDocument();
  });

  it('unarchives an account and shows it with the active ones again', async () => {
    const user = userEvent.setup();
    const server = accountsServer();
    const fetchMock = mockApi({
      ...server.routes,
      [URLS.patch('acc-eur')]: () => {
        server.update('acc-eur', { archived: false });
        return jsonResponse(200, { ...REVOLUT_EUR, archived: false });
      },
    });
    renderAccounts();
    await findRow('Kapital USD');
    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));

    await user.click(await screen.findByRole('button', { name: 'Unarchive Revolut EUR' }));

    expect(await screen.findByText('Account unarchived')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patch('acc-eur'))).toEqual([{ archived: false }]);
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Archived/ })).not.toBeInTheDocument());
    expect(screen.getByRole('listitem', { name: 'Revolut EUR' })).toBeInTheDocument();
  });

  it('says it could not unarchive when the request fails', async () => {
    const user = userEvent.setup();
    mockApi({
      ...accountsServer().routes,
      [URLS.patch('acc-eur')]: jsonResponse(500, { error: 'internal' }),
    });
    renderAccounts();
    await findRow('Kapital USD');
    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));

    await user.click(await screen.findByRole('button', { name: 'Unarchive Revolut EUR' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t unarchive. Try again.');
  });
});

describe('Edit and delete', () => {
  it('edits the name, type and currency, sending only what changed', async () => {
    const user = userEvent.setup();
    const server = accountsServer();
    const fetchMock = mockApi({
      ...server.routes,
      [URLS.patch('acc-usd')]: () => {
        server.update('acc-usd', { name: 'Kapital main', currency: 'AZN' });
        return jsonResponse(200, { ...KAPITAL_USD, name: 'Kapital main', currency: 'AZN' });
      },
    });
    renderAccounts();
    await findRow('Kapital USD');

    const sheet = await openSheet(user, 'Edit Kapital USD', 'Edit account');
    const name = within(sheet).getByLabelText('Name');
    expect(name).toHaveValue('Kapital USD');
    await user.clear(name);
    await user.type(name, 'Kapital main');
    await user.selectOptions(within(sheet).getByLabelText('Currency'), 'AZN');
    expect(within(sheet).getByText(/keeps its number and becomes AZN/)).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Account saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patch('acc-usd'))).toEqual([{ name: 'Kapital main', currency: 'AZN' }]);
    expect(await findRow('Kapital main')).toBeInTheDocument();
  });

  it('saves a new name and a new balance together, the name first', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.patch('acc-azn')]: jsonResponse(200, { ...CASH_AZN, name: 'Jar' }),
      [URLS.setBalance('acc-azn')]: jsonResponse(200, { account: CASH_AZN, correction: null }),
    });
    renderAccounts();
    await findRow('Pocket cash');

    const sheet = await openSheet(user, 'Edit Pocket cash', 'Edit account');
    await user.clear(within(sheet).getByLabelText('Name'));
    await user.type(within(sheet).getByLabelText('Name'), 'Jar');
    await user.clear(within(sheet).getByLabelText('Balance'));
    await user.type(within(sheet).getByLabelText('Balance'), '1450');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Account saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patch('acc-azn'))).toEqual([{ name: 'Jar' }]);
    expect(requestsTo(fetchMock, URLS.setBalance('acc-azn'))).toEqual([{ balance: '1450.00', date: TODAY }]);
  });

  it('deletes an account from the trash icon after the confirmation', async () => {
    const user = userEvent.setup();
    const server = accountsServer();
    const fetchMock = mockApi({
      ...server.routes,
      [URLS.remove('acc-usd')]: () => {
        server.remove('acc-usd');
        return jsonResponse(204);
      },
    });
    renderAccounts();
    await findRow('Kapital USD');

    await user.click(screen.getByRole('button', { name: 'Delete Kapital USD' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete Kapital USD?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete account' }));

    expect(await screen.findByText('Account deleted')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.remove('acc-usd'))).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole('listitem', { name: 'Kapital USD' })).not.toBeInTheDocument());
  });

  it('deletes an archived account, and Cancel sends nothing', async () => {
    const user = userEvent.setup();
    const server = accountsServer();
    const fetchMock = mockApi({
      ...server.routes,
      [URLS.remove('acc-eur')]: () => {
        server.remove('acc-eur');
        return jsonResponse(204);
      },
    });
    renderAccounts();
    await findRow('Kapital USD');
    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));

    await user.click(await screen.findByRole('button', { name: 'Delete Revolut EUR' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
    expect(requestsTo(fetchMock, URLS.remove('acc-eur'))).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Delete Revolut EUR' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete account' }));
    expect(await screen.findByText('Account deleted')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Archived/ })).not.toBeInTheDocument());
  });
});

describe('New account', () => {
  async function openNewAccount(user: User) {
    return openSheet(user, 'New account', 'New account');
  }

  it('starts as a bank account in the selected currency with an empty opening balance', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();

    const dialog = await openNewAccount(user);

    expect(within(dialog).getByLabelText('Name')).toHaveValue('');
    expect(within(dialog).getByRole('radio', { name: 'Bank' })).toBeChecked();
    expect(within(dialog).getByLabelText('Currency')).toHaveValue('USD');
    expect(within(dialog).getByLabelText('Opening balance')).toHaveValue('');
    expect(within(dialog).getByLabelText('Name')).toHaveFocus();
  });

  it('creates an account with a comma amount, says so, closes and lists it', async () => {
    const user = userEvent.setup();
    const server = accountsServer();
    const fetchMock = mockApi({
      ...server.routes,
      [URLS.create]: () => {
        const created = { ...CASH_AZN, id: 'acc-new', name: 'Savings', balanceMinor: 150050 };
        server.add(created);
        return jsonResponse(201, created);
      },
    });
    renderAccounts();
    await findRow('Kapital USD');
    const dialog = await openNewAccount(user);

    await user.type(within(dialog).getByLabelText('Name'), '  Savings ');
    await user.click(within(dialog).getByRole('radio', { name: 'Cash' }));
    await user.selectOptions(within(dialog).getByLabelText('Currency'), 'AZN');
    await user.type(within(dialog).getByLabelText('Opening balance'), '1 500,50');
    await user.click(within(dialog).getByRole('button', { name: 'Add account' }));

    expect(await screen.findByText('Account added')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.create)).toEqual([
      { name: 'Savings', type: 'cash', currency: 'AZN', openingBalance: '1500.50' },
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await findRow('Savings')).toBeInTheDocument();
  });

  it('opens an empty account when the opening balance is left blank', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.create]: jsonResponse(201, { ...OLD_WALLET, id: 'acc-new' }),
    });
    renderAccounts();
    const dialog = await openNewAccount(user);

    await user.type(within(dialog).getByLabelText('Name'), 'Jar');
    await user.click(within(dialog).getByRole('button', { name: 'Add account' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.create)).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.create)[0]).toMatchObject({ openingBalance: '0.00' });
  });

  it('allows a negative opening balance, such as a card with a debt', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.create]: jsonResponse(201, { ...OLD_WALLET, id: 'acc-new' }),
    });
    renderAccounts();
    const dialog = await openNewAccount(user);

    await user.type(within(dialog).getByLabelText('Name'), 'Card');
    await user.type(within(dialog).getByLabelText('Opening balance'), '-200');
    await user.click(within(dialog).getByRole('button', { name: 'Add account' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.create)).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.create)[0]).toMatchObject({ openingBalance: '-200.00' });
  });

  it('asks for a name before sending anything', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openNewAccount(user);

    await user.type(within(dialog).getByLabelText('Name'), '   ');
    await user.click(within(dialog).getByRole('button', { name: 'Add account' }));

    const name = within(dialog).getByLabelText('Name');
    expect(within(dialog).getByText('Enter a name.')).toBeInTheDocument();
    expect(name).toBeInvalid();
    expect(name).toHaveAccessibleDescription('Enter a name.');
    expect(requestsTo(fetchMock, URLS.create)).toHaveLength(0);
  });

  it('rejects a name longer than 60 characters', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openNewAccount(user);

    await user.type(within(dialog).getByLabelText('Name'), 'x'.repeat(61));
    await user.click(within(dialog).getByRole('button', { name: 'Add account' }));

    expect(within(dialog).getByText('Use 60 characters or fewer.')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.create)).toHaveLength(0);
  });

  it('rejects an opening balance that is not an amount, and clears the message when it is fixed', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openNewAccount(user);

    await user.type(within(dialog).getByLabelText('Name'), 'Jar');
    await user.type(within(dialog).getByLabelText('Opening balance'), '1.234');
    await user.click(within(dialog).getByRole('button', { name: 'Add account' }));

    expect(within(dialog).getByText('Enter an amount like 1500.00.')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.create)).toHaveLength(0);

    await user.type(within(dialog).getByLabelText('Opening balance'), '{Backspace}');
    expect(within(dialog).queryByText('Enter an amount like 1500.00.')).not.toBeInTheDocument();
  });

  it('shows the server message next to the field it belongs to (400 validation)', async () => {
    const user = userEvent.setup();
    mockApi({
      ...accountsServer().routes,
      [URLS.create]: jsonResponse(400, {
        error: 'validation',
        issues: [{ path: ['name'], message: 'Too small: expected string to have >=1 characters' }],
      }),
    });
    renderAccounts();
    const dialog = await openNewAccount(user);

    await user.type(within(dialog).getByLabelText('Name'), 'Jar');
    await user.click(within(dialog).getByRole('button', { name: 'Add account' }));

    expect(await within(dialog).findByLabelText('Name')).toHaveAccessibleDescription(
      'Too small: expected string to have >=1 characters',
    );
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the sheet open with an inline message when saving fails', async () => {
    const user = userEvent.setup();
    mockApi({
      ...accountsServer().routes,
      [URLS.create]: jsonResponse(500, { error: 'internal' }),
    });
    renderAccounts();
    const dialog = await openNewAccount(user);

    await user.type(within(dialog).getByLabelText('Name'), 'Jar');
    await user.click(within(dialog).getByRole('button', { name: 'Add account' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Couldn’t save. Try again.');
    expect(screen.getByRole('dialog', { name: 'New account' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Jar');
  });

  it('says the app is offline when the network fails', async () => {
    const user = userEvent.setup();
    mockApi({ ...accountsServer().routes, [URLS.create]: new Error('offline') });
    renderAccounts();
    const dialog = await openNewAccount(user);

    await user.type(within(dialog).getByLabelText('Name'), 'Jar');
    await user.click(within(dialog).getByRole('button', { name: 'Add account' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(OFFLINE);
  });

  it('sends one request for a double tap and disables the button while saving', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    const fetchMock = mockApi({ ...accountsServer().routes, [URLS.create]: () => pending.promise });
    renderAccounts();
    const dialog = await openNewAccount(user);
    await user.type(within(dialog).getByLabelText('Name'), 'Jar');

    submitTwice(within(dialog).getByRole('button', { name: 'Add account' }).closest('form')!);

    const button = await within(dialog).findByRole('button', { name: 'Adding account…' });
    expect(button).toBeDisabled();
    expect(requestsTo(fetchMock, URLS.create)).toHaveLength(1);
    pending.resolve(jsonResponse(201, { ...OLD_WALLET, id: 'acc-new' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('works from the keyboard: Enter saves, arrows pick the type and Escape closes', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.create]: jsonResponse(201, { ...OLD_WALLET, id: 'acc-new' }),
    });
    renderAccounts();
    const dialog = await openNewAccount(user);

    await user.type(within(dialog).getByLabelText('Name'), 'Jar');
    await user.tab();
    expect(within(dialog).getByRole('radio', { name: 'Bank' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(within(dialog).getByRole('radio', { name: 'Cash' })).toBeChecked();
    await user.keyboard('{Enter}');

    await waitFor(() => expect(requestsTo(fetchMock, URLS.create)).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.create)[0]).toMatchObject({ name: 'Jar', type: 'cash' });
  });

  it('closes on Escape without sending anything and returns focus to the button', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(accountsServer().routes);
    renderAccounts();
    await openNewAccount(user);

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'New account' })).toHaveFocus();
    expect(requestsTo(fetchMock, URLS.create)).toHaveLength(0);
  });
});

describe('Balance in the edit sheet', () => {
  async function openSetBalance(user: User, name: string) {
    await findRow(name);
    return openSheet(user, `Edit ${name}`, 'Edit account');
  }

  /** Replaces the prefilled balance with `text`. */
  async function typeBalance(user: User, dialog: HTMLElement, text: string) {
    const field = within(dialog).getByLabelText('Balance');
    await user.clear(field);
    if (text !== '') await user.type(field, text);
  }

  it('starts with the current balance and previews a decrease as Unrecorded', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openSetBalance(user, 'Pocket cash');

    expect(within(dialog).getByLabelText('Balance')).toHaveValue('1500.00');
    expect(within(dialog).queryByText(/^Records/)).not.toBeInTheDocument();

    await typeBalance(user, dialog, '1450');

    expect(within(dialog).getByText('Records −50.00 ₼ as Unrecorded')).toBeInTheDocument();
  });

  it('previews an increase with an explicit plus sign in the account currency', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openSetBalance(user, 'Kapital USD');

    await typeBalance(user, dialog, '4220');

    expect(within(dialog).getByText('Records +$20.00 as Unrecorded')).toBeInTheDocument();
  });

  it('shows no preview when the balance is typed back unchanged', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openSetBalance(user, 'Pocket cash');

    await typeBalance(user, dialog, '1500');

    expect(within(dialog).queryByText(/^Records/)).not.toBeInTheDocument();
  });

  it('allows a negative target balance and previews the drop from the current one', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openSetBalance(user, 'Pocket cash');

    await typeBalance(user, dialog, '-100');

    expect(within(dialog).getByText('Records −1,600.00 ₼ as Unrecorded')).toBeInTheDocument();
  });

  it('accepts a comma decimal in the preview and the request', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.setBalance('acc-azn')]: jsonResponse(200, { account: CASH_AZN, correction: null }),
    });
    renderAccounts();
    const dialog = await openSetBalance(user, 'Pocket cash');

    await typeBalance(user, dialog, '1450,5');
    expect(within(dialog).getByText('Records −49.50 ₼ as Unrecorded')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.setBalance('acc-azn'))).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.setBalance('acc-azn'))[0]).toEqual({
      balance: '1450.50',
      date: TODAY,
    });
  });

  it('shows no preview for something that is not an amount', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openSetBalance(user, 'Pocket cash');

    await typeBalance(user, dialog, 'abc');

    expect(within(dialog).queryByText(/^Records/)).not.toBeInTheDocument();
  });

  it('saves the real balance for today, says so, closes and shows the new balance', async () => {
    const user = userEvent.setup();
    const server = accountsServer();
    const fetchMock = mockApi({
      ...server.routes,
      [URLS.setBalance('acc-azn')]: () => {
        server.update('acc-azn', { balanceMinor: 145000 });
        return jsonResponse(200, {
          account: { ...CASH_AZN, balanceMinor: 145000 },
          correction: { id: 'tx-correction' },
        });
      },
    });
    renderAccounts();
    const dialog = await openSetBalance(user, 'Pocket cash');

    await typeBalance(user, dialog, '1450');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Account saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.setBalance('acc-azn'))).toEqual([{ balance: '1450.00', date: TODAY }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await within(await findRow('Pocket cash')).findByText('1,450.00 ₼')).toBeInTheDocument();
  });

  it('refreshes the board and the accounts after saving', async () => {
    const user = userEvent.setup();
    mockApi({
      ...accountsServer().routes,
      [URLS.setBalance('acc-azn')]: jsonResponse(200, { account: CASH_AZN, correction: null }),
    });
    const { client } = renderAccounts();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const dialog = await openSetBalance(user, 'Pocket cash');

    await typeBalance(user, dialog, '1450');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await screen.findByText('Account saved');
    const keys = invalidate.mock.calls.map(([filter]) => filter?.queryKey);
    expect(keys).toContainEqual(['home']);
    expect(keys).toContainEqual(['accounts']);
  });

  it('asks for an amount before sending anything', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openSetBalance(user, 'Pocket cash');
    await typeBalance(user, dialog, '');

    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(within(dialog).getByLabelText('Balance')).toHaveAccessibleDescription('Enter an amount like 1450.00.');
    expect(within(dialog).getByLabelText('Balance')).toBeInvalid();
    expect(requestsTo(fetchMock, URLS.setBalance('acc-azn'))).toHaveLength(0);
  });

  it('shows the inline message for a pasted balance too large to store', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openSetBalance(user, 'Pocket cash');
    await typeBalance(user, dialog, '');
    await user.paste(TOO_LARGE_AMOUNT);

    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(within(dialog).getByLabelText('Balance')).toHaveAccessibleDescription('Enter an amount like 1450.00.');
    expect(requestsTo(fetchMock, URLS.setBalance('acc-azn'))).toHaveLength(0);
  });

  it.each([
    ['409 account_archived', jsonResponse(409, { error: 'account_archived' }), 'This account is archived.'],
    ['404 not_found', jsonResponse(404, { error: 'not_found' }), 'That account no longer exists.'],
    ['500', jsonResponse(500, { error: 'internal' }), 'Couldn’t save. Try again.'],
    ['a network failure', new Error('offline'), OFFLINE],
  ])('keeps the sheet open and explains a failure (%s)', async (_name, failure, message) => {
    const user = userEvent.setup();
    mockApi({ ...accountsServer().routes, [URLS.setBalance('acc-azn')]: failure });
    renderAccounts();
    const dialog = await openSetBalance(user, 'Pocket cash');

    await typeBalance(user, dialog, '1450');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('dialog', { name: 'Edit account' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Balance')).toHaveValue('1450');
  });

  it('shows a server validation message next to the balance field', async () => {
    const user = userEvent.setup();
    mockApi({
      ...accountsServer().routes,
      [URLS.setBalance('acc-azn')]: jsonResponse(400, {
        error: 'validation',
        issues: [{ path: ['balance'], message: 'Use a number with up to 2 decimals.' }],
      }),
    });
    renderAccounts();
    const dialog = await openSetBalance(user, 'Pocket cash');

    await typeBalance(user, dialog, '1450');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(within(dialog).getByLabelText('Balance')).toHaveAccessibleDescription(
        'Use a number with up to 2 decimals.',
      ),
    );
  });

  it('sends one request for a double tap and shows the saving state', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.setBalance('acc-azn')]: () => pending.promise,
    });
    renderAccounts();
    const dialog = await openSetBalance(user, 'Pocket cash');
    await typeBalance(user, dialog, '1450');

    submitTwice(within(dialog).getByRole('button', { name: 'Save' }).closest('form')!);

    expect(await within(dialog).findByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(requestsTo(fetchMock, URLS.setBalance('acc-azn'))).toHaveLength(1);
    pending.resolve(jsonResponse(200, { account: CASH_AZN, correction: null }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('is saved with Enter from the keyboard', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.setBalance('acc-azn')]: jsonResponse(200, { account: CASH_AZN, correction: null }),
    });
    renderAccounts();
    const dialog = await openSetBalance(user, 'Pocket cash');

    await typeBalance(user, dialog, '1450{Enter}');

    await waitFor(() => expect(requestsTo(fetchMock, URLS.setBalance('acc-azn'))).toHaveLength(1));
  });
});

describe('Move money', () => {
  async function openMoveMoney(user: User) {
    await findRow('Kapital USD');
    return openSheet(user, 'Move money', 'Move money');
  }

  /** The names of the options a select offers. */
  function optionsOf(select: HTMLElement) {
    return within(select)
      .getAllByRole('option')
      .map((option) => option.textContent);
  }

  it('draws the tabs as the segmented pill of the Expenses tabs: the chosen one ink with white text', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openMoveMoney(user);

    const strip = within(dialog).getByRole('tablist', { name: 'Kind of move' });
    expect(strip).toHaveClass('rounded-full', 'p-1');
    expect(strip).not.toHaveClass('border');
    const [chosen, other] = within(strip).getAllByRole('tab');
    expect(chosen).toHaveClass('min-h-11', 'rounded-full', 'bg-ink', 'text-white');
    expect(other).toHaveClass('min-h-11', 'rounded-full', 'text-ink');
    expect(other).not.toHaveClass('bg-ink');
  });

  it('opens on Between accounts with three tabs and never offers an archived account', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openMoveMoney(user);

    const tabs = within(dialog).getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Between accounts', 'From crypto', 'To crypto']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByRole('tabpanel')).toBeInTheDocument();
    expect(optionsOf(within(dialog).getByLabelText('From'))).toEqual([
      'Kapital USD',
      'Pocket cash (AZN)',
      'Old wallet (AZN)',
    ]);
  });

  it('leaves the From account out of the To list, and moves To off a From that was just picked', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openMoveMoney(user);

    const to = within(dialog).getByLabelText('To');
    expect(optionsOf(to)).toEqual(['Pocket cash (AZN)', 'Old wallet (AZN)']);
    expect(to).toHaveValue('acc-azn');

    await user.selectOptions(within(dialog).getByLabelText('From'), 'Pocket cash (AZN)');

    expect(optionsOf(to)).toEqual(['Kapital USD', 'Old wallet (AZN)']);
    expect(to).toHaveValue('acc-usd');
  });

  it('asks for two amounts, Sent and Received, when the currencies differ, and posts both', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.transfer]: jsonResponse(201, { out: {}, in: {} }),
    });
    renderAccounts();
    const dialog = await openMoveMoney(user);

    expect(within(dialog).queryByLabelText('Amount')).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText('Sent')).toHaveAccessibleDescription('USD');
    expect(within(dialog).getByLabelText('Received')).toHaveAccessibleDescription('AZN');
    await user.type(within(dialog).getByLabelText('Sent'), '100');
    await user.type(within(dialog).getByLabelText('Received'), '169,5');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Transfer saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.transfer)).toEqual([
      {
        id: ANY_ID,
        fromAccountId: 'acc-usd',
        toAccountId: 'acc-azn',
        amountOut: '100.00',
        amountIn: '169.50',
        date: TODAY,
      },
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('asks for one Amount when both accounts have the same currency and sends it as both amounts', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.transfer]: jsonResponse(201, { out: {}, in: {} }),
    });
    renderAccounts();
    const dialog = await openMoveMoney(user);

    await user.selectOptions(within(dialog).getByLabelText('From'), 'Pocket cash (AZN)');
    await user.selectOptions(within(dialog).getByLabelText('To'), 'Old wallet (AZN)');

    expect(within(dialog).queryByLabelText('Sent')).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Received')).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Amount'), '25,50');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(requestsTo(fetchMock, URLS.transfer)).toHaveLength(1));
    expect(requestsTo(fetchMock, URLS.transfer)[0]).toEqual({
      id: ANY_ID,
      fromAccountId: 'acc-azn',
      toAccountId: 'acc-wallet',
      amountOut: '25.50',
      amountIn: '25.50',
      date: TODAY,
    });
  });

  it('switches between one and two amount fields as the accounts change', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openMoveMoney(user);

    expect(within(dialog).getByLabelText('Sent')).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText('To'), 'Old wallet (AZN)');
    expect(within(dialog).getByLabelText('Received')).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText('From'), 'Pocket cash (AZN)');
    expect(within(dialog).getByLabelText('Amount')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Received')).not.toBeInTheDocument();
  });

  it('refreshes the board and the accounts after a transfer', async () => {
    const user = userEvent.setup();
    mockApi({
      ...accountsServer().routes,
      [URLS.transfer]: jsonResponse(201, { out: {}, in: {} }),
    });
    const { client } = renderAccounts();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const dialog = await openMoveMoney(user);

    await user.type(within(dialog).getByLabelText('Sent'), '10');
    await user.type(within(dialog).getByLabelText('Received'), '17');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await screen.findByText('Transfer saved');
    const keys = invalidate.mock.calls.map(([filter]) => filter?.queryKey);
    expect(keys).toContainEqual(['home']);
    expect(keys).toContainEqual(['accounts']);
    expect(keys).toContainEqual(['analytics']);
  });

  it('asks for the missing amounts next to their fields before sending anything', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openMoveMoney(user);

    await user.type(within(dialog).getByLabelText('Sent'), '0');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(within(dialog).getByLabelText('Sent')).toHaveAccessibleDescription('USD Enter an amount like 12.50.');
    expect(within(dialog).getByLabelText('Received')).toHaveAccessibleDescription('AZN Enter an amount like 12.50.');
    expect(requestsTo(fetchMock, URLS.transfer)).toHaveLength(0);
  });

  it('shows the inline message for a pasted amount too large to store', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openMoveMoney(user);
    await user.click(within(dialog).getByLabelText('Sent'));
    await user.paste(TOO_LARGE_AMOUNT);
    await user.type(within(dialog).getByLabelText('Received'), '17');

    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(within(dialog).getByLabelText('Sent')).toHaveAccessibleDescription('USD Enter an amount like 12.50.');
    expect(requestsTo(fetchMock, URLS.transfer)).toHaveLength(0);
  });

  it('says a second account is needed to move money between accounts, but crypto still works', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer([KAPITAL_USD]).routes);
    renderAccounts();
    const dialog = await openMoveMoney(user);

    expect(within(dialog).getByText('Add a second account to move money between accounts.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('tab', { name: 'From crypto' }));
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it.each([
    ['409 account_archived', jsonResponse(409, { error: 'account_archived' }), 'This account is archived.'],
    ['404 not_found', jsonResponse(404, { error: 'not_found' }), 'That account no longer exists.'],
    ['500', jsonResponse(500, { error: 'internal' }), 'Couldn’t save. Try again.'],
    ['a network failure', new Error('offline'), OFFLINE],
  ])('keeps the sheet open and explains a failed transfer (%s)', async (_name, failure, message) => {
    const user = userEvent.setup();
    mockApi({ ...accountsServer().routes, [URLS.transfer]: failure });
    renderAccounts();
    const dialog = await openMoveMoney(user);

    await user.type(within(dialog).getByLabelText('Sent'), '10');
    await user.type(within(dialog).getByLabelText('Received'), '17');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('dialog', { name: 'Move money' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Sent')).toHaveValue('10');
  });

  it('shows server validation messages next to Sent, Received and To', async () => {
    const user = userEvent.setup();
    mockApi({
      ...accountsServer().routes,
      [URLS.transfer]: jsonResponse(400, {
        error: 'validation',
        issues: [
          { path: ['amountIn'], message: 'Use a positive number with up to 2 decimals.' },
          { path: ['toAccountId'], message: 'Pick a different account to move the money to.' },
        ],
      }),
    });
    renderAccounts();
    const dialog = await openMoveMoney(user);

    await user.type(within(dialog).getByLabelText('Sent'), '10');
    await user.type(within(dialog).getByLabelText('Received'), '17');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(within(dialog).getByLabelText('Received')).toHaveAccessibleDescription(
        'AZN Use a positive number with up to 2 decimals.',
      ),
    );
    expect(within(dialog).getByLabelText('To')).toHaveAccessibleDescription(
      'Pick a different account to move the money to.',
    );
  });

  it('sends the same id again when a failed transfer is retried, so it cannot be counted twice', async () => {
    const user = userEvent.setup();
    stubIds(ID_1, ID_2);
    let calls = 0;
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.transfer]: () =>
        ++calls === 1 ? Promise.reject(new Error('offline')) : jsonResponse(201, { out: {}, in: {} }),
    });
    renderAccounts();
    const dialog = await openMoveMoney(user);
    await user.type(within(dialog).getByLabelText('Sent'), '100');
    await user.type(within(dialog).getByLabelText('Received'), '170');

    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(OFFLINE);
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Transfer saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.transfer).map((body) => (body as { id: string }).id)).toEqual([ID_1, ID_1]);
  });

  it('sends the same id again when a failed crypto move is retried', async () => {
    const user = userEvent.setup();
    stubIds(ID_1, ID_2);
    let calls = 0;
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.cryptoMove]: () => (++calls === 1 ? jsonResponse(500, { error: 'internal' }) : jsonResponse(201, {})),
    });
    renderAccounts();
    const dialog = await openMoveMoney(user);
    await user.click(within(dialog).getByRole('tab', { name: 'To crypto' }));
    await user.type(within(dialog).getByLabelText('Amount'), '300');

    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Couldn’t save. Try again.');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.cryptoMove).map((body) => (body as { id: string }).id)).toEqual([ID_1, ID_1]);
  });

  it('explains an id the server already saved with other amounts, and sends a new id next time', async () => {
    const user = userEvent.setup();
    stubIds(ID_1, ID_2);
    let calls = 0;
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.transfer]: () =>
        ++calls === 1 ? jsonResponse(409, { error: 'id_conflict' }) : jsonResponse(201, { out: {}, in: {} }),
    });
    renderAccounts();
    const dialog = await openMoveMoney(user);
    await user.type(within(dialog).getByLabelText('Sent'), '100');
    await user.type(within(dialog).getByLabelText('Received'), '170');

    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'An earlier try may have been saved. Check the balances, then save again.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Transfer saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.transfer).map((body) => (body as { id: string }).id)).toEqual([ID_1, ID_2]);
  });

  it('starts a new move with a new id each time the sheet opens', async () => {
    const user = userEvent.setup();
    stubIds(ID_1, ID_2);
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.transfer]: () => jsonResponse(201, { out: {}, in: {} }),
    });
    renderAccounts();

    for (const sent of ['100', '50']) {
      const dialog = await openMoveMoney(user);
      await user.type(within(dialog).getByLabelText('Sent'), sent);
      await user.type(within(dialog).getByLabelText('Received'), sent);
      await user.click(within(dialog).getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    }

    expect(requestsTo(fetchMock, URLS.transfer).map((body) => (body as { id: string }).id)).toEqual([ID_1, ID_2]);
  });

  it('sends one transfer for a double tap', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.transfer]: () => pending.promise,
    });
    renderAccounts();
    const dialog = await openMoveMoney(user);
    await user.type(within(dialog).getByLabelText('Sent'), '10');
    await user.type(within(dialog).getByLabelText('Received'), '17');

    submitTwice(within(dialog).getByRole('button', { name: 'Save' }).closest('form')!);

    expect(await within(dialog).findByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(requestsTo(fetchMock, URLS.transfer)).toHaveLength(1);
    pending.resolve(jsonResponse(201, { out: {}, in: {} }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('moves between the tabs with the arrow keys, Home and End', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openMoveMoney(user);

    within(dialog).getByRole('tab', { name: 'Between accounts' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(within(dialog).getByRole('tab', { name: 'From crypto' })).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByRole('tab', { name: 'From crypto' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(within(dialog).getByRole('tab', { name: 'To crypto' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowRight}');
    expect(within(dialog).getByRole('tab', { name: 'Between accounts' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowLeft}');
    expect(within(dialog).getByRole('tab', { name: 'To crypto' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Home}');
    expect(within(dialog).getByRole('tab', { name: 'Between accounts' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{End}');
    expect(within(dialog).getByRole('tab', { name: 'To crypto' })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps only the selected tab in the tab order', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openMoveMoney(user);

    expect(within(dialog).getByRole('tab', { name: 'Between accounts' })).toHaveAttribute('tabindex', '0');
    expect(within(dialog).getByRole('tab', { name: 'From crypto' })).toHaveAttribute('tabindex', '-1');
    await user.click(within(dialog).getByRole('tab', { name: 'To crypto' }));
    expect(within(dialog).getByRole('tab', { name: 'To crypto' })).toHaveAttribute('tabindex', '0');
    expect(within(dialog).getByRole('tab', { name: 'Between accounts' })).toHaveAttribute('tabindex', '-1');
  });

  it('records money coming from crypto into an account', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.cryptoMove]: jsonResponse(201, {}),
    });
    renderAccounts();
    const dialog = await openMoveMoney(user);

    await user.click(within(dialog).getByRole('tab', { name: 'From crypto' }));
    expect(optionsOf(within(dialog).getByLabelText('To account'))).toEqual([
      'Kapital USD',
      'Pocket cash (AZN)',
      'Old wallet (AZN)',
    ]);
    await user.selectOptions(within(dialog).getByLabelText('To account'), 'Kapital USD');
    expect(within(dialog).getByLabelText('Amount')).toHaveAccessibleDescription('USD');
    await user.type(within(dialog).getByLabelText('Amount'), '1 690,5');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.cryptoMove)).toEqual([
      { id: ANY_ID, accountId: 'acc-usd', direction: 'from_crypto', amount: '1690.50', date: TODAY },
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('records money sent to crypto from an account', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({
      ...accountsServer().routes,
      [URLS.cryptoMove]: jsonResponse(201, {}),
    });
    renderAccounts();
    const dialog = await openMoveMoney(user);

    await user.click(within(dialog).getByRole('tab', { name: 'To crypto' }));
    await user.selectOptions(within(dialog).getByLabelText('From account'), 'Pocket cash (AZN)');
    await user.type(within(dialog).getByLabelText('Amount'), '300');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.cryptoMove)).toEqual([
      { id: ANY_ID, accountId: 'acc-azn', direction: 'to_crypto', amount: '300.00', date: TODAY },
    ]);
  });

  it('asks for an amount in the crypto tabs before sending anything', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi(accountsServer().routes);
    renderAccounts();
    const dialog = await openMoveMoney(user);

    await user.click(within(dialog).getByRole('tab', { name: 'To crypto' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(within(dialog).getByLabelText('Amount')).toHaveAccessibleDescription('USD Enter an amount like 12.50.');
    expect(requestsTo(fetchMock, URLS.cryptoMove)).toHaveLength(0);
  });

  it.each([
    ['409 account_archived', jsonResponse(409, { error: 'account_archived' }), 'This account is archived.'],
    ['404 not_found', jsonResponse(404, { error: 'not_found' }), 'That account no longer exists.'],
    ['500', jsonResponse(500, { error: 'internal' }), 'Couldn’t save. Try again.'],
    ['a network failure', new Error('offline'), OFFLINE],
  ])('keeps the sheet open and explains a failed crypto move (%s)', async (_name, failure, message) => {
    const user = userEvent.setup();
    mockApi({ ...accountsServer().routes, [URLS.cryptoMove]: failure });
    renderAccounts();
    const dialog = await openMoveMoney(user);

    await user.click(within(dialog).getByRole('tab', { name: 'To crypto' }));
    await user.type(within(dialog).getByLabelText('Amount'), '300');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('dialog', { name: 'Move money' })).toBeInTheDocument();
  });

  it('shows a server validation message next to the amount of a crypto move', async () => {
    const user = userEvent.setup();
    mockApi({
      ...accountsServer().routes,
      [URLS.cryptoMove]: jsonResponse(400, {
        error: 'validation',
        issues: [{ path: ['amount'], message: 'Must be more than zero.' }],
      }),
    });
    renderAccounts();
    const dialog = await openMoveMoney(user);

    await user.click(within(dialog).getByRole('tab', { name: 'From crypto' }));
    await user.type(within(dialog).getByLabelText('Amount'), '5');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(within(dialog).getByLabelText('Amount')).toHaveAccessibleDescription('USD Must be more than zero.'),
    );
  });

  it('closes on Escape and returns focus to the Move money button', async () => {
    const user = userEvent.setup();
    mockApi(accountsServer().routes);
    renderAccounts();
    await openMoveMoney(user);

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Move money' })).toHaveFocus();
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

  const moveMoney = (user: User) => findRow('Kapital USD').then(() => openSheet(user, 'Move money', 'Move money'));

  const cases: Case[] = [
    {
      name: 'a new account',
      open: (user) => openSheet(user, 'New account', 'New account'),
      fill: async (user, dialog) => {
        await user.type(within(dialog).getByLabelText('Name'), 'Jar');
        return within(dialog).getByLabelText('Name');
      },
      button: 'Add account',
      route: URLS.create,
      done: { ...OLD_WALLET, id: 'acc-new' },
      toast: 'Account added',
      dialogName: 'New account',
    },
    {
      name: 'a set balance',
      open: (user) => findRow('Pocket cash').then(() => openSheet(user, 'Edit Pocket cash', 'Edit account')),
      fill: async (user, dialog) => {
        await user.clear(within(dialog).getByLabelText('Balance'));
        await user.type(within(dialog).getByLabelText('Balance'), '1450');
        return within(dialog).getByLabelText('Balance');
      },
      button: 'Save',
      route: URLS.setBalance('acc-azn'),
      done: { account: CASH_AZN, correction: null },
      toast: 'Account saved',
      dialogName: 'Edit account',
    },
    {
      name: 'a transfer',
      open: moveMoney,
      fill: async (user, dialog) => {
        await user.type(within(dialog).getByLabelText('Sent'), '10');
        await user.type(within(dialog).getByLabelText('Received'), '17');
        return within(dialog).getByLabelText('Sent');
      },
      button: 'Save',
      route: URLS.transfer,
      done: { out: {}, in: {} },
      toast: 'Transfer saved',
      dialogName: 'Move money',
    },
    {
      name: 'a crypto move',
      open: async (user) => {
        const dialog = await moveMoney(user);
        await user.click(within(dialog).getByRole('tab', { name: 'To crypto' }));
        return dialog;
      },
      fill: async (user, dialog) => {
        await user.type(within(dialog).getByLabelText('Amount'), '300');
        return within(dialog).getByLabelText('Amount');
      },
      button: 'Save',
      route: URLS.cryptoMove,
      done: {},
      toast: 'Saved',
      dialogName: 'Move money',
    },
  ];

  it.each(cases)(
    'still finishes $name: the toast shows and the sheet closes',
    async ({ open, fill, button, route, done, toast }) => {
      const user = userEvent.setup();
      const pending = deferred();
      mockApi({ ...accountsServer().routes, [route]: () => pending.promise });
      renderAccounts();
      const dialog = await open(user);
      const field = await fill(user, dialog);
      await user.click(within(dialog).getByRole('button', { name: button }));
      expect(await within(dialog).findByRole('button', { name: /…$/ })).toBeDisabled();

      await user.type(field, '5');
      pending.resolve(jsonResponse(201, done));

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
        ...accountsServer().routes,
        [route]: () => (++calls === 1 ? pending.promise : jsonResponse(500, { error: 'internal' })),
      });
      renderAccounts();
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
