import { z } from 'zod';
import { HttpError } from '../errors';
import { jsonSchemaOf } from './loop';
import type { ExtractRequest, LlmAdapter, LlmMessage, LlmTurnRequest, LlmUsage, WriteRequest } from './types';

/** One turn, its text joined and its usage summed. */
async function oneTurn(adapter: LlmAdapter, req: LlmTurnRequest): Promise<{ text: string; usage: LlmUsage }> {
  let text = '';
  const usage: LlmUsage = { inputTokens: 0, outputTokens: 0 };
  for await (const event of adapter.turn(req)) {
    if (event.type === 'text') text += event.delta;
    else if (event.type === 'usage') {
      usage.inputTokens += event.usage.inputTokens;
      usage.outputTokens += event.usage.outputTokens;
    }
  }
  return { text, usage };
}

/** The JSON inside an answer, without a Markdown code fence some models put around it. */
function unfenced(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
  return fenced ? fenced[1]!.trim() : trimmed;
}

/** The parsed value, or why it isn't one. */
function check<T>(text: string, schema: z.ZodType<T>): { ok: true; value: T } | { ok: false; reason: string } {
  let json: unknown;
  try {
    json = JSON.parse(unfenced(text));
  } catch {
    return { ok: false, reason: 'not JSON' };
  }
  const parsed = schema.safeParse(json);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, reason: z.prettifyError(parsed.error) };
}

/**
 * One JSON answer: the schema goes into the prompt and, where the provider has one, its JSON mode; zod has the final
 * word. An answer that fails gets one retry with the reason; a second failure is 503 `llm_bad_answer`.
 */
export async function runExtract<T>(
  adapter: LlmAdapter,
  req: ExtractRequest<T>,
): Promise<{ value: T; usage: LlmUsage }> {
  const schema = jsonSchemaOf(req.schema);
  const system = `${req.system}\n\nAnswer with one JSON object and nothing else. It must match this JSON Schema:\n${JSON.stringify(schema)}`;
  const messages: LlmMessage[] = [{ role: 'user', parts: req.parts }];
  const usage: LlmUsage = { inputTokens: 0, outputTokens: 0 };

  for (let attempt = 1; attempt <= 2; attempt++) {
    const answer = await oneTurn(adapter, { system, messages, json: schema, signal: req.signal });
    await req.onUsage?.(answer.usage);
    usage.inputTokens += answer.usage.inputTokens;
    usage.outputTokens += answer.usage.outputTokens;
    // An empty answer (a safety block, or only thinking) is asked again as it was: an empty model turn is refused.
    if (!answer.text.trim()) continue;
    const result = check(answer.text, req.schema);
    if (result.ok) return { value: result.value, usage };
    messages.push(
      { role: 'assistant', text: answer.text },
      {
        role: 'user',
        parts: [
          {
            type: 'text',
            text: `That answer was not valid (${result.reason}). Answer again with only the JSON object.`,
          },
        ],
      },
    );
  }
  throw new HttpError(503, 'llm_bad_answer');
}

/** One plain text answer, trimmed. */
export async function runWrite(adapter: LlmAdapter, req: WriteRequest): Promise<{ text: string; usage: LlmUsage }> {
  const answer = await oneTurn(adapter, {
    system: req.system,
    messages: [{ role: 'user', parts: req.parts }],
    signal: req.signal,
  });
  await req.onUsage?.(answer.usage);
  return { text: answer.text.trim(), usage: answer.usage };
}
