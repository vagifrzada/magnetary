import type { RoiView, WalletChainView } from '@magnetary/shared';
import { describe, expect, it } from 'vitest';
import { chainStatusLine, formatRoi, formatTokenAmount, shortAddress, tokenTitle, walletStatusLine } from './format';

describe('formatTokenAmount', () => {
  it.each([
    ['0', '0'],
    ['1', '1'],
    ['12.5', '12.5'],
    ['21.044949', '21.0449'],
    ['134.928614', '134.9286'],
    ['1167.1645', '1,167.16'],
    ['1234.5', '1,234.5'],
    ['1234567', '1,234,567'],
    ['1234567.123456789', '1,234,567.12'],
    ['0.123456789', '0.123456'],
    ['2.100000', '2.1'],
    ['2.0000001', '2'],
    ['0.000001', '0.000001'],
    ['0.0000010', '0.000001'],
    ['0.0000009', '<0.000001'],
    ['0.000000000000000001', '<0.000001'],
    ['123456789012345678901234567890.5', '123,456,789,012,345,678,901,234,567,890.5'],
    ['999.99999', '999.9999'],
    ['1000.999', '1,000.99'],
  ])('writes %s as %s', (amount, shown) => {
    expect(formatTokenAmount(amount)).toBe(shown);
  });
});

const ROI: RoiView = { inMinor: 100000, netInMinor: 90000, roiMinor: 12345, roiPct: 0.125 };

describe('formatRoi', () => {
  it('shows a gain with a plus sign and the return as a percentage', () => {
    expect(formatRoi(ROI, 'USD')).toEqual({ text: '+$123.45 · 12.5%', negative: false });
  });

  it('writes AZN amounts with the trailing sign', () => {
    expect(formatRoi(ROI, 'AZN').text).toBe('+123.45 ₼ · 12.5%');
  });

  it('marks a loss as negative', () => {
    expect(formatRoi({ ...ROI, roiMinor: -2000, roiPct: -0.05 }, 'USD')).toEqual({
      text: '-$20.00 · -5%',
      negative: true,
    });
  });

  it('writes no sign for no gain and no loss', () => {
    expect(formatRoi({ ...ROI, roiMinor: 0, roiPct: 0 }, 'USD')).toEqual({
      text: '$0.00 · 0%',
      negative: false,
    });
  });

  it('does not write a negative zero', () => {
    expect(formatRoi({ ...ROI, roiMinor: -1, roiPct: -0.00001 }, 'USD').text).toBe('-$0.01 · 0%');
  });

  it('shows a dash when nothing came in, so there is no return to speak of', () => {
    expect(formatRoi({ ...ROI, inMinor: 0, roiPct: null }, 'USD')).toEqual({
      text: '—',
      negative: false,
    });
  });
});

describe('shortAddress', () => {
  it('keeps the start and the end of a long address', () => {
    expect(shortAddress('0x1234567890abcdef1234567890abcdef12345678')).toBe('0x1234…5678');
    expect(shortAddress('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin')).toBe('9xQeWv…VFin');
  });

  it('leaves a short one whole', () => {
    expect(shortAddress('abc123')).toBe('abc123');
  });
});

describe('tokenTitle', () => {
  const token = { symbol: 'USDC', name: 'USD Coin', token: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' };

  it('is the symbol, else the name, else the start and end of the token key', () => {
    expect(tokenTitle(token)).toBe('USDC');
    expect(tokenTitle({ ...token, symbol: '' })).toBe('USD Coin');
    expect(tokenTitle({ ...token, symbol: '', name: '' })).toBe('EPjF…Dt1v');
  });

  it('leaves a short key whole', () => {
    expect(tokenTitle({ symbol: '', name: '', token: 'native' })).toBe('native');
  });
});

const NOW = Date.parse('2026-12-11T12:00:00Z');
const chain = (change: Partial<WalletChainView> = {}): WalletChainView => ({
  chain: 'solana',
  status: 'ok',
  error: null,
  lastSyncedAt: '2026-12-11T10:00:00Z',
  historyDone: true,
  transfers: 0,
  ...change,
});

describe('chainStatusLine', () => {
  it.each([
    ['2026-12-11T11:59:40Z', 'Synced just now'],
    ['2026-12-11T11:55:00Z', 'Synced 5 min ago'],
    ['2026-12-11T10:00:00Z', 'Synced 2 h ago'],
    ['2026-12-08T12:00:00Z', 'Synced 3 d ago'],
    ['2026-12-11T12:05:00Z', 'Synced just now'],
  ])('says a sync at %s: %s', (lastSyncedAt, line) => {
    expect(chainStatusLine(chain({ lastSyncedAt }), NOW)).toBe(line);
  });

  it('says a queued chain is waiting', () => {
    expect(chainStatusLine(chain({ status: 'queued', lastSyncedAt: null }), NOW)).toBe('Waiting to sync');
  });

  it('says an ok chain that never synced is waiting', () => {
    expect(chainStatusLine(chain({ lastSyncedAt: null }), NOW)).toBe('Waiting to sync');
  });

  it('counts the transfers while the history loads', () => {
    const loading = chain({ status: 'syncing', historyDone: false });
    expect(chainStatusLine({ ...loading, transfers: 1240 }, NOW)).toBe('Loading history… 1,240 transfers');
    expect(chainStatusLine({ ...loading, transfers: 1 }, NOW)).toBe('Loading history… 1 transfer');
  });

  it('says a chain with its history is just syncing', () => {
    expect(chainStatusLine(chain({ status: 'syncing' }), NOW)).toBe('Syncing…');
  });

  it('shows the chain’s own error text', () => {
    expect(chainStatusLine(chain({ status: 'error', error: 'Helius is not set up.' }), NOW)).toBe(
      'Helius is not set up.',
    );
  });

  it('has a line for an error without text', () => {
    expect(chainStatusLine(chain({ status: 'error' }), NOW)).toBe('Couldn’t sync.');
  });
});

describe('walletStatusLine', () => {
  it('shows an error before anything else', () => {
    const chains = [chain({ status: 'syncing' }), chain({ status: 'error', error: 'Rate limited.' })];
    expect(walletStatusLine(chains, NOW)).toBe('Rate limited.');
  });

  it('shows a running sync before a waiting one', () => {
    const chains = [chain({ status: 'queued' }), chain({ status: 'syncing' })];
    expect(walletStatusLine(chains, NOW)).toBe('Syncing…');
  });

  it('shows a waiting chain before a synced one', () => {
    expect(walletStatusLine([chain(), chain({ status: 'queued' })], NOW)).toBe('Waiting to sync');
  });

  it('shows the oldest sync when every chain is up to date', () => {
    const chains = [chain({ lastSyncedAt: '2026-12-11T11:00:00Z' }), chain()];
    expect(walletStatusLine(chains, NOW)).toBe('Synced 2 h ago');
  });

  it('waits for a chain that never synced even when another did', () => {
    expect(walletStatusLine([chain(), chain({ lastSyncedAt: null })], NOW)).toBe('Waiting to sync');
  });

  it('waits when a wallet has no chains yet', () => {
    expect(walletStatusLine([], NOW)).toBe('Waiting to sync');
  });
});
