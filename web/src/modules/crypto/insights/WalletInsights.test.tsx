import type { ActivityView, WalletInsightsView } from '@magnetary/shared';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi } from '../../../test-utils';
import { noAccountsRoutes, NOW, renderCrypto, SOL_WALLET, walletsServer } from '../cryptoFixtures';

const INSIGHTS_URL = `GET /api/crypto/wallets/${SOL_WALLET.id}/insights?currency=USD`;

const transfer = (i: number): ActivityView => ({
  chain: 'solana',
  txId: `sig${i}`,
  at: `2026-12-0${(i % 7) + 1}T08:00:00.000Z`,
  direction: i % 2 === 0 ? 'in' : 'out',
  symbol: 'SOL',
  amount: '1',
  thenMinor: 8000,
  nowMinor: 10000,
});

const INSIGHTS: WalletInsightsView = {
  tokens: [
    {
      chain: 'solana',
      token: 'native',
      symbol: 'SOL',
      amount: '2',
      avgInUsd: 50,
      inMinor: 15000,
      outMinor: 8000,
      valueMinor: 20000,
      gainMinor: 13000,
      gainPct: 13000 / 15000,
    },
    {
      chain: 'solana',
      token: 'JUP',
      symbol: 'JUP',
      amount: '0',
      avgInUsd: 0.5,
      inMinor: 1000,
      outMinor: 900,
      valueMinor: 0,
      gainMinor: -100,
      gainPct: -0.1,
    },
  ],
  worth: [
    { day: '2026-12-06', worthMinor: 15000, netInMinor: 15000 },
    { day: '2026-12-07', worthMinor: 18000, netInMinor: 7000 },
    { day: '2026-12-08', worthMinor: 20000, netInMinor: 7000 },
  ],
  worthEstimated: true,
  months: Array.from({ length: 12 }, (_, i) => ({
    month: `${i < 1 ? '2025-12' : `2026-${String(i).padStart(2, '0')}`}`,
    inMinor: i === 11 ? 15000 : 0,
    outMinor: i === 11 ? 8000 : 0,
  })),
  activity: Array.from({ length: 10 }, (_, i) => transfer(i)),
  transfers: 10,
};

function setup(insights: Parameters<typeof mockApi>[0][string] = jsonResponse(200, INSIGHTS)) {
  const server = walletsServer([SOL_WALLET]);
  mockApi({ ...noAccountsRoutes(), ...server.routes, [INSIGHTS_URL]: insights });
  renderCrypto(`/accounts/wallets/${SOL_WALLET.id}`);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the wallet’s insights', () => {
  it('reads out today’s worth and net in, steps back a day from the keyboard, and says where prices were filled in', async () => {
    const user = userEvent.setup();
    setup();
    const card = await screen.findByRole('region', { name: 'Worth over time' });
    const readout = within(card).getByRole('status');
    expect(readout).toHaveTextContent(/Dec 8, 2026.*Worth\s*\$200\.00.*Net in\s*\$70\.00/);

    within(card)
      .getByRole('group', { name: /Worth over time/ })
      .focus();
    await user.keyboard('{ArrowLeft}');
    expect(readout).toHaveTextContent(/Dec 7, 2026.*Worth\s*\$180\.00.*Net in\s*\$70\.00/);
    expect(within(card).getByText(/nearest transfer stands in/)).toBeInTheDocument();
    expect(within(card).getByRole('table', { name: 'Worth and net in at the end of each day' })).toBeInTheDocument();
  });

  it('splits the value across the tokens and sums the last twelve months in and out', async () => {
    setup();
    const holds = await screen.findByRole('list', { name: 'Share of the wallet by token' });
    expect(
      within(holds)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['SOL50%$1,234.56', 'USDC50%$1,234.50']);
    const months = screen.getByRole('region', { name: 'In and out by month' });
    expect(within(months).getByRole('status')).toHaveTextContent(/Last 12 months.*In\s*\$150\.00.*Out\s*\$80\.00/);
  });

  it('gives each token’s average buy price, net in, worth and gain', async () => {
    setup();
    const table = await screen.findByRole('table', { name: 'Result by token' });
    const sol = within(table).getByRole('row', { name: /SOL/ });
    expect(sol).toHaveTextContent('2 held');
    expect(sol).toHaveTextContent('$50.00');
    expect(sol).toHaveTextContent('$70.00');
    expect(sol).toHaveTextContent('+$130.00');
    expect(sol).toHaveTextContent('+86.7%');
    const jup = within(table).getByRole('row', { name: /JUP/ });
    expect(jup).toHaveTextContent('None left');
    expect(jup).toHaveTextContent('$0.50');
    expect(jup).toHaveTextContent('−$1.00');
    expect(jup).toHaveTextContent('−10%');
  });

  it('lists the latest transfers with links to the explorer, eight at first and all on request', async () => {
    const user = userEvent.setup();
    setup();
    const card = await screen.findByRole('region', { name: 'Activity' });
    expect(within(card).getByText('10 transfers')).toBeInTheDocument();
    expect(within(card).getAllByRole('listitem')).toHaveLength(8);
    const link = within(card).getByRole('link', { name: 'View received 1 SOL, Dec 1, 2026, on Solscan' });
    expect(link).toHaveAttribute('href', 'https://solscan.io/tx/sig0');
    expect(link).toHaveAttribute('target', '_blank');
    expect(within(card).getAllByText('Now $100.00')).toHaveLength(8);

    await user.click(within(card).getByRole('button', { name: 'Show all 10' }));
    expect(within(card).getAllByRole('listitem')).toHaveLength(10);
  });

  it('says so and offers a retry when the charts can’t load', async () => {
    setup(jsonResponse(500, { error: 'internal' }));
    expect(await screen.findByText('Couldn’t load the charts.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Main Solana' })).toBeInTheDocument();
  });
});
