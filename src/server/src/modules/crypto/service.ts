import {
  CHAINS,
  isTokenVisible,
  type Chain,
  type DisplayCurrency,
  type TokenMode,
  type TokenView,
  type WalletDetailView,
  type WalletView,
} from '@magnetary/shared';
import { and, eq, sql } from 'drizzle-orm';
import { HttpError } from '../../errors';
import type { RateBook } from '../money/public';
import { accounts } from '../money/schema';
import { mine, type Scope } from '../scope';
import { roiOf } from './roi';
import { tokenModes, walletChains, walletTokens, walletTransfers, wallets } from './schema';
import { rawToDecimal } from './units';

const modeKey = (chain: Chain, token: string) => `${chain}\0${token}`;

type LoadedToken = typeof walletTokens.$inferSelect & { mode: TokenMode; visible: boolean };

type Loaded = {
  wallet: { id: string; label: string; family: WalletView['family']; address: string; archived: boolean };
  chains: (typeof walletChains.$inferSelect)[];
  tokens: LoadedToken[];
  /** A wallet's transfers grouped by chain, token and direction; `usdMinor` adds up the priced ones. */
  transfers: {
    chain: Chain;
    token: string;
    direction: 'in' | 'out';
    count: number;
    usdMinor: number | null;
    hidden: boolean;
  }[];
};

/** The wallets (just `id`, or all of them) with every row their views are built from. */
async function load(scope: Scope, id?: string): Promise<Loaded[]> {
  const { db } = scope;
  const rows = await db
    .select({
      id: wallets.accountId,
      label: accounts.name,
      family: wallets.family,
      address: wallets.address,
      archived: accounts.archived,
    })
    .from(wallets)
    .innerJoin(accounts, eq(accounts.id, wallets.accountId))
    .where(and(mine(wallets, scope), id ? eq(wallets.accountId, id) : undefined));
  const chains = await db
    .select()
    .from(walletChains)
    .where(and(mine(walletChains, scope), id ? eq(walletChains.walletId, id) : undefined));
  const tokens = await db
    .select()
    .from(walletTokens)
    .where(and(mine(walletTokens, scope), id ? eq(walletTokens.walletId, id) : undefined));
  const transfers = await db
    .select({
      walletId: walletTransfers.walletId,
      chain: walletTransfers.chain,
      token: walletTransfers.token,
      direction: walletTransfers.direction,
      count: sql<number>`count(*)::int`,
      usdMinor: sql<number | null>`sum(${walletTransfers.usdMinor})::float8`,
    })
    .from(walletTransfers)
    .where(and(mine(walletTransfers, scope), id ? eq(walletTransfers.walletId, id) : undefined))
    .groupBy(walletTransfers.walletId, walletTransfers.chain, walletTransfers.token, walletTransfers.direction);
  const modes = new Map(
    (await db.select().from(tokenModes).where(mine(tokenModes, scope))).map((row) => [
      modeKey(row.chain, row.token),
      row.mode,
    ]),
  );

  return rows.map((wallet) => ({
    wallet,
    chains: chains.filter((row) => row.walletId === wallet.id),
    tokens: tokens
      .filter((row) => row.walletId === wallet.id)
      .map((row) => {
        const mode: TokenMode = modes.get(modeKey(row.chain, row.token)) ?? 'auto';
        return { ...row, mode, visible: isTokenVisible(mode, row.valueUsdMinor !== null) };
      }),
    transfers: transfers
      .filter((row) => row.walletId === wallet.id)
      .map((row) => ({ ...row, hidden: modes.get(modeKey(row.chain, row.token)) === 'hidden' })),
  }));
}

/** What the wallet holds in USD cents: the visible tokens, with a hand-shown token that has no price adding 0. */
function valueUsdOf(tokens: LoadedToken[]): number {
  return tokens.reduce((sum, token) => sum + (token.visible ? (token.valueUsdMinor ?? 0) : 0), 0);
}

/** Visible tokens first, then the larger value, then the symbol. */
function byDisplayOrder(a: LoadedToken, b: LoadedToken): number {
  if (a.visible !== b.visible) return a.visible ? -1 : 1;
  return (b.valueUsdMinor ?? -1) - (a.valueUsdMinor ?? -1) || a.symbol.localeCompare(b.symbol);
}

function toViews(
  { wallet, chains, tokens, transfers }: Loaded,
  rates: RateBook,
  display: DisplayCurrency,
  today: string,
): WalletDetailView {
  // Nothing to convert needs no rate, so a new wallet shows in AZN before the first rates arrive.
  const money = (usdMinor: number) => (usdMinor === 0 ? 0 : rates.convert(usdMinor, 'USD', display, today));
  const valueUsd = valueUsdOf(tokens);
  const roi = roiOf(transfers, valueUsd);
  const view: WalletView = {
    ...wallet,
    chains: CHAINS.flatMap((chain) => {
      const row = chains.find((candidate) => candidate.chain === chain);
      if (!row) return [];
      return {
        chain,
        status: row.status,
        error: row.error,
        lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
        historyDone: row.historyDone,
        transfers: transfers.filter((t) => t.chain === chain).reduce((sum, t) => sum + t.count, 0),
      };
    }),
    valueMinor: money(valueUsd),
    roi: {
      inMinor: money(roi.inMinor),
      netInMinor: money(roi.netInMinor),
      roiMinor: money(roi.roiMinor),
      roiPct: roi.roiPct,
    },
    hiddenCount: tokens.filter((token) => !token.visible).length,
  };
  const tokenViews: TokenView[] = [...tokens].sort(byDisplayOrder).map((token) => ({
    chain: token.chain,
    token: token.token,
    symbol: token.symbol,
    name: token.name,
    amount: rawToDecimal(token.amountRaw, token.decimals),
    priceUsd: token.priceUsd,
    valueMinor: token.valueUsdMinor === null ? null : money(token.valueUsdMinor),
    mode: token.mode,
    visible: token.visible,
    ...(token.logo ? { logo: token.logo } : {}),
  }));
  return { wallet: view, tokens: tokenViews };
}

/** Wallets by label, with the money in `display` at `today`'s rate; archived ones only when asked for, after the rest. */
export async function walletViews(
  scope: Scope,
  rates: RateBook,
  display: DisplayCurrency,
  today: string,
  opts: { includeArchived?: boolean } = {},
): Promise<WalletView[]> {
  const views = (await load(scope))
    .filter(({ wallet }) => opts.includeArchived || !wallet.archived)
    .map((loaded) => toViews(loaded, rates, display, today).wallet);
  return views.sort((a, b) => Number(a.archived) - Number(b.archived) || a.label.localeCompare(b.label));
}

/** One wallet with all of its tokens, the hidden ones too. A missing wallet is a 404. */
export async function walletDetail(
  scope: Scope,
  id: string,
  rates: RateBook,
  display: DisplayCurrency,
  today: string,
): Promise<WalletDetailView> {
  const [loaded] = await load(scope, id);
  if (!loaded) throw new HttpError(404, 'not_found');
  return toViews(loaded, rates, display, today);
}

/** What the non-archived wallets hold in USD cents, visible tokens only. */
export async function cryptoUsdMinor(scope: Scope): Promise<number> {
  return (await load(scope)).reduce((sum, { wallet, tokens }) => sum + (wallet.archived ? 0 : valueUsdOf(tokens)), 0);
}

/** The non-archived wallets' value in the display currency: their summed USD converted once, as net worth does. */
export async function cryptoTotalMinor(scope: Scope, rates: RateBook, display: DisplayCurrency, today: string) {
  const usdMinor = await cryptoUsdMinor(scope);
  // Nothing to convert needs no rate, so a new wallet shows in AZN before the first rates arrive.
  return usdMinor === 0 ? 0 : rates.convert(usdMinor, 'USD', display, today);
}
