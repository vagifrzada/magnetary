import { describe, expect, it } from 'vitest';
import { AccountCreate } from '../src/modules/money';
import { SECRET_MESSAGE, TokenModePut, WalletCreate, WalletPatch } from '../src/schemas';
import {
  CHAINS,
  CHAIN_NAMES,
  EVM_CHAINS,
  FAMILY_NAMES,
  NATIVE_SYMBOL,
  WALLET_FAMILIES,
  containsSecret,
  isTokenVisible,
  looksLikeSecret,
  normalizeAddress,
} from '../src/crypto';
import { ACCOUNT_TYPES, MANUAL_ACCOUNT_TYPES } from '../src/modules/money';
import { SYNC_STATUSES } from '../src/types';

const SOL = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

describe('crypto constants', () => {
  it('lists the chains, families and their names', () => {
    expect(EVM_CHAINS).toEqual(['ethereum']);
    expect(CHAINS).toEqual(['solana', 'ethereum']);
    expect(WALLET_FAMILIES).toEqual(['solana', 'evm']);
    expect(FAMILY_NAMES).toEqual({ solana: 'Solana', evm: 'Ethereum' });
    expect(CHAIN_NAMES).toEqual({ solana: 'Solana', ethereum: 'Ethereum' });
    expect(NATIVE_SYMBOL).toEqual({ solana: 'SOL', ethereum: 'ETH' });
  });

  it('adds wallet to the account types but keeps manual creation to bank and cash', () => {
    expect(ACCOUNT_TYPES).toEqual(['bank', 'cash', 'wallet']);
    expect(MANUAL_ACCOUNT_TYPES).toEqual(['bank', 'cash']);
    expect(SYNC_STATUSES).toEqual(['queued', 'syncing', 'ok', 'error']);
    const account = { name: 'A', currency: 'USD', openingBalance: '0' };
    expect(AccountCreate.safeParse({ ...account, type: 'cash' }).success).toBe(true);
    expect(AccountCreate.safeParse({ ...account, type: 'wallet' }).success).toBe(false);
  });
});

describe('normalizeAddress', () => {
  it('normalizes addresses per family', () => {
    expect(normalizeAddress('evm', ' 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 ')).toBe(
      '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    );
    expect(normalizeAddress('solana', SOL)).toBe(SOL);
    expect(normalizeAddress('solana', '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48')).toBeNull();
    expect(normalizeAddress('evm', SOL)).toBeNull();
    expect(normalizeAddress('solana', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt0v')).toBeNull(); // 0 is not base58
  });
});

describe('looksLikeSecret', () => {
  const WORDS = 'abandon ability able about above absent absorb abstract absurd abuse access accident'.split(' ');

  it.each([
    ['twelve words', 'abandon ability able about above absent absorb abstract absurd abuse access accident'],
    ['24 words over lines', Array(24).fill('legal').join('\n')],
    ['64 hex', 'f'.repeat(64)],
    ['0x + 64 hex', '0x' + '1a'.repeat(32)],
    ['solana secret', '4'.repeat(88)],
    ['json keypair', JSON.stringify(Array.from({ length: 64 }, (_, i) => i))],
    ['numbered 12 words over lines', WORDS.map((word, i) => `${i + 1}. ${word}`).join('\n')],
    ['numbered 12 words on one line', WORDS.map((word, i) => `${i + 1}. ${word}`).join(' ')],
    ['1) numbered 12 words', WORDS.map((word, i) => `${i + 1}) ${word}`).join(' ')],
    ['bare numbered 12 words', WORDS.map((word, i) => `${i + 1} ${word}`).join(' ')],
    ['comma-separated 12 words', WORDS.join(', ')],
  ])('spots a secret: %s', (_, text) => expect(looksLikeSecret(text)).toBe(true));

  it.each(['0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', SOL, 'my main wallet'])('does not flag %s', (text) =>
    expect(looksLikeSecret(text)).toBe(false),
  );
});

describe('containsSecret', () => {
  const WORDS = 'abandon ability able about above absent absorb abstract absurd abuse access accident'.split(' ');
  const PHRASE = WORDS.join(' ');
  const ETH = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
  const HEX = '1a'.repeat(32);

  it.each([
    ['an address then a phrase', `${SOL} ${PHRASE}`],
    ['an address with a phrase right behind it', `${SOL}${PHRASE}`],
    ['an address then a 0x hex key', `${ETH} 0x${HEX}`],
    ['an address then a hex key, no space', `${ETH}0x${HEX}`],
    ['an x then a hex key', `x${HEX}`],
    ['an address then a bare hex key', `${ETH} ${HEX}`],
    ['a phrase with text around it', `my seed is: ${PHRASE}, thanks`],
    ['a quoted phrase', `"${PHRASE}"`],
    ['a numbered list after an address', `${SOL}\n${WORDS.map((word, i) => `${i + 1}. ${word}`).join('\n')}`],
    ['an address then a base58 secret', `${SOL} ${'4'.repeat(88)}`],
    ['an address then a json keypair', `${SOL} ${JSON.stringify(Array.from({ length: 64 }, (_, i) => i))}`],
    ['the whole value being a phrase', PHRASE],
  ])('spots a secret: %s', (_, text) => expect(containsSecret(text)).toBe(true));

  it.each([
    ['a lone EVM address', ETH],
    ['a lone Solana address', SOL],
    ['a label', 'my main wallet'],
    ['eleven words', WORDS.slice(0, 11).join(' ')],
    [
      'an address between words',
      `${PHRASE.split(' ').slice(0, 6).join(' ')} ${SOL} ${PHRASE.split(' ').slice(6).join(' ')}`,
    ],
    ['an empty string', ''],
  ])('does not flag %s', (_, text) => expect(containsSecret(text)).toBe(false));
});

describe('isTokenVisible', () => {
  it('decides token visibility', () => {
    expect([
      isTokenVisible('auto', true),
      isTokenVisible('auto', false),
      isTokenVisible('hidden', true),
      isTokenVisible('shown', false),
    ]).toEqual([true, false, false, true]);
  });
});

describe('WalletCreate', () => {
  it('rejects a secret before the address check and normalizes the address', () => {
    const secret = WalletCreate.safeParse({ label: 'x', family: 'evm', address: 'f'.repeat(64) });
    expect(secret.error?.issues[0]?.message).toBe(
      'That looks like a private key or seed phrase. Paste the public address instead.',
    );
    expect(WalletCreate.parse({ label: ' Main ', family: 'evm', address: '0x' + 'A'.repeat(40) })).toEqual({
      label: 'Main',
      family: 'evm',
      address: '0x' + 'a'.repeat(40),
    });
    expect(WalletCreate.safeParse({ label: 'x', family: 'evm', address: SOL }).error?.issues[0]?.message).toBe(
      'Enter a valid Ethereum address.',
    );
    expect(WalletCreate.safeParse({ label: 'x', family: 'solana', address: 'nope' }).error?.issues[0]?.message).toBe(
      'Enter a valid Solana address.',
    );
  });

  it('turns a secret away even when the family is invalid', () => {
    const result = WalletCreate.safeParse({
      label: 'x',
      family: 'bitcoin',
      address: Array(12).fill('legal').join(' '),
    });
    expect(result.error?.issues.find((issue) => issue.path[0] === 'address')?.message).toBe(
      'That looks like a private key or seed phrase. Paste the public address instead.',
    );
  });

  it('turns away an address with a phrase or a key next to it, as the web form does', () => {
    const phrase = Array(12).fill('legal').join(' ');
    for (const address of [`${SOL} ${phrase}`, `${phrase} ${SOL}`, `${SOL} ${'f'.repeat(64)}`]) {
      const result = WalletCreate.safeParse({ label: 'x', family: 'solana', address });
      expect(result.error?.issues.map((issue) => issue.message)).toEqual([SECRET_MESSAGE]);
    }
  });

  it('turns away a label that holds a seed phrase, with the secret message', () => {
    const phrase = 'cat dog fox cow ant bee eel elk emu hen owl pig';
    expect(phrase.replaceAll(' ', ', ').length).toBeLessThanOrEqual(60);
    for (const label of [phrase, phrase.replaceAll(' ', ', ')]) {
      const result = WalletCreate.safeParse({ label, family: 'solana', address: SOL });
      expect(result.error?.issues.map((issue) => [issue.path, issue.message])).toEqual([[['label'], SECRET_MESSAGE]]);
    }
    expect(WalletCreate.safeParse({ label: 'Savings and trading', family: 'solana', address: SOL }).success).toBe(true);
  });

  it('rejects an empty or long label and unknown keys', () => {
    expect(WalletCreate.safeParse({ label: '  ', family: 'solana', address: SOL }).success).toBe(false);
    expect(WalletCreate.safeParse({ label: 'x'.repeat(61), family: 'solana', address: SOL }).success).toBe(false);
    expect(WalletCreate.safeParse({ label: 'x', family: 'solana', address: SOL, extra: 1 }).success).toBe(false);
  });
});

describe('WalletPatch and TokenModePut', () => {
  it('accepts a label and archived, and nothing else', () => {
    expect(WalletPatch.parse({ label: ' New ', archived: true })).toEqual({ label: 'New', archived: true });
    expect(WalletPatch.parse({})).toEqual({});
    expect(WalletPatch.safeParse({ address: SOL }).success).toBe(false);
  });

  it('turns away a label that holds a seed phrase', () => {
    const result = WalletPatch.safeParse({ label: 'cat dog fox cow ant bee eel elk emu hen owl pig' });
    expect(result.error?.issues.map((issue) => [issue.path, issue.message])).toEqual([[['label'], SECRET_MESSAGE]]);
  });

  it('takes a chain, a token key and a mode', () => {
    expect(TokenModePut.parse({ chain: 'solana', token: 'native', mode: 'hidden' })).toEqual({
      chain: 'solana',
      token: 'native',
      mode: 'hidden',
    });
    expect(TokenModePut.safeParse({ chain: 'bitcoin', token: 'native', mode: 'hidden' }).success).toBe(false);
    expect(TokenModePut.safeParse({ chain: 'solana', token: '', mode: 'hidden' }).success).toBe(false);
    expect(TokenModePut.safeParse({ chain: 'solana', token: 'x'.repeat(101), mode: 'auto' }).success).toBe(false);
    expect(TokenModePut.safeParse({ chain: 'solana', token: 'native', mode: 'maybe' }).success).toBe(false);
  });
});
