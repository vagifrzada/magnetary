import { z } from 'zod';
import { CurrencyCode, DisplayCurrencyCode, IsoDate, Month, PositiveMoneyString, Uuid } from '../../schemas';
import { MonthSchedule } from '../../schedules';

export const BillName = z.string().trim().min(1).max(60);

export const BillCreate = z.strictObject({
  id: Uuid.optional(),
  name: BillName,
  amount: PositiveMoneyString,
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
  amount: PositiveMoneyString,
  currency: CurrencyCode,
  categoryId: Uuid,
  accountId: Uuid.nullable().optional(),
  dueDate: IsoDate,
});
export type OneOffBillCreate = z.infer<typeof OneOffBillCreate>;

export const BillPatch = z
  .strictObject({
    name: BillName,
    amount: PositiveMoneyString,
    currency: CurrencyCode,
    categoryId: Uuid,
    accountId: Uuid.nullable(),
    schedule: MonthSchedule,
    on: z.boolean(),
    archived: z.boolean(),
  })
  .partial();
export type BillPatch = z.infer<typeof BillPatch>;

export const BillsQuery = z.object({ all: z.literal('1').optional() });
export type BillsQuery = z.infer<typeof BillsQuery>;

export const BillPay = z.strictObject({
  accountId: Uuid,
  /** In the account's currency. Omitted: the row's amount converted on the payment date. */
  amount: PositiveMoneyString.optional(),
  date: IsoDate.optional(),
});
export type BillPay = z.infer<typeof BillPay>;

/** @deprecated The body of `POST /bills/:id/pay`, which pays one month of a bill; pay a month's row instead. */
export const BillMonthPay = z.strictObject({ month: Month, ...BillPay.shape });
export type BillMonthPay = z.infer<typeof BillMonthPay>;

export const SpendingQuery = z.object({
  currency: DisplayCurrencyCode,
  months: z.coerce.number().int().min(1).max(24).default(6),
});
export type SpendingQuery = z.infer<typeof SpendingQuery>;

export const AnalyticsQuery = z.object({ month: Month, currency: DisplayCurrencyCode });
export type AnalyticsQuery = z.infer<typeof AnalyticsQuery>;

/** @deprecated Used by the `/bills/checklist` and `/bills/:id/pay` routes only. */
export const ChecklistQuery = z.object({ month: Month });
export type ChecklistQuery = z.infer<typeof ChecklistQuery>;
