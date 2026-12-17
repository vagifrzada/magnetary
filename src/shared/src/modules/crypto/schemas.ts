import { z } from 'zod';
import { CHAINS, FAMILY_NAMES, TOKEN_MODES, WALLET_FAMILIES, containsSecret, normalizeAddress } from './crypto';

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
