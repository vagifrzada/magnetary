import type { z } from 'zod';

/** A JSON Schema object, as providers take it for tool parameters and JSON answers. */
export type JsonSchema = Record<string, unknown>;

export type LlmPart = { type: 'text'; text: string } | { type: 'audio'; mimeType: string; base64: string };

/**
 * `meta` is opaque provider data that must go back with the call on the next turn (Gemini's thought signature); only
 * the adapter that made it reads it.
 */
export type LlmToolCall = { id: string; name: string; args: unknown; meta?: Record<string, unknown> };

/** An assistant turn's `meta` is opaque provider data for the whole turn (DeepSeek's reasoning), sent back likewise. */
export type LlmMessage =
  | { role: 'user'; parts: LlmPart[] }
  | { role: 'assistant'; text: string; toolCalls?: LlmToolCall[]; meta?: Record<string, unknown> }
  | { role: 'tool'; callId: string; name: string; result: unknown };

export type LlmUsage = { inputTokens: number; outputTokens: number };

/** What one model turn streams back, in no provider's format. */
export type LlmEvent =
  | { type: 'text'; delta: string }
  | { type: 'tool-calls'; calls: LlmToolCall[] }
  | { type: 'turn-meta'; meta: Record<string, unknown> }
  | { type: 'usage'; usage: LlmUsage };

export type LlmToolDefinition = { name: string; description: string; parameters: JsonSchema };

export type LlmTurnRequest = {
  system: string;
  messages: LlmMessage[];
  tools?: LlmToolDefinition[];
  /** `'none'`: the tools stay declared (the history refers to them) but the model must answer in words. */
  toolChoice?: 'none';
  /** Ask for one JSON object of this shape. */
  json?: JsonSchema;
  signal?: AbortSignal;
};

/** One model turn in a provider's format. Adapters only translate; they never loop or run tools. */
export interface LlmAdapter {
  turn(req: LlmTurnRequest): AsyncIterable<LlmEvent>;
}

/** A function the model may call during a chat; `run` gets arguments already checked against `parameters`. */
export type LlmTool = {
  name: string;
  description: string;
  parameters: z.ZodType;
  run(args: unknown): Promise<unknown>;
};

export type ChatRequest = {
  system: string;
  messages: LlmMessage[];
  tools?: LlmTool[];
  /** Model turns at most; the last one may not call a tool, so it answers in words. Default 8. */
  maxSteps?: number;
  signal?: AbortSignal;
};

export type ChatEvent =
  { type: 'text'; delta: string } | { type: 'tool'; name: string } | { type: 'usage'; usage: LlmUsage };

/** Called with each model turn's tokens as soon as the turn ends, so a call that fails later still counts. */
export type OnUsage = (usage: LlmUsage) => void | Promise<void>;

export type ExtractRequest<T> = {
  system: string;
  parts: LlmPart[];
  schema: z.ZodType<T>;
  signal?: AbortSignal;
  onUsage?: OnUsage;
};

export type WriteRequest = { system: string; parts: LlmPart[]; signal?: AbortSignal; onUsage?: OnUsage };

/** A provider refused or failed a request. The message is the provider's own, never the request or the key. */
export class LlmProviderError extends Error {
  constructor(
    readonly status: number | null,
    message: string,
  ) {
    super(message);
    this.name = 'LlmProviderError';
  }
}

/** What features get: the model behind the `LLM_*` keys, whichever provider that is. */
export interface Llm {
  readonly label: string;
  readonly audio: boolean;
  readonly monthlyTokens: number;
  /** The tool loop: streams text, runs the tools the model calls, stops after `maxSteps` model turns. */
  chat(req: ChatRequest): AsyncIterable<ChatEvent>;
  /** One JSON answer checked by `schema`; one retry with the reason, then 503 `llm_bad_answer`. */
  extract<T>(req: ExtractRequest<T>): Promise<{ value: T; usage: LlmUsage }>;
  /** One plain text answer. */
  write(req: WriteRequest): Promise<{ text: string; usage: LlmUsage }>;
}
