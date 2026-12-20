import { and, eq, sql } from 'drizzle-orm';
import type { LlmUsage } from '../../llm';
import { mine, type Scope } from '../scope';
import { llmUsage } from './schema';

/** The person's month, in their own time zone. */
const monthOf = (scope: Scope) => scope.clock.today().slice(0, 7);

/** Input plus output tokens the person used this month; 0 before their first call. */
export async function monthTokens(scope: Scope): Promise<number> {
  const [row] = await scope.db
    .select({ input: llmUsage.inputTokens, output: llmUsage.outputTokens })
    .from(llmUsage)
    .where(and(mine(llmUsage, scope), eq(llmUsage.month, monthOf(scope))));
  return row ? row.input + row.output : 0;
}

/** Adds one call's tokens to the person's month. */
export async function addUsage(scope: Scope, usage: LlmUsage): Promise<void> {
  await scope.db
    .insert(llmUsage)
    .values({
      userId: scope.userId,
      month: monthOf(scope),
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      requests: 1,
    })
    .onConflictDoUpdate({
      target: [llmUsage.userId, llmUsage.month],
      set: {
        inputTokens: sql`${llmUsage.inputTokens} + ${usage.inputTokens}`,
        outputTokens: sql`${llmUsage.outputTokens} + ${usage.outputTokens}`,
        requests: sql`${llmUsage.requests} + 1`,
      },
    });
}
