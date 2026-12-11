import { z } from 'zod';
import { CURRENCIES, DISPLAY_CURRENCIES } from './money';
import { CHAINS, FAMILY_NAMES, TOKEN_MODES, WALLET_FAMILIES, containsSecret, normalizeAddress } from './crypto';

export const MoneyString = z.string().regex(/^-?\d+(\.\d{1,2})?$/, 'Use a number with up to 2 decimals.');
export const PositiveMoneyString = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Use a positive number with up to 2 decimals.')
  .refine((value) => /[1-9]/.test(value), 'Must be more than zero.');
export const IsoDate = z.iso.date();
export const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM.');

export const Uuid = z.uuid();
export const CurrencyCode = z.enum(CURRENCIES);
export const DisplayCurrencyCode = z.enum(DISPLAY_CURRENCIES);

// Auth

export const LoginBody = z.object({ password: z.string().min(1) });
export type LoginBody = z.infer<typeof LoginBody>;

// Crypto wallets

export const SECRET_MESSAGE = 'That looks like a private key or seed phrase. Paste the public address instead.';

// The label is stored and shown, so a secret is refused there as well.
const WalletLabel = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .refine((label) => !containsSecret(label), SECRET_MESSAGE);

// Only a public address is ever accepted. The secret check sits on the field so it runs even when another field is
// invalid; the address format is checked once the whole object is valid.
export const WalletCreate = z
  .strictObject({
    label: WalletLabel,
    family: z.enum(WALLET_FAMILIES),
    address: z.string().refine((address) => !containsSecret(address), SECRET_MESSAGE),
  })
  .superRefine((value, ctx) => {
    if (!containsSecret(value.address) && normalizeAddress(value.family, value.address) === null) {
      ctx.addIssue({
        code: 'custom',
        message: `Enter a valid ${FAMILY_NAMES[value.family]} address.`,
        path: ['address'],
      });
    }
  })
  .transform((value) => ({ ...value, address: normalizeAddress(value.family, value.address)! }));
export type WalletCreate = z.infer<typeof WalletCreate>;

export const WalletPatch = z.strictObject({ label: WalletLabel, archived: z.boolean() }).partial();
export type WalletPatch = z.infer<typeof WalletPatch>;

export const TokenModePut = z.object({
  chain: z.enum(CHAINS),
  token: z.string().min(1).max(100),
  mode: z.enum(TOKEN_MODES),
});
export type TokenModePut = z.infer<typeof TokenModePut>;

// Query strings

export const BoardQuery = z.object({ currency: DisplayCurrencyCode });
export type BoardQuery = z.infer<typeof BoardQuery>;
