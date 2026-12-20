import { bigint, integer, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';
import { ownerId } from '../../db/columns';

/** Each person's assistant use per month (`YYYY-MM` in their own time zone), checked against `LLM_MONTHLY_TOKENS`. */
export const llmUsage = pgTable(
  'llm_usage',
  {
    userId: ownerId(),
    month: text('month').notNull(),
    inputTokens: bigint('input_tokens', { mode: 'number' }).notNull().default(0),
    outputTokens: bigint('output_tokens', { mode: 'number' }).notNull().default(0),
    requests: integer('requests').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.month] })],
);
