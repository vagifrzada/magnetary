import { z } from 'zod';
import { CURRENCIES, DISPLAY_CURRENCIES } from './money';
import { CHAINS, FAMILY_NAMES, TOKEN_MODES, WALLET_FAMILIES, containsSecret, normalizeAddress } from './crypto';
import { BILL_CADENCES, MANUAL_ACCOUNT_TYPES, TX_KINDS } from './types';

export const MoneyString = z.string().regex(/^-?\d+(\.\d{1,2})?$/, 'Use a number with up to 2 decimals.');
export const PositiveMoneyString = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Use a positive number with up to 2 decimals.')
  .refine((value) => /[1-9]/.test(value), 'Must be more than zero.');
export const IsoDate = z.iso.date();
export const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM.');

const Uuid = z.uuid();
const CurrencyCode = z.enum(CURRENCIES);
const DisplayCurrencyCode = z.enum(DISPLAY_CURRENCIES);
const Note = z.string().max(500);

// Cross-field rules

/** For creates: both fields set, or both missing (null or absent). */
function bothOrNeither<K extends string>(a: K, b: K, message: string) {
  return (value: Partial<Record<K, unknown>>, ctx: z.RefinementCtx) => {
    if ((value[a] == null) !== (value[b] == null)) {
      ctx.addIssue({ code: 'custom', message, path: [value[a] == null ? a : b] });
    }
  };
}

/** For patches: both set, both null (clear) or both absent (unchanged). */
function givenTogether<K extends string>(a: K, b: K, message: string) {
  const state = (v: unknown) => (v === undefined ? 'absent' : v === null ? 'null' : 'set');
  return (value: Partial<Record<K, unknown>>, ctx: z.RefinementCtx) => {
    if (state(value[a]) !== state(value[b])) {
      ctx.addIssue({ code: 'custom', message, path: [state(value[a]) === 'set' ? b : a] });
    }
  };
}

const LIMIT_MESSAGE = 'Set both the limit amount and its currency, or neither.';
const ORIGINAL_MESSAGE = 'Give both the original amount and its currency, or neither.';

/** dueMonth is required for yearly bills and must be absent for monthly ones. */
function dueMonthMatchesCadence(value: { cadence?: string; dueMonth?: number | null }, ctx: z.RefinementCtx) {
  if (value.cadence === 'yearly' && value.dueMonth == null) {
    ctx.addIssue({ code: 'custom', message: 'Pick the month it’s due.', path: ['dueMonth'] });
  }
  if (value.cadence === 'monthly' && value.dueMonth != null) {
    ctx.addIssue({ code: 'custom', message: 'A monthly bill has no due month.', path: ['dueMonth'] });
  }
}

// Auth

export const LoginBody = z.object({ password: z.string().min(1) });
export type LoginBody = z.infer<typeof LoginBody>;

// Accounts

const AccountName = z.string().trim().min(1).max(60);

export const AccountCreate = z.object({
  name: AccountName,
  type: z.enum(MANUAL_ACCOUNT_TYPES),
  currency: CurrencyCode,
  openingBalance: MoneyString,
});
export type AccountCreate = z.infer<typeof AccountCreate>;

export const AccountPatch = z.object({ name: AccountName, archived: z.boolean() }).partial();
export type AccountPatch = z.infer<typeof AccountPatch>;

export const SetBalance = z.object({ balance: MoneyString, date: IsoDate });
export type SetBalance = z.infer<typeof SetBalance>;

// Categories

const categoryShape = {
  name: z.string().trim().min(1).max(40),
  kind: z.enum(['expense', 'income']),
  limitAmount: PositiveMoneyString.nullable().optional(),
  limitCurrency: DisplayCurrencyCode.nullable().optional(),
};

export const CategoryCreate = z
  .object(categoryShape)
  .superRefine(bothOrNeither('limitAmount', 'limitCurrency', LIMIT_MESSAGE));
export type CategoryCreate = z.infer<typeof CategoryCreate>;

// A category never changes kind, so the patch is strict: a `kind` is a 400, not silently ignored.
export const CategoryPatch = z
  .strictObject({
    name: categoryShape.name,
    limitAmount: categoryShape.limitAmount,
    limitCurrency: categoryShape.limitCurrency,
    archived: z.boolean(),
  })
  .partial()
  .superRefine(givenTogether('limitAmount', 'limitCurrency', LIMIT_MESSAGE));
export type CategoryPatch = z.infer<typeof CategoryPatch>;

// Transactions, transfers and crypto moves

export const TransactionCreate = z
  .object({
    id: Uuid.optional(),
    accountId: Uuid,
    kind: z.enum(['expense', 'income']),
    amount: PositiveMoneyString,
    categoryId: Uuid,
    date: IsoDate,
    note: Note.optional(),
    originalAmount: PositiveMoneyString.optional(),
    originalCurrency: CurrencyCode.optional(),
  })
  .superRefine(bothOrNeither('originalAmount', 'originalCurrency', ORIGINAL_MESSAGE));
export type TransactionCreate = z.infer<typeof TransactionCreate>;

export const TransactionPatch = z
  .object({
    amount: PositiveMoneyString,
    categoryId: Uuid,
    date: IsoDate,
    note: Note,
    originalAmount: PositiveMoneyString.nullable(),
    originalCurrency: CurrencyCode.nullable(),
  })
  .partial()
  .superRefine(givenTogether('originalAmount', 'originalCurrency', ORIGINAL_MESSAGE));
export type TransactionPatch = z.infer<typeof TransactionPatch>;

export const TransferCreate = z
  .object({
    id: Uuid.optional(),
    fromAccountId: Uuid,
    toAccountId: Uuid,
    amountOut: PositiveMoneyString,
    amountIn: PositiveMoneyString,
    date: IsoDate,
    note: Note.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.toAccountId === value.fromAccountId) {
      ctx.addIssue({ code: 'custom', message: 'Pick a different account to move the money to.', path: ['toAccountId'] });
    }
  });
export type TransferCreate = z.infer<typeof TransferCreate>;

export const CryptoMoveCreate = z.object({
  id: Uuid.optional(),
  accountId: Uuid,
  direction: z.enum(['from_crypto', 'to_crypto']),
  amount: PositiveMoneyString,
  date: IsoDate,
  note: Note.optional(),
});
export type CryptoMoveCreate = z.infer<typeof CryptoMoveCreate>;

// Daily checklist and note

const DayItemText = z.string().trim().min(1).max(200);

export const DayItemCreate = z.object({ text: DayItemText });
export type DayItemCreate = z.infer<typeof DayItemCreate>;

export const DayItemPatch = z.object({ text: DayItemText, done: z.boolean(), on: IsoDate }).partial();
export type DayItemPatch = z.infer<typeof DayItemPatch>;

export const ReorderBody = z.object({ ids: z.array(Uuid) });
export type ReorderBody = z.infer<typeof ReorderBody>;

export const NoteBody = z.object({ body: z.string().max(5000) });
export type NoteBody = z.infer<typeof NoteBody>;

// Bills

const billShape = {
  name: z.string().trim().min(1).max(60),
  amount: PositiveMoneyString,
  currency: CurrencyCode,
  categoryId: Uuid,
  accountId: Uuid.nullable().optional(),
  cadence: z.enum(BILL_CADENCES),
  dueDay: z.int().min(1).max(31),
  dueMonth: z.int().min(1).max(12).nullable().optional(),
};

/** A bill's cadence with its due month: the pair the route checks on the merged bill of a patch. */
export const BillSchedule = z
  .object({ cadence: billShape.cadence, dueMonth: billShape.dueMonth })
  .superRefine(dueMonthMatchesCadence);

export const BillCreate = z.object(billShape).superRefine(dueMonthMatchesCadence);
export type BillCreate = z.infer<typeof BillCreate>;

/** The cadence rule applies when the patch sets `cadence`; the route checks the merged bill otherwise. */
export const BillPatch = z
  .object({ ...billShape, active: z.boolean() })
  .partial()
  .superRefine(dueMonthMatchesCadence);
export type BillPatch = z.infer<typeof BillPatch>;

export const BillPay = z.object({
  month: Month,
  accountId: Uuid,
  /** In the account's currency. Omitted: the bill amount converted on the payment date. */
  amount: PositiveMoneyString.optional(),
  date: IsoDate.optional(),
});
export type BillPay = z.infer<typeof BillPay>;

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

export const TransactionsQuery = z.object({
  month: Month.optional(),
  accountId: Uuid.optional(),
  categoryId: Uuid.optional(),
  kind: z.enum(TX_KINDS).optional(),
  currency: DisplayCurrencyCode.optional(),
});
export type TransactionsQuery = z.infer<typeof TransactionsQuery>;

export const BoardQuery = z.object({ currency: DisplayCurrencyCode });
export type BoardQuery = z.infer<typeof BoardQuery>;

export const SpendingQuery = z.object({
  currency: DisplayCurrencyCode,
  months: z.coerce.number().int().min(1).max(24).default(6),
});
export type SpendingQuery = z.infer<typeof SpendingQuery>;

export const NetworthQuery = z.object({
  currency: DisplayCurrencyCode,
  days: z.coerce.number().int().min(1).max(730).default(365),
});
export type NetworthQuery = z.infer<typeof NetworthQuery>;

export const ChecklistQuery = z.object({ month: Month });
export type ChecklistQuery = z.infer<typeof ChecklistQuery>;
