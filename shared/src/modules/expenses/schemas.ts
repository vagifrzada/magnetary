import { z } from 'zod';
import { CurrencyCode, DisplayCurrencyCode, IsoDate, Month, PositiveMoneyString, Uuid } from '../../schemas';
import { BILL_CADENCES } from './types';

/** dueMonth is required for yearly bills and must be absent for monthly ones. */
function dueMonthMatchesCadence(value: { cadence?: string; dueMonth?: number | null }, ctx: z.RefinementCtx) {
  if (value.cadence === 'yearly' && value.dueMonth == null) {
    ctx.addIssue({ code: 'custom', message: 'Pick the month it’s due.', path: ['dueMonth'] });
  }
  if (value.cadence === 'monthly' && value.dueMonth != null) {
    ctx.addIssue({ code: 'custom', message: 'A monthly bill has no due month.', path: ['dueMonth'] });
  }
}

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

export const SpendingQuery = z.object({
  currency: DisplayCurrencyCode,
  months: z.coerce.number().int().min(1).max(24).default(6),
});
export type SpendingQuery = z.infer<typeof SpendingQuery>;

export const ChecklistQuery = z.object({ month: Month });
export type ChecklistQuery = z.infer<typeof ChecklistQuery>;
