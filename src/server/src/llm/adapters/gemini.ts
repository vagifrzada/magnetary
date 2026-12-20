import type { LlmConfig } from '../config';
import { sseData } from '../sse';
import {
  LlmProviderError,
  type LlmAdapter,
  type LlmEvent,
  type LlmMessage,
  type LlmPart,
  type LlmToolCall,
  type LlmTurnRequest,
  type LlmUsage,
} from '../types';

// Gemini's native REST API (generateContent, streamed as server-sent events).

type GeminiPart = Record<string, unknown>;

/** The id given to a call Gemini sent without one; such a call's response goes back without an id. */
const LOCAL_ID = 'local:';
type GeminiContent = { role: 'user' | 'model'; parts: GeminiPart[] };

type GeminiChunk = {
  error?: { code?: number; message?: string };
  candidates?: { content?: { parts?: GeminiPart[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};

function partOf(part: LlmPart): GeminiPart {
  return part.type === 'text' ? { text: part.text } : { inlineData: { mimeType: part.mimeType, data: part.base64 } };
}

/** A function response must be an object; anything else is wrapped. */
function responseOf(result: unknown): Record<string, unknown> {
  return typeof result === 'object' && result !== null && !Array.isArray(result)
    ? (result as Record<string, unknown>)
    : { result };
}

/** Our messages as Gemini's `contents`; consecutive tool results become one user turn of function responses. */
function contentsOf(messages: LlmMessage[]): GeminiContent[] {
  const contents: GeminiContent[] = [];
  for (const message of messages) {
    if (message.role === 'user') {
      contents.push({ role: 'user', parts: message.parts.map(partOf) });
    } else if (message.role === 'assistant') {
      const parts: GeminiPart[] = message.text ? [{ text: message.text }] : [];
      for (const call of message.toolCalls ?? []) {
        parts.push({
          functionCall: { name: call.name, args: call.args ?? {}, ...(call.meta?.id ? { id: call.meta.id } : {}) },
          ...(call.meta?.thoughtSignature ? { thoughtSignature: call.meta.thoughtSignature } : {}),
        });
      }
      contents.push({ role: 'model', parts });
    } else {
      const part: GeminiPart = {
        functionResponse: {
          name: message.name,
          response: responseOf(message.result),
          ...(message.callId.startsWith(LOCAL_ID) ? {} : { id: message.callId }),
        },
      };
      const last = contents.at(-1);
      if (last?.role === 'user' && last.parts.every((p) => 'functionResponse' in p)) last.parts.push(part);
      else contents.push({ role: 'user', parts: [part] });
    }
  }
  return contents;
}

function bodyOf(config: LlmConfig, req: LlmTurnRequest): Record<string, unknown> {
  return {
    systemInstruction: { parts: [{ text: req.system }] },
    contents: contentsOf(req.messages),
    ...(req.tools?.length
      ? {
          tools: [
            {
              functionDeclarations: req.tools.map((tool) => ({
                name: tool.name,
                description: tool.description,
                parametersJsonSchema: tool.parameters,
              })),
            },
          ],
        }
      : {}),
    ...(req.tools?.length && req.toolChoice === 'none'
      ? { toolConfig: { functionCallingConfig: { mode: 'NONE' } } }
      : {}),
    ...(req.json ? { generationConfig: { responseMimeType: 'application/json', responseJsonSchema: req.json } } : {}),
  };
}

/** The provider's own error message, at most 300 characters; never the request or the key. */
async function errorOf(response: Response): Promise<LlmProviderError> {
  const text = await response.text().catch(() => '');
  let message = text;
  try {
    const parsed = JSON.parse(text) as { error?: { message?: unknown } };
    if (typeof parsed.error?.message === 'string') message = parsed.error.message;
  } catch {
    // Not JSON: keep the text.
  }
  return new LlmProviderError(response.status, message.slice(0, 300) || response.statusText);
}

export function geminiAdapter(config: LlmConfig, fetchImpl: typeof fetch): LlmAdapter {
  const url = `${config.baseUrl}/models/${encodeURIComponent(config.model)}:streamGenerateContent?alt=sse`;
  return {
    async *turn(req): AsyncIterable<LlmEvent> {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': config.apiKey },
        body: JSON.stringify(bodyOf(config, req)),
        signal: req.signal,
      });
      if (!response.ok) throw await errorOf(response);
      if (!response.body) throw new LlmProviderError(response.status, 'Empty response.');

      const calls: LlmToolCall[] = [];
      let usage: LlmUsage | null = null;
      for await (const data of sseData(response.body)) {
        let chunk: GeminiChunk;
        try {
          chunk = JSON.parse(data) as GeminiChunk;
        } catch {
          throw new LlmProviderError(response.status, 'Unreadable stream event.');
        }
        if (chunk.error) {
          throw new LlmProviderError(
            chunk.error.code ?? response.status,
            (chunk.error.message ?? 'Stream error.').slice(0, 300),
          );
        }
        for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
          if (typeof part.text === 'string' && part.text && part.thought !== true) {
            yield { type: 'text', delta: part.text };
          }
          const call = part.functionCall as { name?: unknown; args?: unknown; id?: unknown } | undefined;
          if (call && typeof call.name === 'string') {
            const meta: Record<string, unknown> = {};
            if (typeof call.id === 'string') meta.id = call.id;
            if (typeof part.thoughtSignature === 'string') meta.thoughtSignature = part.thoughtSignature;
            calls.push({
              id: typeof call.id === 'string' ? call.id : `${LOCAL_ID}${calls.length + 1}`,
              name: call.name,
              args: call.args ?? {},
              meta,
            });
          }
        }
        const metadata = chunk.usageMetadata;
        if (metadata) {
          usage = {
            inputTokens: metadata.promptTokenCount ?? 0,
            outputTokens: (metadata.candidatesTokenCount ?? 0) + (metadata.thoughtsTokenCount ?? 0),
          };
        }
      }
      if (calls.length > 0) yield { type: 'tool-calls', calls };
      if (usage) yield { type: 'usage', usage };
    },
  };
}
