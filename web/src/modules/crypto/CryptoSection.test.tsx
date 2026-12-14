import type { WalletView } from '@magnetary/shared';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred, jsonResponse, mockApi, requestsTo, walletsList } from '../../test-utils';
import {
  ETH_WALLET,
  noAccountsRoutes,
  NOW,
  OLD_WALLET,
  renderCrypto,
  SOL_WALLET,
  SOLANA_OK,
  URLS,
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

const findRow = (label: string) => screen.findByRole('listitem', { name: label });

describe('CryptoSection', () => {
  it('says what to do when there are no wallets', async () => {
    mockApi({ ...noAccountsRoutes(), [URLS.list()]: walletsList([]) });
    renderCrypto();

    expect(await screen.findByRole('heading', { level: 2, name: 'Crypto' })).toBeInTheDocument();
    expect(await screen.findByText('No wallets yet. Add a public address to follow its balance.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add wallet' })).toBeInTheDocument();
    expect(screen.queryByText('Crypto wallets arrive in the next update.')).not.toBeInTheDocument();
  });

  it('shows a skeleton with the section marked busy while the wallets load', async () => {
    const pending = deferred();
    mockApi({ ...noAccountsRoutes(), [URLS.list()]: () => pending.promise });
    renderCrypto();

    const section = (await screen.findByRole('heading', { name: 'Crypto' })).closest('section')!;
    expect(section).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText(/No wallets yet/)).not.toBeInTheDocument();

    pending.resolve(walletsList([SOL_WALLET]));
    await findRow('Main Solana');
    expect(section).not.toHaveAttribute('aria-busy');
  });

  it('lists each wallet with its network, value, return and status', async () => {
    mockApi({ ...noAccountsRoutes(), ...walletsServer().routes });
    renderCrypto();

    const solana = await findRow('Main Solana');
    expect(within(solana).getByText('Solana')).toBeInTheDocument();
    expect(within(solana).getAllByText('$1,250.00').length).toBeGreaterThan(0);
    expect(within(solana).getByText('+$350.00 · 35%')).toBeInTheDocument();
    expect(within(solana).getByText('Synced 2 h ago')).toBeInTheDocument();
    expect(within(solana).getByRole('link')).toHaveAttribute('href', `/accounts/wallets/${SOL_WALLET.id}`);

    const ethereum = await findRow('Cold storage');
    expect(within(ethereum).getByText('Ethereum')).toBeInTheDocument();
    expect(within(ethereum).getAllByText('$400.00').length).toBeGreaterThan(0);
  });

  it('totals the active wallets next to the title and leaves the archived one out', async () => {
    const wallets = [SOL_WALLET, ETH_WALLET, { ...OLD_WALLET, valueMinor: 999 }];
    mockApi({ ...noAccountsRoutes(), ...walletsServer(wallets).routes });
    renderCrypto();

    const section = (await screen.findByRole('heading', { name: 'Crypto' })).closest('section')!;
    expect(await within(section).findByLabelText('$1,650.00')).toBeInTheDocument();
  });

  it('shows the server’s total, converted once, rather than adding up each wallet’s rounded value', async () => {
    const half = (id: string, label: string): WalletView => ({ ...SOL_WALLET, id, label, valueMinor: 9 });
    mockApi({ ...noAccountsRoutes(), [URLS.list()]: walletsList([half('a', 'A'), half('b', 'B')], 17) });
    renderCrypto();

    const section = (await screen.findByRole('heading', { name: 'Crypto' })).closest('section')!;
    expect(await within(section).findByLabelText('$0.17')).toBeInTheDocument();
    expect(within(section).queryByLabelText('$0.18')).not.toBeInTheDocument();
  });

  it('shows the money in AZN after a switch to AZN', async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi({ ...noAccountsRoutes(), ...walletsServer().routes });
    renderCrypto();
    await findRow('Main Solana');

    await user.click(screen.getByRole('button', { name: 'AZN' }));

    const solana = await screen.findByRole('listitem', { name: 'Main Solana' });
    expect(await within(solana).findByText('+595.00 ₼ · 35%')).toBeInTheDocument();
    expect(within(solana).getAllByText('2,125.00 ₼').length).toBeGreaterThan(0);
    expect(requestsTo(fetchMock, URLS.list('AZN'))).toHaveLength(1);
  });

  it('writes a loss in the loss color of the dark card and a dash where nothing came in', async () => {
    const empty: WalletView = {
      ...SOL_WALLET,
      id: 'empty',
      label: 'Fresh',
      roi: { inMinor: 0, netInMinor: 0, roiMinor: 0, roiPct: null },
    };
    mockApi({ ...noAccountsRoutes(), ...walletsServer([ETH_WALLET, empty]).routes });
    renderCrypto();

    const loss = within(await findRow('Cold storage')).getByText('-$100.00 · -20%');
    expect(loss).toHaveClass('text-loss');
    const fresh = within(await findRow('Fresh')).getByText('—');
    expect(fresh).not.toHaveClass('text-loss');
  });

  it('shows what each wallet is doing', async () => {
    const waiting: WalletView = {
      ...SOL_WALLET,
      id: 'waiting',
      label: 'Waiting',
      chains: [{ ...SOLANA_OK, status: 'queued', lastSyncedAt: null }],
    };
    const loading: WalletView = {
      ...SOL_WALLET,
      id: 'loading',
      label: 'Loading',
      chains: [{ ...SOLANA_OK, status: 'syncing', historyDone: false, transfers: 1240 }],
    };
    const failing: WalletView = {
      ...SOL_WALLET,
      id: 'failing',
      label: 'Failing',
      chains: [{ ...SOLANA_OK, status: 'error', error: 'Helius is not set up.' }],
    };
    mockApi({ ...noAccountsRoutes(), [URLS.list()]: walletsList([waiting, loading, failing]) });
    renderCrypto();

    expect(within(await findRow('Waiting')).getByText('Waiting to sync')).toBeInTheDocument();
    expect(within(await findRow('Loading')).getByText('Loading history… 1,240 transfers')).toBeInTheDocument();
    expect(within(await findRow('Failing')).getByText('Helius is not set up.')).toBeInTheDocument();
  });

  it('keeps archived wallets in a closed group', async () => {
    const user = userEvent.setup();
    mockApi({ ...noAccountsRoutes(), [URLS.list()]: walletsList([SOL_WALLET, OLD_WALLET]) });
    renderCrypto();
    await findRow('Main Solana');

    expect(screen.queryByRole('listitem', { name: 'Old wallet' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Archived (1)' }));
    expect(screen.getByRole('listitem', { name: 'Old wallet' })).toBeInTheDocument();
  });

  it('refreshes every active wallet from Refresh all and waits while they sync', async () => {
    const user = userEvent.setup();
    const queued = (wallet: WalletView): WalletView => ({
      ...wallet,
      chains: wallet.chains.map((chain) => ({ ...chain, status: 'queued' as const })),
    });
    let refreshed = false;
    const fetchMock = mockApi({
      ...noAccountsRoutes(),
      [URLS.list()]: () =>
        walletsList(
          refreshed ? [queued(SOL_WALLET), queued(ETH_WALLET), OLD_WALLET] : [SOL_WALLET, ETH_WALLET, OLD_WALLET],
        ),
      [URLS.refreshAll()]: () => {
        refreshed = true;
        return walletsList([queued(SOL_WALLET), queued(ETH_WALLET), OLD_WALLET]);
      },
    });
    renderCrypto();

    await user.click(await screen.findByRole('button', { name: 'Refresh all 2 wallets' }));

    expect(requestsTo(fetchMock, URLS.refreshAll())).toHaveLength(1);
    expect(await screen.findByRole('button', { name: 'Refreshing your wallets' })).toBeDisabled();
  });

  it('says so when Refresh all fails', async () => {
    const user = userEvent.setup();
    mockApi({
      ...noAccountsRoutes(),
      [URLS.list()]: walletsList([SOL_WALLET]),
      [URLS.refreshAll()]: jsonResponse(500, { error: 'internal' }),
    });
    renderCrypto();

    await user.click(await screen.findByRole('button', { name: 'Refresh all the wallet' }));

    expect(await screen.findByText('Couldn’t refresh the wallets. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh all the wallet' })).toBeEnabled();
  });

  it('has no Refresh all without an active wallet', async () => {
    mockApi({ ...noAccountsRoutes(), [URLS.list()]: walletsList([OLD_WALLET]) });
    renderCrypto();
    await screen.findByRole('button', { name: 'Archived (1)' });
    expect(screen.queryByRole('button', { name: /Refresh all/ })).not.toBeInTheDocument();
  });

  it('opens a wallet’s page from its row', async () => {
    const user = userEvent.setup();
    mockApi({ ...noAccountsRoutes(), ...walletsServer().routes });
    const { router } = renderCrypto();

    await user.click(within(await findRow('Main Solana')).getByRole('link'));

    expect(router.state.location.pathname).toBe(`/accounts/wallets/${SOL_WALLET.id}`);
  });

  it('says the wallets did not load and loads them on Try again', async () => {
    const user = userEvent.setup();
    let failing = true;
    mockApi({
      ...noAccountsRoutes(),
      [URLS.list()]: () => (failing ? jsonResponse(500, { error: 'boom' }) : walletsList([SOL_WALLET])),
    });
    renderCrypto();

    expect(await screen.findByText('Couldn’t load your wallets.')).toBeInTheDocument();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await findRow('Main Solana')).toBeInTheDocument();
    expect(screen.queryByText('Couldn’t load your wallets.')).not.toBeInTheDocument();
  });

  it('says the rates are missing instead of a general failure', async () => {
    mockApi({
      ...noAccountsRoutes(),
      [URLS.list()]: jsonResponse(503, { error: 'rates_missing' }),
    });
    renderCrypto();

    expect(await screen.findByText('Exchange rates aren’t loaded yet. Try again in a minute.')).toBeInTheDocument();
  });
});

describe('CryptoSection polling', () => {
  const syncing: WalletView = {
    ...SOL_WALLET,
    chains: [{ ...SOLANA_OK, status: 'syncing', historyDone: false, transfers: 10 }],
  };

  /**
   * Only the polling interval and the date are fake, so requests and renders run in real time and the test
   * decides when the next poll is due.
   */
  function useFakeClock() {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: NOW });
  }

  const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  const homeReloads = (invalidate: { mock: { calls: unknown[][] } }) =>
    invalidate.mock.calls.filter(([filter]) => (filter as { queryKey?: string[] })?.queryKey?.[0] === 'home');

  it('asks again every 2 seconds while a chain syncs, and stops with a Home reload once all are ok', async () => {
    useFakeClock();
    const further: WalletView = {
      ...syncing,
      chains: [{ ...SOLANA_OK, status: 'syncing', historyDone: false, transfers: 20 }],
    };
    const answers = [syncing, further, SOL_WALLET];
    const fetchMock = mockApi({
      ...noAccountsRoutes(),
      [URLS.list()]: () => walletsList([answers.length > 1 ? answers.shift()! : answers[0]!]),
    });
    const { client } = renderCrypto();
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    expect(await screen.findByText('Loading history… 10 transfers')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.list())).toHaveLength(1);

    tick(1999);
    expect(requestsTo(fetchMock, URLS.list())).toHaveLength(1);
    tick(1);
    expect(await screen.findByText('Loading history… 20 transfers')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.list())).toHaveLength(2);
    expect(homeReloads(invalidate)).toHaveLength(0);

    tick(2000);
    expect(await screen.findByText('Synced 2 h ago')).toBeInTheDocument();
    expect(requestsTo(fetchMock, URLS.list())).toHaveLength(3);
    expect(homeReloads(invalidate)).toHaveLength(1);

    tick(10_000);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requestsTo(fetchMock, URLS.list())).toHaveLength(3);
    expect(homeReloads(invalidate)).toHaveLength(1);
  });

  it('does not poll a list that is already synced and leaves Home alone', async () => {
    useFakeClock();
    const fetchMock = mockApi({ ...noAccountsRoutes(), ...walletsServer().routes });
    const { client } = renderCrypto();
    const invalidate = vi.spyOn(client, 'invalidateQueries');

    expect(await findRow('Main Solana')).toBeInTheDocument();
    tick(10_000);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(requestsTo(fetchMock, URLS.list())).toHaveLength(1);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('stops asking for the wallets once the only waiting wallet is archived', async () => {
    useFakeClock();
    const waiting: WalletView = { ...OLD_WALLET, chains: [{ ...SOLANA_OK, status: 'queued', lastSyncedAt: null }] };
    const fetchMock = mockApi({ ...noAccountsRoutes(), [URLS.list()]: walletsList([waiting]) });
    renderCrypto();

    expect(await screen.findByRole('button', { name: 'Archived (1)' })).toBeInTheDocument();
    tick(10_000);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(requestsTo(fetchMock, URLS.list())).toHaveLength(1);
  });
});
