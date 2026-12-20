import { z } from 'zod';
import {
  CurrencyCode,
  DisplayCurrencyCode,
  IsoDate,
  MoneyString,
  Month,
  PositiveMoneyString,
  Uuid,
} from '../../schemas';
import { MANUAL_ACCOUNT_TYPES, TX_KINDS } from './types';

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

// Accounts

const AccountName = z.string().trim().min(1).max(60);

export const AccountCreate = z.object({
  name: AccountName,
  type: z.enum(MANUAL_ACCOUNT_TYPES),
  currency: CurrencyCode,
  openingBalance: MoneyString,
});
export type AccountCreate = z.infer<typeof AccountCreate>;

/** A currency change keeps every amount's number and only relabels it, for an account opened in the wrong currency. */
export const AccountPatch = z
  .object({ name: AccountName, type: z.enum(MANUAL_ACCOUNT_TYPES), currency: CurrencyCode, archived: z.boolean() })
  .partial();
export type AccountPatch = z.infer<typeof AccountPatch>;

export const SetBalance = z.object({ balance: MoneyString, date: IsoDate });
export type SetBalance = z.infer<typeof SetBalance>;

// Categories

const categoryShape = {
  name: z.string().trim().min(1).max(40),
  kind: z.enum(['expense', 'income', 'both']),
  limitAmount: PositiveMoneyString.nullable().optional(),
  limitCurrency: DisplayCurrencyCode.nullable().optional(),
};

export const CategoryCreate = z
  .object({ id: Uuid.optional(), ...categoryShape })
  .superRefine(bothOrNeither('limitAmount', 'limitCurrency', LIMIT_MESSAGE));
export type CategoryCreate = z.infer<typeof CategoryCreate>;

// A category may change kind (409 `kind_in_use` while rows of the kind it drops still use it). The patch is strict.
export const CategoryPatch = z
  .strictObject({
    name: categoryShape.name,
    kind: categoryShape.kind,
    limitAmount: categoryShape.limitAmount,
    limitCurrency: categoryShape.limitCurrency,
    archived: z.boolean(),
  })
  .partial()
  .superRefine(givenTogether('limitAmount', 'limitCurrency', LIMIT_MESSAGE));
export type CategoryPatch = z.infer<typeof CategoryPatch>;

// Transactions, transfers and crypto moves

/** Where a deleted category's transactions and bills move; needed only while something still uses it. */
export const CategoryDeleteQuery = z.object({ moveTo: Uuid.optional() });
export type CategoryDeleteQuery = z.infer<typeof CategoryDeleteQuery>;

/** The most categories one expense or income can carry besides its main one. */
export const MAX_EXTRA_CATEGORIES = 10;

/**
 * More categories on an expense or income: the amount counts only in its own `categoryId`, never in these (spending,
 * limits and charts ignore them). Each is a category of the row's kind; repeats and the main one are dropped.
 */
const ExtraCategoryIds = z.array(Uuid).max(MAX_EXTRA_CATEGORIES);

/** The most tags one expense or income can carry. */
export const MAX_TAGS = 10;

/** Tags: the user's own labels (not categories), any number of rows each. Repeats are dropped. */
const TagIds = z.array(Uuid).max(MAX_TAGS);

/** A tag's name: what is shown after its #, so a leading # typed by habit is dropped. */
export const TagName = z
  .string()
  .trim()
  .transform((name) => name.replace(/^#+/, '').trim())
  .pipe(z.string().min(1).max(40));

export const TagCreate = z.object({ id: Uuid.optional(), name: TagName });
export type TagCreate = z.infer<typeof TagCreate>;

export const TagPatch = z.object({ name: TagName });
export type TagPatch = z.infer<typeof TagPatch>;

export const TransactionCreate = z
  .object({
    id: Uuid.optional(),
    accountId: Uuid,
    kind: z.enum(['expense', 'income']),
    amount: PositiveMoneyString,
    categoryId: Uuid,
    extraCategoryIds: ExtraCategoryIds.optional(),
    tagIds: TagIds.optional(),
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
    extraCategoryIds: ExtraCategoryIds,
    tagIds: TagIds,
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
      ctx.addIssue({
        code: 'custom',
        message: 'Pick a different account to move the money to.',
        path: ['toAccountId'],
      });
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

// Query strings

export const TransactionsQuery = z.object({
  month: Month.optional(),
  accountId: Uuid.optional(),
  /** Finds rows with this as their main category or one of their extra ones. */
  categoryId: Uuid.optional(),
  tagId: Uuid.optional(),
  kind: z.enum(TX_KINDS).optional(),
  currency: DisplayCurrencyCode.optional(),
});
export type TransactionsQuery = z.infer<typeof TransactionsQuery>;

export const NetworthQuery = z.object({
  currency: DisplayCurrencyCode,
  days: z.coerce.number().int().min(1).max(730).default(365),
});
export type NetworthQuery = z.infer<typeof NetworthQuery>;
