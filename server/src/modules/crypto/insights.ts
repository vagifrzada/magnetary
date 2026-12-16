import {
  isTokenVisible,
  type ActivityView,
  type Chain,
  type DisplayCurrency,
  type MonthFlowView,
  type TokenMode,
  type TokenResultView,
  type WalletInsightsView,
  type WorthPointView,
} from '@magnetary/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { HttpError } from '../../errors';
import type { RateBook } from '../money/public';
import { mine, type Scope } from '../scope';
import { priceId, type PriceClient } from './prices';
import { cryptoDayPrices, tokenModes, walletTokens, walletTransfers, wallets } from './schema';
import { rawToDecimal, usdMinorOf } from './units';

const ACTIVITY_LIMIT = 100;
const MONTHS = 12;
/** The most points the worth line has; a longer history is sampled every few days. */
const MAX_POINTS = 90;
const DAY_MS = 86_400_000;

const keyOf = (chain: Chain, token: string) => `${chain}\0${token}`;
const epochDay = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const dayFrom = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);

type Transfer = typeof walletTransfers.$inferSelect & { day: string };

type Token = {
  chain: Chain;
  token: string;
  symbol: string;
  decimals: number;
  logo: string | null;
  /** What the wallet holds now, raw; 0 for a token it no longer has a row for. */
  heldRaw: bigint;
  priceUsd: number | null;
  valueUsdMinor: number | null;
  mode: TokenMode;
  /** Counted in the wallet's value now, as the wallet page counts it. */
  counted: boolean;
  /** Has a row in the wallet's tokens, so it is still held. */
  held: boolean;
  /** Oldest first. */
  transfers: Transfer[];
};

const signed = (transfer: Transfer) => BigInt(transfer.amountRaw) * (transfer.direction === 'in' ? 1n : -1n);

/** Days from the first transfer to today, at most MAX_POINTS + 2 of them, on a grid fixed to the calendar so cached prices stay useful. */
export function worthDays(first: string, today: string): string[] {
  if (first >= today) return [today];
  const start = epochDay(first);
  const end = epochDay(today);
  const step = Math.max(1, Math.ceil((end - start) / MAX_POINTS));
  const days = [first];
  for (let n = Math.ceil((start + 1) / step) * step; n < end; n += step) days.push(dayFrom(n));
  days.push(today);
  return days;
}

/** The last `count` months ending with `today`'s, oldest first. */
function lastMonths(today: string, count: number): string[] {
  const [year, month] = today.split('-').map(Number) as [number, number];
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(Date.UTC(year, month - 1 - (count - 1 - i), 1));
    return date.toISOString().slice(0, 7);
  });
}

/** The USD price a priced transfer moved at, or null. */
function impliedPrice(transfer: Transfer): number | null {
  if (transfer.usdMinor === null) return null;
  const amount = Number(rawToDecimal(transfer.amountRaw, transfer.decimals));
  return amount > 0 ? transfer.usdMinor / 100 / amount : null;
}

/** The price at the latest priced transfer on or before `day`, or else at the earliest one after it. */
function nearestTransferPrice(transfers: Transfer[], day: string): number | null {
  let before: number | null = null;
  let after: number | null = null;
  for (const transfer of transfers) {
    const price = impliedPrice(transfer);
    if (price === null) continue;
    if (transfer.day <= day) before = price;
    else if (after === null) after = price;
  }
  return before ?? after;
}

async function loadTokens(scope: Scope, id: string): Promise<Token[]> {
  const { db, clock } = scope;
  const held = await db
    .select()
    .from(walletTokens)
    .where(and(eq(walletTokens.walletId, id), mine(walletTokens, scope)));
  const transfers = await db
    .select()
    .from(walletTransfers)
    .where(and(eq(walletTransfers.walletId, id), mine(walletTransfers, scope)))
    .orderBy(asc(walletTransfers.at), asc(walletTransfers.seq));
  const modes = new Map(
    (await db.select().from(tokenModes).where(mine(tokenModes, scope))).map((row) => [
      keyOf(row.chain, row.token),
      row.mode,
    ]),
  );

  const tokens = new Map<string, Token>();
  for (const row of held) {
    const mode: TokenMode = modes.get(keyOf(row.chain, row.token)) ?? 'auto';
    tokens.set(keyOf(row.chain, row.token), {
      chain: row.chain,
      token: row.token,
      symbol: row.symbol,
      decimals: row.decimals,
      logo: row.logo,
      heldRaw: BigInt(row.amountRaw),
      priceUsd: row.priceUsd,
      valueUsdMinor: row.valueUsdMinor,
      mode,
      counted: isTokenVisible(mode, row.valueUsdMinor !== null),
      held: true,
      transfers: [],
    });
  }
  for (const row of transfers) {
    const key = keyOf(row.chain, row.token);
    let token = tokens.get(key);
    if (!token) {
      token = {
        chain: row.chain,
        token: row.token,
        symbol: row.symbol,
        decimals: row.decimals,
        logo: null,
        heldRaw: 0n,
        priceUsd: null,
        valueUsdMinor: null,
        mode: modes.get(key) ?? 'auto',
        counted: false,
        held: false,
        transfers: [],
      };
      tokens.set(key, token);
    }
    // A token that has gone takes the symbol of its latest transfer.
    if (!token.held) token.symbol = row.symbol;
    token.transfers.push({ ...row, day: clock.dayOf(row.at) });
  }
  return [...tokens.values()];
}

/** Prices by `${priceId}\0${day}` for what `wanted` asks; looked up from DefiLlama once and kept, a failed lookup is not kept. */
async function dayPrices(
  db: Scope['db'],
  prices: PriceClient,
  wanted: { id: string; day: string }[],
): Promise<Map<string, number | null>> {
  const found = new Map<string, number | null>();
  if (wanted.length === 0) return found;
  const ids = [...new Set(wanted.map((want) => want.id))];
  const days = [...new Set(wanted.map((want) => want.day))];
  const cached = await db
    .select()
    .from(cryptoDayPrices)
    .where(and(inArray(cryptoDayPrices.priceId, ids), inArray(cryptoDayPrices.day, days)));
  for (const row of cached) found.set(`${row.priceId}\0${row.day}`, row.priceUsd);

  const missing = wanted.filter((want) => !found.has(`${want.id}\0${want.day}`));
  if (missing.length === 0) return found;
  // Noon UTC is on the same calendar day in Baku and everywhere near it.
  const at = (day: string) => `${day}T12:00:00.000Z`;
  let answer: Map<string, number>;
  try {
    answer = await prices.historical(missing.map((want) => ({ id: want.id, at: at(want.day) })));
  } catch {
    return found;
  }
  const rows = missing.map((want) => ({
    priceId: want.id,
    day: want.day,
    priceUsd: answer.get(`${want.id}@${at(want.day)}`) ?? null,
  }));
  for (const row of rows) found.set(`${row.priceId}\0${row.day}`, row.priceUsd);
  for (let start = 0; start < rows.length; start += 1000)
    await db
      .insert(cryptoDayPrices)
      .values(rows.slice(start, start + 1000))
      .onConflictDoNothing();
  return found;
}

/**
 * One wallet's insights: each token's result, its worth day by day, its money in and out by month and its latest
 * transfers. Money is in `display` at today's rate, as on the rest of the wallet page, so the figures add up to the
 * ones above them. A token hidden by hand is left out everywhere. A missing wallet is a 404.
 */
export async function walletInsights(
  scope: Scope,
  prices: PriceClient,
  id: string,
  rates: RateBook,
  display: DisplayCurrency,
): Promise<WalletInsightsView> {
  const [wallet] = await scope.db
    .select({ id: wallets.accountId })
    .from(wallets)
    .where(and(eq(wallets.accountId, id), mine(wallets, scope)));
  if (!wallet) throw new HttpError(404, 'not_found');
  const today = scope.clock.today();
  const money = (usdMinor: number) => (usdMinor === 0 ? 0 : rates.convert(usdMinor, 'USD', display, today));
  const tokens = (await loadTokens(scope, id)).filter((token) => token.mode !== 'hidden');

  // Each token's result.
  const results: (TokenResultView & { usdValue: number })[] = [];
  for (const token of tokens) {
    let inUsd = 0;
    let outUsd = 0;
    let pricedInRaw = 0n;
    let pricedInUsd = 0;
    for (const transfer of token.transfers) {
      if (transfer.usdMinor === null) continue;
      if (transfer.direction === 'in') {
        inUsd += transfer.usdMinor;
        pricedInRaw += BigInt(transfer.amountRaw);
        pricedInUsd += transfer.usdMinor;
      } else {
        outUsd += transfer.usdMinor;
      }
    }
    const valueUsd = token.counted ? (token.valueUsdMinor ?? 0) : 0;
    if (!token.counted && inUsd === 0 && outUsd === 0) continue;
    const pricedInAmount = Number(rawToDecimal(pricedInRaw.toString(), token.decimals));
    const gainUsd = valueUsd - (inUsd - outUsd);
    results.push({
      chain: token.chain,
      token: token.token,
      symbol: token.symbol,
      amount: rawToDecimal(token.heldRaw.toString(), token.decimals),
      avgInUsd: pricedInAmount > 0 ? pricedInUsd / 100 / pricedInAmount : null,
      inMinor: money(inUsd),
      outMinor: money(outUsd),
      valueMinor: money(valueUsd),
      gainMinor: money(gainUsd),
      gainPct: inUsd > 0 ? gainUsd / inUsd : null,
      ...(token.logo ? { logo: token.logo } : {}),
      usdValue: valueUsd,
    });
  }
  results.sort(
    (a, b) =>
      b.usdValue - a.usdValue || Math.abs(b.gainMinor) - Math.abs(a.gainMinor) || a.symbol.localeCompare(b.symbol),
  );

  // Every transfer that is listed and counted: a token hidden by hand is out, and so is an unpriced one nobody asked to see.
  const listed = tokens.flatMap((token) =>
    token.transfers
      .filter((transfer) => transfer.usdMinor !== null || token.priceUsd !== null || token.mode === 'shown')
      .map((transfer) => ({ token, transfer })),
  );
  const priced = tokens.flatMap((token) => token.transfers.filter((transfer) => transfer.usdMinor !== null));

  // Money in and out by month.
  const months: MonthFlowView[] = lastMonths(today, MONTHS).map((month) => {
    let inUsd = 0;
    let outUsd = 0;
    for (const transfer of priced) {
      if (!transfer.day.startsWith(month)) continue;
      if (transfer.direction === 'in') inUsd += transfer.usdMinor!;
      else outUsd += transfer.usdMinor!;
    }
    return { month, inMinor: money(inUsd), outMinor: money(outUsd) };
  });

  // The latest transfers.
  const newestFirst = [...listed].sort(
    (a, b) =>
      b.transfer.at.getTime() - a.transfer.at.getTime() ||
      b.transfer.txId.localeCompare(a.transfer.txId) ||
      b.transfer.seq.localeCompare(a.transfer.seq),
  );
  const activity: ActivityView[] = newestFirst.slice(0, ACTIVITY_LIMIT).map(({ token, transfer }) => {
    const nowUsd = token.priceUsd === null ? null : usdMinorOf(transfer.amountRaw, transfer.decimals, token.priceUsd);
    return {
      chain: transfer.chain,
      txId: transfer.txId,
      at: transfer.at.toISOString(),
      direction: transfer.direction,
      symbol: token.symbol,
      amount: rawToDecimal(transfer.amountRaw, transfer.decimals),
      thenMinor: transfer.usdMinor === null ? null : money(transfer.usdMinor),
      nowMinor: nowUsd === null ? null : money(nowUsd),
    };
  });

  // Worth day by day: what was held at the end of each day, walked back from what is held now, at that day's price.
  const valuedNow = tokens.reduce((sum, token) => sum + (token.counted ? (token.valueUsdMinor ?? 0) : 0), 0);
  const netInTotal = priced.reduce((sum, t) => sum + (t.direction === 'in' ? t.usdMinor! : -t.usdMinor!), 0);
  const firstDay = tokens
    .flatMap((token) => token.transfers.map((transfer) => transfer.day))
    .reduce<string | null>((first, day) => (first === null || day < first ? day : first), null);
  const worth: WorthPointView[] = [];
  let worthEstimated = false;
  if (firstDay !== null) {
    const days = worthDays(firstDay, today);
    const past = days.slice(0, -1);
    // A token still held but not counted now (unpriced, not shown by hand) is not counted on the days before either.
    const tracked = tokens
      .filter((token) => token.counted || !token.held)
      .filter((token) => token.priceUsd !== null || token.transfers.some((transfer) => transfer.usdMinor !== null))
      .map((token) => {
        const total = token.transfers.reduce((sum, transfer) => sum + signed(transfer), 0n);
        let index = 0;
        let before = 0n;
        const heldOn = past.map((day) => {
          while (index < token.transfers.length && token.transfers[index]!.day <= day) {
            before += signed(token.transfers[index]!);
            index += 1;
          }
          const held = token.heldRaw - (total - before);
          return held > 0n ? held : 0n;
        });
        return { token, id: priceId(token.chain, token.token), heldOn };
      });
    const found = await dayPrices(
      scope.db,
      prices,
      tracked.flatMap(({ id, heldOn }) => past.flatMap((day, i) => (heldOn[i]! > 0n ? [{ id, day }] : []))),
    );

    let transferIndex = 0;
    let netIn = 0;
    const pricedByTime = [...priced].sort((a, b) => a.at.getTime() - b.at.getTime());
    past.forEach((day, i) => {
      while (transferIndex < pricedByTime.length && pricedByTime[transferIndex]!.day <= day) {
        const transfer = pricedByTime[transferIndex]!;
        netIn += transfer.direction === 'in' ? transfer.usdMinor! : -transfer.usdMinor!;
        transferIndex += 1;
      }
      let worthUsd = 0;
      for (const { token, id, heldOn } of tracked) {
        const held = heldOn[i]!;
        if (held === 0n) continue;
        let price = found.get(`${id}\0${day}`) ?? null;
        if (price === null) {
          price = nearestTransferPrice(token.transfers, day) ?? token.priceUsd;
          worthEstimated = true;
        }
        if (price !== null) worthUsd += usdMinorOf(held.toString(), token.decimals, price) ?? 0;
      }
      worth.push({ day, worthMinor: money(worthUsd), netInMinor: money(netIn) });
    });
    worth.push({ day: today, worthMinor: money(valuedNow), netInMinor: money(netInTotal) });
  }

  return {
    tokens: results.map(({ usdValue: _usdValue, ...row }) => row),
    worth,
    worthEstimated,
    months,
    activity,
    transfers: listed.length,
  };
}
