import { z } from 'zod';
import { CURRENCIES, DISPLAY_CURRENCIES } from './money';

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

// Query strings

export const BoardQuery = z.object({ currency: DisplayCurrencyCode });
export type BoardQuery = z.infer<typeof BoardQuery>;
