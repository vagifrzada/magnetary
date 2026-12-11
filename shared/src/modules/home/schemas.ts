import { z } from 'zod';
import { DisplayCurrencyCode } from '../../schemas';

export const HomeQuery = z.object({ currency: DisplayCurrencyCode });
export type HomeQuery = z.infer<typeof HomeQuery>;
