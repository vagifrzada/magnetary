import { z } from 'zod';
import { CurrencyCode, DisplayCurrencyCode, IsoDate, Month, PositiveMoneyString, Uuid } from '../../schemas';
import { MonthSchedule } from '../../schedules';

export const BillName = z.string().trim().min(1).max(60);

/** Null or left out: the amount changes from month to month and is typed when the bill is paid. */
const BillAmount = PositiveMoneyString.nullable();

export const BillCreate = z.strictObject({
  id: Uuid.optional(),
  name: BillName,
  amount: BillAmount.optional(),
  currency: CurrencyCode,
  categoryId: Uuid,
  accountId: Uuid.nullable().optional(),
  schedule: MonthSchedule,
});
export type BillCreate = z.infer<typeof BillCreate>;

/** A bill for one month only; its due date must fall in the month of the path. */
export const OneOffBillCreate = z.strictObject({
  id: Uuid.optional(),
  name: BillName,
  amount: BillAmount.optional(),
  currency: CurrencyCode,
  categoryId: Uuid,
  accountId: Uuid.nullable().optional(),
  dueDate: IsoDate,
});
export type OneOffBillCreate = z.infer<typeof OneOffBillCreate>;

export const BillPatch = z
  .strictObject({
    name: BillName,
    amount: BillAmount,
    currency: CurrencyCode,
    categoryId: Uuid,
    accountId: Uuid.nullable(),
    schedule: MonthSchedule,
    on: z.boolean(),
    archived: z.boolean(),
  })
  .partial();
export type BillPatch = z.infer<typeof BillPatch>;

/** `currency` adds each bill's `displayMinor`. */
export const BillsQuery = z.object({ all: z.literal('1').optional(), currency: DisplayCurrencyCode.optional() });
export type BillsQuery = z.infer<typeof BillsQuery>;

export const BillPay = z.strictObject({
  accountId: Uuid,
  /** In the account's currency. Omitted: the row's amount converted on the payment date; required when it has none. */
  amount: PositiveMoneyString.optional(),
  date: IsoDate.optional(),
});
export type BillPay = z.infer<typeof BillPay>;

export const AnalyticsQuery = z.object({ month: Month, currency: DisplayCurrencyCode });
export type AnalyticsQuery = z.infer<typeof AnalyticsQuery>;
