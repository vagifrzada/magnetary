import type { TokenView, WalletView } from '@magnetary/shared';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred, jsonResponse, mockApi, requestsTo } from '../../test-utils';
import {
  ETH_WALLET,
  noAccountsRoutes,
  NOW,
  OLD_WALLET,
  renderCrypto,
  SOL_ADDRESS,
  SOL_TOKEN,
  SOL_WALLET,
  SOLANA_OK,
  SPAM_TOKEN,
  URLS,
  USDC_TOKEN,
  walletsServer,
} from './cryptoFixtures';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const PAGE = `/accounts/wallets/${SOL_WALLET.id}`;
const SECRET_ERROR = 'That looks like a private key or seed phrase. Never share it. Paste the public address instead.';

function setup(routes: Record<string, Parameters<typeof mockApi>[0][string]> = {}, path = PAGE) {
  const server = walletsServer([SOL_WALLET, OLD_WALLET]);
  const fetchMock = mockApi({ ...noAccountsRoutes(), ...server.routes, ...routes });
  return { server, fetchMock, ...renderCrypto(path) };
}

const findToken = (symbol: string) => screen.findByRole('listitem', { name: symbol });

describe('WalletPage', () => {
  it('shows the label, a short address, the value and the return', async () => {
    setup();

    expect(await screen.findByRole('heading', { level: 1, name: 'Main Solana' })).toBeInTheDocument();
    expect(screen.getByText('9xQeWv…VFin')).toBeInTheDocument();
    expect(screen.getByLabelText('$1,250.00')).toBeInTheDocument();
    const terms = ['Money in', 'Net in', 'Gain', 'Return'];
    const values = ['$1,000.00', '$900.00', '+$350.00', '35%'];
    terms.forEach((term, index) => {
      const entry = screen.getByText(term).closest('div')!;
      expect(within(entry).getByText(values[index]!)).toBeInTheDocument();
    });
  });

  it('writes a loss in the loss color on the ink tile and a dash for a return that is nothing', async () => {
    const losing: WalletView = {
      ...SOL_WALLET,
      roi: { inMinor: 0, netInMinor: -500, roiMinor: -2000, roiPct: null },
    };
    const server = walletsServer([losing]);
    mockApi({ ...noAccountsRoutes(), ...server.routes });
    renderCrypto(PAGE);

    const gain = (await screen.findByText('Gain')).closest('div')!;
    expect(within(gain).getByText('-$20.00')).toHaveClass('text-loss');
    const noReturn = within(screen.getByText('Return').closest('div')!).getByText('—');
    expect(noReturn).not.toHaveClass('text-loss');
    expect(noReturn).not.toHaveClass('text-gain');
  });

  it('does not color a negative Net in as a loss, since money taken out is not one', async () => {
    const withdrawn: WalletView = {
      ...SOL_WALLET,
      roi: { inMinor: 1000, netInMinor: -500, roiMinor: 2000, roiPct: 2 },
    };
    mockApi({ ...noAccountsRoutes(), ...walletsServer([withdrawn]).routes });
    renderCrypto(PAGE);

    const netIn = (await screen.findByText('Net in')).closest('div')!;
    expect(within(netIn).getByText('-$5.00')).not.toHaveClass('text-loss');
    expect(within(screen.getByText('Gain').closest('div')!).getByText('+$20.00')).toHaveClass('text-gain');
  });

  it('shows the money in AZN after a switch', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('heading', { name: 'Main Solana' });

    await user.click(screen.getByRole('button', { name: 'AZN' }));

    expect(await screen.findByLabelText('2,125.00 ₼')).toBeInTheDocument();
    expect(screen.getByText('+595.00 ₼')).toBeInTheDocument();
  });

  it('copies the full address and says so', async () => {
    const user = userEvent.setup();
    setup();

    await user.click(await screen.findByRole('button', { name: 'Copy address' }));

    expect(await screen.findByText('Address copied')).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(SOL_ADDRESS);
  });

  it('says when the address could not be copied', async () => {
    const user = userEvent.setup();
    setup();
    const copy = await screen.findByRole('button', { name: 'Copy address' });
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));

    await user.click(copy);

    expect(await screen.findByText('Couldn’t copy the address')).toBeInTheDocument();
  });

  it('shows one row per chain with its status', async () => {
    setup();

    const solana = await screen.findByRole('listitem', { name: 'Solana' });
    expect(within(solana).getByText('Synced 2 h ago')).toBeInTheDocument();
    expect(within(solana).getByRole('button', { name: 'Refresh' })).toBeEnabled();
  });

  it('asks for a refresh and follows the sync', async () => {
    const user = userEvent.setup();
    const { server, fetchMock } = setup({
      [URLS.refresh(SOL_WALLET.id)]: () => {
        server.update(SOL_WALLET.id, { chains: [{ ...SOLANA_OK, status: 'queued', lastSyncedAt: null }] });
        return jsonResponse(202, SOL_WALLET);
      },
    });

    await user.click(
      await within(await screen.findByRole('listitem', { name: 'Solana' })).findByRole('button', { name: 'Refresh' }),
    );

    expect(await screen.findByText('Waiting to sync')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.refresh(SOL_WALLET.id))).toEqual([undefined]);
    expect(
      within(screen.getByRole('listitem', { name: 'Solana' })).getByRole('button', { name: 'Refresh' }),
    ).toBeDisabled();
  });

  it('says a refresh failed', async () => {
    const user = userEvent.setup();
    setup({ [URLS.refresh(SOL_WALLET.id)]: jsonResponse(500, { error: 'boom' }) });

    await user.click(await screen.findByRole('button', { name: 'Refresh' }));

    expect(await screen.findByText('Couldn’t save. Try again.')).toBeInTheDocument();
  });

  it('lists the visible tokens with chain, amount and value, and folds away the hidden ones', async () => {
    setup();

    const sol = await findToken('SOL');
    expect(within(sol).getByText('Solana')).toBeInTheDocument();
    expect(within(sol).getByText('12.3456')).toBeInTheDocument();
    expect(within(sol).getAllByText('$1,234.56').length).toBeGreaterThan(0);
    expect(within(sol).getByRole('button', { name: 'Hide SOL' })).toHaveTextContent('Hide');
    const usdc = await findToken('USDC');
    expect(within(usdc).getByText('1,234.5')).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'FREE' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hidden tokens (1)' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('names a token with no symbol by its name, then by a short key, in the row and on its button', async () => {
    const named: TokenView = { ...USDC_TOKEN, token: 'NamedMint', symbol: '', name: 'Jito Staked SOL' };
    const bare: TokenView = {
      ...USDC_TOKEN,
      token: 'BareMint1111111111111111111111111111111111',
      symbol: '',
      name: '',
    };
    const server = walletsServer([SOL_WALLET], [named, bare]);
    mockApi({ ...noAccountsRoutes(), ...server.routes });
    renderCrypto(PAGE);

    const namedRow = await screen.findByRole('listitem', { name: 'Jito Staked SOL' });
    expect(within(namedRow).getByText('Jito Staked SOL')).toBeInTheDocument();
    expect(within(namedRow).getByRole('button', { name: 'Hide Jito Staked SOL' })).toBeInTheDocument();
    const bareRow = screen.getByRole('listitem', { name: 'Bare…1111' });
    expect(within(bareRow).getByText('Bare…1111')).toBeInTheDocument();
    expect(within(bareRow).getByRole('button', { name: 'Hide Bare…1111' })).toBeInTheDocument();
  });

  it('hides a token and moves it to the hidden group', async () => {
    const user = userEvent.setup();
    const { server, fetchMock } = setup({
      [URLS.tokenModes]: () => {
        server.setMode(USDC_TOKEN.chain, USDC_TOKEN.token, 'hidden');
        return jsonResponse(204);
      },
    });

    await user.click(within(await findToken('USDC')).getByRole('button', { name: 'Hide USDC' }));

    expect(requestsTo(fetchMock, URLS.tokenModes)).toEqual([
      { chain: 'solana', token: USDC_TOKEN.token, mode: 'hidden' },
    ]);
    expect(await screen.findByRole('button', { name: 'Hidden tokens (2)' })).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'USDC' })).not.toBeInTheDocument();
    expect(await findToken('SOL')).toBeInTheDocument();
  });

  it('shows a hidden token again', async () => {
    const user = userEvent.setup();
    const { server, fetchMock } = setup({
      [URLS.tokenModes]: () => {
        server.setMode(SPAM_TOKEN.chain, SPAM_TOKEN.token, 'shown');
        return jsonResponse(204);
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Hidden tokens (1)' }));

    const hidden = screen.getByRole('listitem', { name: 'FREE' });
    expect(within(hidden).getByText('1,000,000')).toBeInTheDocument();
    expect(within(hidden).getByText('—')).toBeInTheDocument();
    await user.click(within(hidden).getByRole('button', { name: 'Show FREE' }));

    expect(requestsTo(fetchMock, URLS.tokenModes)).toEqual([
      { chain: 'solana', token: SPAM_TOKEN.token, mode: 'shown' },
    ]);
    const shown = await findToken('FREE');
    expect(within(shown).getByRole('button', { name: 'Hide FREE' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hidden tokens/ })).not.toBeInTheDocument();
  });

  it('says a token could not be changed, on its own row', async () => {
    const user = userEvent.setup();
    setup({ [URLS.tokenModes]: jsonResponse(500, { error: 'boom' }) });

    await user.click(within(await findToken('SOL')).getByRole('button', { name: 'Hide SOL' }));

    expect(
      await within(screen.getByRole('listitem', { name: 'SOL' })).findByText('Couldn’t save. Try again.'),
    ).toBeInTheDocument();
    expect(within(screen.getByRole('listitem', { name: 'USDC' })).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renames the wallet', async () => {
    const user = userEvent.setup();
    const { server, fetchMock } = setup({
      [URLS.patch(SOL_WALLET.id)]: () => {
        server.update(SOL_WALLET.id, { label: 'Hot wallet' });
        return jsonResponse(200, { ...SOL_WALLET, label: 'Hot wallet' });
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Rename' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename wallet' });
    const label = within(dialog).getByLabelText('Label');
    expect(label).toHaveValue('Main Solana');

    await user.clear(label);
    await user.type(label, ' Hot wallet ');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('heading', { name: 'Hot wallet' })).toBeInTheDocument();
    expect(await screen.findByText('Wallet renamed')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patch(SOL_WALLET.id))).toEqual([{ label: 'Hot wallet' }]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('refuses a seed phrase typed or pasted into the label: field cleared, error shown, nothing sent', async () => {
    const user = userEvent.setup();
    const { fetchMock } = setup();
    await user.click(await screen.findByRole('button', { name: 'Rename' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename wallet' });
    const label = within(dialog).getByLabelText('Label');
    const phrase = 'cat dog fox cow ant bee eel elk emu hen owl pig';

    await user.clear(label);
    // The 12th word is caught at its first letter: the field is empty before the phrase is finished.
    await user.type(label, phrase.slice(0, -2));

    expect(label).toHaveValue('');
    expect(within(dialog).getByText(SECRET_ERROR)).toBeInTheDocument();
    expect(label).toBeInvalid();
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(document.body.innerHTML).not.toContain('cat dog');
    fireEvent.submit(dialog.querySelector('form')!);
    expect(requestsTo(fetchMock, URLS.patch(SOL_WALLET.id))).toHaveLength(0);

    // The refusal ends when a name is typed.
    await user.type(label, 'Hot');
    expect(label).toHaveValue('Hot');
    expect(within(dialog).queryByText(SECRET_ERROR)).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeEnabled();

    await user.clear(label);
    await user.click(label);
    await user.paste(phrase);
    expect(label).toHaveValue('');
    expect(within(dialog).getByText(SECRET_ERROR)).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patch(SOL_WALLET.id))).toHaveLength(0);
  });

  it('asks for a name when the label is emptied, without a request', async () => {
    const user = userEvent.setup();
    const { fetchMock } = setup();
    await user.click(await screen.findByRole('button', { name: 'Rename' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename wallet' });

    await user.clear(within(dialog).getByLabelText('Label'));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(within(dialog).getByText('Enter a name.')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patch(SOL_WALLET.id))).toHaveLength(0);
  });

  it('archives after a second tap and goes back to the accounts', async () => {
    const user = userEvent.setup();
    const { fetchMock, router } = setup({
      [URLS.patch(SOL_WALLET.id)]: jsonResponse(200, { ...SOL_WALLET, archived: true }),
    });
    const button = await screen.findByRole('button', { name: 'Archive wallet' });

    await user.click(button);

    expect(button).toHaveTextContent('Tap again to archive');
    expect(requestsTo(fetchMock, URLS.patch(SOL_WALLET.id))).toHaveLength(0);

    await user.click(button);

    expect(await screen.findByText('Wallet archived')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patch(SOL_WALLET.id))).toEqual([{ archived: true }]);
    await waitFor(() => expect(router.state.location.pathname).toBe('/accounts'));
  });

  it('deletes the wallet after the confirmation and goes back to the accounts', async () => {
    const user = userEvent.setup();
    const remove = `DELETE /api/crypto/wallets/${SOL_WALLET.id}`;
    const { fetchMock, router } = setup({ [remove]: jsonResponse(204) });

    await user.click(await screen.findByRole('button', { name: 'Delete wallet' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Delete Main Solana?' });
    expect(requestsTo(fetchMock, remove)).toHaveLength(0);
    await user.click(within(confirm).getByRole('button', { name: 'Delete wallet' }));

    expect(await screen.findByText('Wallet deleted')).toBeInTheDocument();
    expect(requestsTo(fetchMock, remove)).toHaveLength(1);
    await waitFor(() => expect(router.state.location.pathname).toBe('/accounts'));
  });

  it('drops the question after 3 seconds', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: NOW });
    const { fetchMock } = setup();
    const button = await vi.waitFor(() => screen.getByRole('button', { name: 'Archive wallet' }));

    act(() => button.click());
    expect(button).toHaveTextContent('Tap again to archive');
    await act(() => vi.advanceTimersByTimeAsync(2999));
    expect(button).toHaveTextContent('Tap again to archive');
    await act(() => vi.advanceTimersByTimeAsync(1));

    expect(button).toHaveTextContent('Archive wallet');
    expect(requestsTo(fetchMock, URLS.patch(SOL_WALLET.id))).toHaveLength(0);
  });

  it('keeps the page and says so when archiving fails', async () => {
    const user = userEvent.setup();
    const { router } = setup({ [URLS.patch(SOL_WALLET.id)]: jsonResponse(500, { error: 'boom' }) });
    const button = await screen.findByRole('button', { name: 'Archive wallet' });

    await user.click(button);
    await user.click(button);

    expect(await screen.findByText('Couldn’t save. Try again.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(PAGE);
    expect(button).toHaveTextContent('Archive wallet');
  });

  it('offers Unarchive wallet for an archived wallet and leaves it without Refresh', async () => {
    const user = userEvent.setup();
    const { server, fetchMock } = setup(
      {
        [URLS.patch(OLD_WALLET.id)]: () => {
          server.update(OLD_WALLET.id, { archived: false });
          return jsonResponse(200, { ...OLD_WALLET, archived: false });
        },
      },
      `/accounts/wallets/${OLD_WALLET.id}`,
    );
    await screen.findByRole('heading', { name: 'Old wallet' });
    expect(screen.queryByRole('button', { name: 'Archive wallet' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Unarchive wallet' }));

    expect(await screen.findByText('Wallet unarchived')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.patch(OLD_WALLET.id))).toEqual([{ archived: false }]);
    expect(await screen.findByRole('button', { name: 'Archive wallet' })).toBeInTheDocument();
  });

  it('has a way back to the accounts', async () => {
    const user = userEvent.setup();
    const { router } = setup();

    await user.click(await screen.findByRole('link', { name: 'Accounts' }));

    expect(router.state.location.pathname).toBe('/accounts');
  });

  it('presses the way back in the pressed color of the page, not a teal wash', async () => {
    setup();

    const back = await screen.findByRole('link', { name: 'Accounts' });
    expect(back).toHaveClass('active:bg-track');
    expect(back).not.toHaveClass('active:bg-teal/10');
  });

  it('never shows another wallet in place of the one that is loading', async () => {
    const pending = deferred();
    const server = walletsServer([SOL_WALLET, ETH_WALLET]);
    mockApi({
      ...noAccountsRoutes(),
      ...server.routes,
      [URLS.detail(ETH_WALLET.id)]: () => pending.promise,
    });
    const { router, container } = renderCrypto(PAGE);
    await screen.findByRole('heading', { name: 'Main Solana' });
    expect(screen.getByRole('button', { name: 'Archive wallet' })).toBeInTheDocument();

    await act(() => router.navigate(`/accounts/wallets/${ETH_WALLET.id}`));

    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.queryByRole('heading', { name: 'Main Solana' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive wallet' })).not.toBeInTheDocument();
    pending.resolve(jsonResponse(200, { wallet: ETH_WALLET, tokens: [] }));
    expect(await screen.findByRole('heading', { name: 'Cold storage' })).toBeInTheDocument();
  });

  it('keeps the same wallet up while it reloads in the other currency', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    const server = walletsServer([SOL_WALLET]);
    mockApi({ ...noAccountsRoutes(), ...server.routes, [URLS.detail(SOL_WALLET.id, 'AZN')]: () => pending.promise });
    renderCrypto(PAGE);
    await screen.findByRole('heading', { name: 'Main Solana' });

    await user.click(screen.getByRole('button', { name: 'AZN' }));

    expect(screen.getByRole('heading', { name: 'Main Solana' })).toBeInTheDocument();
    expect(screen.getByLabelText('$1,250.00')).toBeInTheDocument();
    pending.resolve(jsonResponse(200, { wallet: { ...SOL_WALLET, valueMinor: 212500 }, tokens: [] }));
    expect(await screen.findByLabelText('2,125.00 ₼')).toBeInTheDocument();
  });

  it('shows a skeleton with the page busy while it loads', async () => {
    const pending = deferred();
    mockApi({ ...noAccountsRoutes(), [URLS.detail(SOL_WALLET.id)]: () => pending.promise });
    const { container } = renderCrypto(PAGE);

    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    pending.resolve(jsonResponse(200, { wallet: SOL_WALLET, tokens: [SOL_TOKEN] }));
    expect(await screen.findByRole('heading', { name: 'Main Solana' })).toBeInTheDocument();
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
  });
});

describe('WalletPage load failures', () => {
  const GONE = '00000000-0000-4000-8000-0000000000ff';

  it('says a wallet that is gone is not on the board', async () => {
    mockApi({
      ...noAccountsRoutes(),
      [URLS.detail(GONE)]: jsonResponse(404, { error: 'not_found' }),
    });
    renderCrypto(`/accounts/wallets/${GONE}`);

    expect(await screen.findByText('There’s no such wallet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('says the wallet did not load and loads it on Try again', async () => {
    const user = userEvent.setup();
    let failing = true;
    mockApi({
      ...noAccountsRoutes(),
      [URLS.detail(SOL_WALLET.id)]: () =>
        failing ? jsonResponse(500, { error: 'boom' }) : jsonResponse(200, { wallet: SOL_WALLET, tokens: [] }),
    });
    renderCrypto(PAGE);

    expect(await screen.findByText('Couldn’t load this wallet.')).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { name: 'Main Solana' })).toBeInTheDocument();
    expect(screen.getByText('No tokens to show yet.')).toBeInTheDocument();
  });
});

describe('WalletPage polling', () => {
  it('asks again every 2 seconds while a chain syncs, then reloads Home once', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: NOW });
    const syncing: WalletView = {
      ...SOL_WALLET,
      chains: [{ ...SOLANA_OK, status: 'syncing', historyDone: false, transfers: 5 }],
    };
    const answers = [syncing, SOL_WALLET];
    const fetchMock = mockApi({
      ...noAccountsRoutes(),
      [URLS.detail(SOL_WALLET.id)]: () =>
        jsonResponse(200, { wallet: answers.length > 1 ? answers.shift() : answers[0], tokens: [SOL_TOKEN] }),
    });
    const { client } = renderCrypto(PAGE);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const homeReloads = () =>
      invalidate.mock.calls.filter(([filter]) => (filter as { queryKey?: string[] })?.queryKey?.[0] === 'home');

    expect(await screen.findByText('Loading history… 5 transfers')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(2000));
    expect(await screen.findByText('Synced 2 h ago')).toBeInTheDocument();
    expect(homeReloads()).toHaveLength(1);

    act(() => vi.advanceTimersByTime(10_000));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requestsTo(fetchMock, URLS.detail(SOL_WALLET.id))).toHaveLength(2);
    expect(homeReloads()).toHaveLength(1);
  });

  it('after Unarchive shows Waiting to sync, asks again until synced, then enables Refresh', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: NOW });
    const user = userEvent.setup();
    const { server, fetchMock } = setup(
      {
        [URLS.patch(OLD_WALLET.id)]: () => {
          // What the server does on unarchive: the chains wait for their turn.
          const chains = [{ ...OLD_WALLET.chains[0]!, status: 'queued' as const, lastSyncedAt: null }];
          server.update(OLD_WALLET.id, { archived: false, chains });
          return jsonResponse(200, { ...OLD_WALLET, archived: false, chains });
        },
      },
      `/accounts/wallets/${OLD_WALLET.id}`,
    );
    await screen.findByRole('heading', { name: 'Old wallet' });

    await user.click(screen.getByRole('button', { name: 'Unarchive wallet' }));

    expect(await screen.findByText('Waiting to sync')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    const asked = requestsTo(fetchMock, URLS.detail(OLD_WALLET.id)).length;

    server.update(OLD_WALLET.id, { chains: OLD_WALLET.chains });
    act(() => vi.advanceTimersByTime(2000));

    expect(await screen.findByText('Synced 2 h ago')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.detail(OLD_WALLET.id))).toHaveLength(asked + 1);
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  });

  it('shows the interrupted message with Refresh enabled', async () => {
    const interrupted = 'The last sync was interrupted. Refresh to try again.';
    const server = walletsServer([{ ...SOL_WALLET, chains: [{ ...SOLANA_OK, status: 'error', error: interrupted }] }]);
    mockApi({ ...noAccountsRoutes(), ...server.routes });
    renderCrypto(PAGE);

    expect(await screen.findByText(interrupted)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  });
});
