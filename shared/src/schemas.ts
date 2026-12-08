import { z } from 'zod';

export const MoneyString = z.string().regex(/^-?\d+(\.\d{1,2})?$/, 'Use a number with up to 2 decimals.');
export const PositiveMoneyString = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Use a positive number with up to 2 decimals.')
  .refine((value) => /[1-9]/.test(value), 'Must be more than zero.');
export const IsoDate = z.iso.date();
export const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM.');
