import { z } from 'zod';
import type { ChatEvent, ChatRequest, JsonSchema, LlmAdapter, LlmMessage, LlmToolCall } from './types';

const DEFAULT_MAX_STEPS = 8;

/** A zod schema as the JSON Schema providers take, without the `$schema` key some of them refuse. */
export function jsonSchemaOf(schema: z.ZodType): JsonSchema {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema) as JsonSchema;
  return rest;
}

/**
 * The tool loop: one model turn after another, streaming the text, running every tool the model calls and handing the
 * results back, until a turn calls no tool or `maxSteps` turns have run (on the last the tools stay declared but may not
 * be called, so the model must answer in words). A tool's failure goes back to the model as its result; it never ends the chat.
 */
export async function* runChat(adapter: LlmAdapter, req: ChatRequest): AsyncIterable<ChatEvent> {
  const tools = req.tools ?? [];
  const definitions = tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: jsonSchemaOf(tool.parameters),
  }));
  const maxSteps = Math.max(1, req.maxSteps ?? DEFAULT_MAX_STEPS);
  const messages: LlmMessage[] = [...req.messages];

  for (let step = 1; step <= maxSteps; step++) {
    const offerTools = definitions.length > 0 && step < maxSteps;
    let text = '';
    let meta: Record<string, unknown> | undefined;
    const calls: LlmToolCall[] = [];
    for await (const event of adapter.turn({
      system: req.system,
      messages,
      tools: definitions.length > 0 ? definitions : undefined,
      toolChoice: definitions.length > 0 && !offerTools ? 'none' : undefined,
      signal: req.signal,
    })) {
      if (event.type === 'text') {
        text += event.delta;
        yield event;
      } else if (event.type === 'usage') {
        yield event;
      } else if (event.type === 'turn-meta') {
        meta = { ...meta, ...event.meta };
      } else {
        calls.push(...event.calls);
      }
    }
    if (calls.length === 0 || !offerTools) return;

    messages.push({ role: 'assistant', text, toolCalls: calls, ...(meta ? { meta } : {}) });
    for (const call of calls) {
      yield { type: 'tool', name: call.name };
      messages.push({ role: 'tool', callId: call.id, name: call.name, result: await runTool(req, call) });
    }
  }
}

async function runTool(req: ChatRequest, call: LlmToolCall): Promise<unknown> {
  const tool = req.tools?.find((candidate) => candidate.name === call.name);
  if (!tool) return { error: 'Unknown tool.' };
  const args = tool.parameters.safeParse(call.args ?? {});
  if (!args.success) return { error: `Invalid arguments: ${z.prettifyError(args.error)}` };
  try {
    return await tool.run(args.data);
  } catch (error) {
    console.error(`[llm] tool ${call.name} failed:`, error);
    return { error: 'The tool failed.' };
  }
}
