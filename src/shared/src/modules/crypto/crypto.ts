export const EVM_CHAINS = ['ethereum'] as const;
export type EvmChain = (typeof EVM_CHAINS)[number];

export const CHAINS = ['solana', ...EVM_CHAINS] as const;
export type Chain = (typeof CHAINS)[number];

export const WALLET_FAMILIES = ['solana', 'evm'] as const;
export type WalletFamily = (typeof WALLET_FAMILIES)[number];

export const FAMILY_NAMES: Record<WalletFamily, string> = { solana: 'Solana', evm: 'Ethereum' };
export const CHAIN_NAMES: Record<Chain, string> = { solana: 'Solana', ethereum: 'Ethereum' };
export const NATIVE_SYMBOL: Record<Chain, string> = { solana: 'SOL', ethereum: 'ETH' };

/** The token key of a chain's own coin. An SPL mint is kept as given, an EVM contract is lowercased. */
export const NATIVE_TOKEN = 'native';

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** The address in its stored form (EVM lowercased, Solana as given), or null when it is not valid for the family. */
export function normalizeAddress(family: WalletFamily, raw: string): string | null {
  const address = raw.trim();
  if (family === 'evm') return EVM_ADDRESS.test(address) ? address.toLowerCase() : null;
  return SOLANA_ADDRESS.test(address) ? address : null;
}

const HEX_KEY = /^(0x)?[0-9a-fA-F]{64}$/;
// A base58 Solana secret key is 87 or 88 characters. A public address is at most 44.
const BASE58_SECRET = /^[1-9A-HJ-NP-Za-km-z]{64,}$/;
const BYTE_ARRAY = /^\[\s*\d{1,3}(\s*,\s*\d{1,3}){31,}\s*\]$/;
// The "1." or "1)" a numbered seed phrase puts in front of each word.
const LIST_NUMBER = /^\d+[.)]?$/;

/** True when the text looks like a private key or a seed phrase, so the app never takes it in. */
export function looksLikeSecret(text: string): boolean {
  const trimmed = text.trim();
  if (HEX_KEY.test(trimmed) || BASE58_SECRET.test(trimmed) || BYTE_ARRAY.test(trimmed)) return true;
  const words = trimmed.split(/[\s,]+/).filter((token) => token !== '' && !LIST_NUMBER.test(token));
  return words.length >= 12 && words.every((word) => /^[a-zA-Z]+$/.test(word));
}

const HEX_RUN = /[0-9a-fA-F]{64}/;
const BASE58_RUN = /[1-9A-HJ-NP-Za-km-z]{64,}/;
const BYTE_ARRAY_RUN = /\[\s*\d{1,3}(\s*,\s*\d{1,3}){31,}\s*\]/;

/**
 * True when a private key or seed phrase sits anywhere in the text, with an address or other words around it:
 * 12 alphabetic words in a row, a run of 64 hex characters or of 64 base58 characters, or a list of 32 or more
 * bytes. A word glued to the end or the start of another token still counts.
 */
export function containsSecret(text: string): boolean {
  if (HEX_RUN.test(text) || BASE58_RUN.test(text) || BYTE_ARRAY_RUN.test(text)) return true;
  let run = 0;
  for (const raw of text.split(/[\s,]+/)) {
    const token = raw.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
    if (token === '' || LIST_NUMBER.test(token)) continue;
    if (/^[A-Za-z]+$/.test(token)) {
      run += 1;
    } else {
      if (/^[A-Za-z]/.test(token)) run += 1;
      if (run >= 12) return true;
      run = /[A-Za-z]$/.test(token) ? 1 : 0;
    }
    if (run >= 12) return true;
  }
  return false;
}

export const TOKEN_MODES = ['auto', 'hidden', 'shown'] as const;
export type TokenMode = (typeof TOKEN_MODES)[number];

/** `auto` shows a token only when it has a price. */
export function isTokenVisible(mode: TokenMode, priced: boolean): boolean {
  if (mode === 'shown') return true;
  if (mode === 'hidden') return false;
  return priced;
}
