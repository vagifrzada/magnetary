import {
  formatMoney,
  type DisplayCurrency,
  type RoiView,
  type TokenView,
  type WalletChainView,
  type WalletView,
} from '@magnetary/shared';
import { tr } from '../../lib/i18n';
import { messages } from './messages';

/** A wallet where an account is named, so it is never mistaken for a bank or cash account: 'Main Solana · wallet'. */
export function walletLabel(wallet: Pick<WalletView, 'label'>): string {
  return tr(messages).walletSuffix(wallet.label);
}

const DUST = '<0.000001';

/** How many decimals an amount of this size shows: 2 from 1,000 up, 4 from 1, and 6 below 1. */
function decimalsFor(whole: string): number {
  const digits = whole.replace(/^0+/, '').length;
  return digits >= 4 ? 2 : digits >= 1 ? 4 : 6;
}

/**
 * A token amount for a list: thousands separators and fewer decimals the larger it is (1,167.16, 21.0449,
 * 0.000123), cut off rather than rounded so the figure never shows more than the wallet holds. The amount is
 * a plain decimal string and is never turned into a number, so the digits of a very large balance stay exact.
 */
export function formatTokenAmount(amount: string): string {
  const [whole = '0', fraction = ''] = amount.split('.');
  const kept = fraction.slice(0, decimalsFor(whole)).replace(/0+$/, '');
  const hasWhole = /[1-9]/.test(whole);
  if (!hasWhole && kept === '') return /[1-9]/.test(fraction) ? DUST : '0';
  const grouped = whole.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return kept === '' ? grouped : `${grouped}.${kept}`;
}

const percentFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

/** A fraction as a percentage with at most one decimal: 0.125 → '12.5%'. */
export function formatPercent(fraction: number): string {
  const rounded = Math.round(fraction * 1000) / 10;
  return `${percentFormatter.format(rounded === 0 ? 0 : rounded)}%`;
}

/** A gain with its sign: '+$123.45'. A loss carries its own minus. */
export function formatGain(minor: number, currency: DisplayCurrency): string {
  return `${minor > 0 ? '+' : ''}${formatMoney(minor, currency)}`;
}

/** '+$123.45 · 12.5%', or a dash when nothing came in and a return would mean nothing. */
export function formatRoi(roi: RoiView, currency: DisplayCurrency): { text: string; negative: boolean } {
  if (roi.roiPct === null) return { text: '—', negative: false };
  return {
    text: `${formatGain(roi.roiMinor, currency)} · ${formatPercent(roi.roiPct)}`,
    negative: roi.roiMinor < 0,
  };
}

/** '0x1234…5678': enough of an address to recognize it. */
export function shortAddress(address: string): string {
  return address.length <= 12 ? address : `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** What a token is called in a list: its symbol, else its name, else the start and end of its key. */
export function tokenTitle(token: Pick<TokenView, 'symbol' | 'name' | 'token'>): string {
  if (token.symbol !== '') return token.symbol;
  if (token.name !== '') return token.name;
  return token.token.length <= 8 ? token.token : `${token.token.slice(0, 4)}…${token.token.slice(-4)}`;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function syncedAgo(lastSyncedAt: string, nowMs: number): string {
  const t = tr(messages);
  const age = nowMs - Date.parse(lastSyncedAt);
  if (age < MINUTE_MS) return t.syncedJustNow;
  if (age < HOUR_MS) return t.syncedMinutes(Math.floor(age / MINUTE_MS));
  if (age < DAY_MS) return t.syncedHours(Math.floor(age / HOUR_MS));
  return t.syncedDays(Math.floor(age / DAY_MS));
}

/** What one chain of a wallet is doing, in a few words. */
export function chainStatusLine(chain: WalletChainView, nowMs: number): string {
  const t = tr(messages);
  switch (chain.status) {
    case 'error':
      return chain.error ?? t.syncFailed;
    case 'queued':
      return t.waitingToSync;
    case 'syncing':
      if (chain.historyDone) return t.syncing;
      return t.loadingHistory(chain.transfers.toLocaleString('en-US'), chain.transfers);
    case 'ok':
      return chain.lastSyncedAt === null ? t.waitingToSync : syncedAgo(chain.lastSyncedAt, nowMs);
  }
}

/** The one line for a wallet's row: a problem first, then work in progress, then how fresh the data is. */
export function walletStatusLine(chains: WalletChainView[], nowMs: number): string {
  const first = (status: WalletChainView['status']) => chains.find((chain) => chain.status === status);
  const unsynced = chains.find((chain) => chain.lastSyncedAt === null);
  const picked = first('error') ?? first('syncing') ?? first('queued') ?? unsynced;
  if (picked) return chainStatusLine(picked, nowMs);
  // Every chain has synced, so the line tells how old the oldest sync is.
  const [oldest] = [...chains].sort((a, b) => Date.parse(a.lastSyncedAt!) - Date.parse(b.lastSyncedAt!));
  return oldest ? chainStatusLine(oldest, nowMs) : tr(messages).waitingToSync;
}
