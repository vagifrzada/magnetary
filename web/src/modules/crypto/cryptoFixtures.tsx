import type {
  DisplayCurrency,
  TokenModePut,
  TokenView,
  WalletChainView,
  WalletDetailView,
  WalletView,
} from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { CurrencySwitch } from '../../components/CurrencySwitch';
import { ToastProvider } from '../../components/Toast';
import { CurrencyProvider } from '../../lib/currency';
import { createQueryClient } from '../../lib/queryClient';
import { jsonResponse, walletsList, type Route } from '../../test-utils';
import { AccountsPage } from '../money/accounts/AccountsPage';
import { WalletPage } from './WalletPage';

// Shared fixtures for the crypto tests. "Now" is Tuesday 2026-12-08, 13:00 in Baku.

export const NOW = new Date('2026-12-08T09:00:00Z');

/** 1 USD = 1.7 AZN, as in the accounts fixtures. */
const AZN_PER_USD = 1.7;

export const SOL_ADDRESS = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
export const ETH_ADDRESS = '0x1234567890abcdef1234567890abcdef12345678';

export const SOLANA_OK: WalletChainView = {
  chain: 'solana',
  status: 'ok',
  error: null,
  lastSyncedAt: '2026-12-08T07:00:00Z',
  historyDone: true,
  transfers: 12,
};
export const ETHEREUM_OK: WalletChainView = { ...SOLANA_OK, chain: 'ethereum', transfers: 3 };

export const SOL_WALLET: WalletView = {
  id: '00000000-0000-4000-8000-000000000a01',
  label: 'Main Solana',
  family: 'solana',
  address: SOL_ADDRESS,
  archived: false,
  chains: [SOLANA_OK],
  valueMinor: 125000,
  roi: { inMinor: 100000, netInMinor: 90000, roiMinor: 35000, roiPct: 0.35 },
  hiddenCount: 1,
};

export const ETH_WALLET: WalletView = {
  id: '00000000-0000-4000-8000-000000000a02',
  label: 'Cold storage',
  family: 'evm',
  address: ETH_ADDRESS,
  archived: false,
  chains: [ETHEREUM_OK],
  valueMinor: 40000,
  roi: { inMinor: 50000, netInMinor: 50000, roiMinor: -10000, roiPct: -0.2 },
  hiddenCount: 0,
};

export const OLD_WALLET: WalletView = {
  ...ETH_WALLET,
  id: '00000000-0000-4000-8000-000000000a03',
  label: 'Old wallet',
  address: '0xabcdef1234567890abcdef1234567890abcdef12',
  archived: true,
  valueMinor: 0,
  roi: { inMinor: 0, netInMinor: 0, roiMinor: 0, roiPct: null },
};

export const SOL_TOKEN: TokenView = {
  chain: 'solana',
  token: 'native',
  symbol: 'SOL',
  name: 'Solana',
  amount: '12.3456789',
  priceUsd: 100,
  valueMinor: 123456,
  mode: 'auto',
  visible: true,
};
export const USDC_TOKEN: TokenView = {
  chain: 'solana',
  token: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  symbol: 'USDC',
  name: 'USD Coin',
  amount: '1234.5',
  priceUsd: 1,
  valueMinor: 123450,
  mode: 'auto',
  visible: true,
};
export const SPAM_TOKEN: TokenView = {
  chain: 'solana',
  token: 'SpamMint1111111111111111111111111111111111',
  symbol: 'FREE',
  name: 'Free airdrop',
  amount: '1000000',
  priceUsd: null,
  valueMinor: null,
  mode: 'auto',
  visible: false,
};

export const TOKENS = [SOL_TOKEN, USDC_TOKEN, SPAM_TOKEN];

export const URLS = {
  list: (currency: DisplayCurrency = 'USD') => `GET /api/crypto/wallets?currency=${currency}`,
  detail: (id: string, currency: DisplayCurrency = 'USD') => `GET /api/crypto/wallets/${id}?currency=${currency}`,
  create: 'POST /api/crypto/wallets',
  patch: (id: string) => `PATCH /api/crypto/wallets/${id}`,
  refresh: (id: string) => `POST /api/crypto/wallets/${id}/refresh`,
  refreshAll: (currency: DisplayCurrency = 'USD') => `POST /api/crypto/wallets/refresh?currency=${currency}`,
  tokenModes: 'PUT /api/crypto/token-modes',
} as const;

function inCurrency(wallet: WalletView, currency: DisplayCurrency): WalletView {
  if (currency === 'USD') return wallet;
  const convert = (minor: number) => Math.round(minor * AZN_PER_USD);
  return {
    ...wallet,
    valueMinor: convert(wallet.valueMinor),
    roi: {
      ...wallet.roi,
      inMinor: convert(wallet.roi.inMinor),
      netInMinor: convert(wallet.roi.netInMinor),
      roiMinor: convert(wallet.roi.roiMinor),
    },
  };
}

/** The tokens as the server shows them: a mode of its own decides what is visible. */
function withMode(token: TokenView, mode: TokenModePut['mode']): TokenView {
  const visible = mode === 'shown' || (mode === 'auto' && token.priceUsd !== null);
  return { ...token, mode, visible };
}

/**
 * The wallet routes (list and detail, both display currencies), reflecting what a test changes, as the server
 * would. Every answer is a fresh response, since a body can only be read once.
 */
export function walletsServer(initial: WalletView[] = [SOL_WALLET, ETH_WALLET], tokens: TokenView[] = TOKENS) {
  let wallets = initial;
  let held = tokens;
  const list = (currency: DisplayCurrency) => () => walletsList(wallets.map((wallet) => inCurrency(wallet, currency)));
  const detail =
    (id: string, currency: DisplayCurrency): Route =>
    () => {
      const wallet = wallets.find((candidate) => candidate.id === id);
      if (!wallet) return jsonResponse(404, { error: 'not_found' });
      const body: WalletDetailView = {
        wallet: {
          ...inCurrency(wallet, currency),
          hiddenCount: held.filter((token) => !token.visible).length,
        },
        tokens: held,
      };
      return jsonResponse(200, body);
    };

  const routes: Record<string, Route> = {};
  for (const currency of ['USD', 'AZN'] as const) {
    routes[URLS.list(currency)] = list(currency);
    for (const { id } of initial) routes[URLS.detail(id, currency)] = detail(id, currency);
  }
  return {
    routes,
    update(id: string, change: Partial<WalletView>) {
      wallets = wallets.map((wallet) => (wallet.id === id ? { ...wallet, ...change } : wallet));
    },
    add(wallet: WalletView) {
      wallets = [...wallets, wallet];
      for (const currency of ['USD', 'AZN'] as const)
        routes[URLS.detail(wallet.id, currency)] = detail(wallet.id, currency);
    },
    setMode(chain: TokenView['chain'], token: string, mode: TokenModePut['mode']) {
      held = held.map((candidate) =>
        candidate.chain === chain && candidate.token === token ? withMode(candidate, mode) : candidate,
      );
    },
  };
}

/** The accounts page with the wallet page behind it, with the providers the app shell gives them. */
export function renderCrypto(path = '/accounts') {
  const client = createQueryClient();
  // Retries would only slow the error tests down; the retry rule itself is tested with the query client.
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  const router = createMemoryRouter(
    [
      { path: '/accounts', element: <AccountsPage /> },
      { path: '/accounts/wallets/:id', element: <WalletPage /> },
    ],
    { initialEntries: [path] },
  );
  const view = render(
    <QueryClientProvider client={client}>
      <CurrencyProvider>
        <MotionConfig reducedMotion="user">
          <ToastProvider>
            <CurrencySwitch />
            <RouterProvider router={router} />
          </ToastProvider>
        </MotionConfig>
      </CurrencyProvider>
    </QueryClientProvider>,
  );
  return { ...view, client, router };
}

/** What the accounts page asks for that is not about wallets, answered with nothing. */
export function noAccountsRoutes(): Record<string, Route> {
  return {
    'GET /api/money/accounts?all=1&currency=USD': jsonResponse(200, []),
    'GET /api/money/accounts?all=1&currency=AZN': jsonResponse(200, []),
  };
}
