// The only door into the LLM wrapper. Everything provider-specific stays in this folder: features get an `Llm` and
// never learn which provider answers (`src/server/test/modules.test.ts` fails on any import past this file and types).
import { HttpError } from '../errors';
import { geminiAdapter } from './adapters/gemini';
import { openAiCompatibleAdapter } from './adapters/openai-compatible';
import { llmConfig, type LlmConfig, type LlmEnv } from './config';
import { runExtract, runWrite } from './extract';
import { runChat } from './loop';
import type { ChatEvent, ExtractRequest, Llm, LlmAdapter, LlmMessage, LlmPart, WriteRequest } from './types';

export type {
  ChatEvent,
  ChatRequest,
  ExtractRequest,
  Llm,
  LlmMessage,
  LlmPart,
  LlmTool,
  LlmUsage,
  OnUsage,
  WriteRequest,
} from './types';
export type { LlmEnv } from './config';

const CHAT_TIMEOUT_MS = 60_000;
const ONE_ANSWER_TIMEOUT_MS = 30_000;

function adapterFor(config: LlmConfig, fetchImpl: typeof fetch): LlmAdapter {
  return config.provider === 'gemini' ? geminiAdapter(config, fetchImpl) : openAiCompatibleAdapter(config, fetchImpl);
}

function signalOf(given: AbortSignal | undefined, ms: number): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return given ? AbortSignal.any([given, timeout]) : timeout;
}

/**
 * An `HttpError` passes through; anything else is logged (status and the provider's message only) and becomes 503. A
 * refused key logs its status alone, since some providers quote part of the key in that message (`sk-…abcd`).
 */
function unavailable(config: LlmConfig, error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  const status = (error as { status?: unknown }).status;
  const raw = error instanceof Error ? error.message : String(error);
  const message = status === 401 || status === 403 ? 'the key was refused' : raw.split(config.apiKey).join('[key]');
  console.error(`[llm] ${config.provider} failed: ${typeof status === 'number' ? `${status} ` : ''}${message}`);
  return new HttpError(503, 'llm_unavailable');
}

/**
 * The model behind the `LLM_*` keys, or null when `LLM_PROVIDER` is not set. Throws on a bad key (at boot, from
 * `src/index.ts`). Every call is cut off after its timeout, and any provider failure becomes 503 `llm_unavailable`.
 */
export function createLlm(env: LlmEnv, fetchImpl: typeof fetch): Llm | null {
  const config = llmConfig(env);
  if (!config) return null;
  const adapter = adapterFor(config, fetchImpl);

  const checkAudio = (parts: LlmPart[]) => {
    if (!config.audio && parts.some((part) => part.type === 'audio')) throw new HttpError(400, 'llm_audio_unsupported');
  };
  const checkMessages = (messages: LlmMessage[]) => {
    for (const message of messages) if (message.role === 'user') checkAudio(message.parts);
  };

  return {
    label: config.label,
    audio: config.audio,
    monthlyTokens: config.monthlyTokens,

    async *chat(req): AsyncIterable<ChatEvent> {
      checkMessages(req.messages);
      try {
        yield* runChat(adapter, { ...req, signal: signalOf(req.signal, CHAT_TIMEOUT_MS) });
      } catch (error) {
        throw unavailable(config, error);
      }
    },

    async extract<T>(req: ExtractRequest<T>) {
      checkAudio(req.parts);
      try {
        return await runExtract(adapter, { ...req, signal: signalOf(req.signal, ONE_ANSWER_TIMEOUT_MS) });
      } catch (error) {
        throw unavailable(config, error);
      }
    },

    async write(req: WriteRequest) {
      checkAudio(req.parts);
      try {
        return await runWrite(adapter, { ...req, signal: signalOf(req.signal, ONE_ANSWER_TIMEOUT_MS) });
      } catch (error) {
        throw unavailable(config, error);
      }
    },
  };
}
