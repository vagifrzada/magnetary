import { z } from 'zod';
import type { Currency } from '../../money';

/** `POST /api/money/drafts`: one sentence about an expense or income, for the assistant to turn into a draft. */
export const DraftRequest = z.strictObject({
  kind: z.enum(['expense', 'income']),
  text: z.string().trim().min(1).max(500),
});
export type DraftRequest = z.infer<typeof DraftRequest>;

/**
 * What the assistant understood, for Add expense or Add income to fill in: every field null (or empty) that the
 * sentence didn't give. Ids are always the person's own, of the sheet's kind. Nothing is saved until the person saves.
 */
export type DraftView = {
  /** What was heard from a recording; null for typed text. */
  heard: string | null;
  /** A positive decimal string ('12.50'). */
  amount: string | null;
  /** The currency the sentence named, when it named one. */
  currency: Currency | null;
  accountId: string | null;
  categoryId: string | null;
  extraCategoryIds: string[];
  tagIds: string[];
  /** YYYY-MM-DD. */
  date: string | null;
  note: string | null;
};
