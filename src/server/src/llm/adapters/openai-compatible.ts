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

// The OpenAI chat-completions format, which DeepSeek, OpenAI, OpenRouter and many others speak.

type OpenAiMessage = Record<string, unknown>;

type OpenAiToolFragment = {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
  /** Gemini's OpenAI-format endpoint: `{ google: { thought_signature } }`, which must go back with the call. */
  extra_content?: Record<string, unknown>;
};

type OpenAiChunk = {
  error?: { message?: string; code?: unknown } | string;
  choices?: {
    delta?: {
      content?: string | null;
      /** DeepSeek's thinking, which must go back with the turn on every later request that carries tools. */
      reasoning_content?: string | null;
      tool_calls?: OpenAiToolFragment[];
    };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
};

type PartialCall = { id: string; name: string; args: string; extra?: Record<string, unknown> };

function contentPartOf(part: LlmPart): Record<string, unknown> {
  if (part.type === 'text') return { type: 'text', text: part.text };
  const format = part.mimeType.split('/')[1]?.split(';')[0] ?? 'wav';
  return { type: 'input_audio', input_audio: { data: part.base64, format: format === 'mpeg' ? 'mp3' : format } };
}

function messagesOf(req: LlmTurnRequest): OpenAiMessage[] {
  const messages: OpenAiMessage[] = [{ role: 'system', content: req.system }];
  for (const message of req.messages as LlmMessage[]) {
    if (message.role === 'user') {
      const onlyText = message.parts.every((part) => part.type === 'text');
      messages.push({
        role: 'user',
        content: onlyText
          ? message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('\n')
          : message.parts.map(contentPartOf),
      });
    } else if (message.role === 'assistant') {
      messages.push({
        role: 'assistant',
        content: message.text || null,
        ...(typeof message.meta?.reasoning_content === 'string'
          ? { reasoning_content: message.meta.reasoning_content }
          : {}),
        ...(message.toolCalls?.length
          ? {
              tool_calls: message.toolCalls.map((call) => ({
                id: call.id,
                type: 'function',
                function: { name: call.name, arguments: JSON.stringify(call.args ?? {}) },
                ...(call.meta?.extra_content ? { extra_content: call.meta.extra_content } : {}),
              })),
            }
          : {}),
      });
    } else {
      messages.push({ role: 'tool', tool_call_id: message.callId, content: JSON.stringify(message.result ?? null) });
    }
  }
  return messages;
}

function bodyOf(config: LlmConfig, req: LlmTurnRequest): Record<string, unknown> {
  return {
    model: config.model,
    stream: true,
    stream_options: { include_usage: true },
    messages: messagesOf(req),
    ...(req.tools?.length
      ? {
          tools: req.tools.map((tool) => ({
            type: 'function',
            function: { name: tool.name, description: tool.description, parameters: tool.parameters },
          })),
        }
      : {}),
    ...(req.tools?.length && req.toolChoice === 'none' ? { tool_choice: 'none' } : {}),
    // The schema itself is already in the prompt; not every provider takes `json_schema`.
    ...(req.json ? { response_format: { type: 'json_object' } } : {}),
  };
}

/** The provider's own error message, at most 300 characters; never the request or the key. */
async function errorOf(response: Response): Promise<LlmProviderError> {
  const text = await response.text().catch(() => '');
  let message = text;
  try {
    const parsed = JSON.parse(text) as { error?: { message?: unknown } | string };
    if (typeof parsed.error === 'string') message = parsed.error;
    else if (typeof parsed.error?.message === 'string') message = parsed.error.message;
  } catch {
    // Not JSON: keep the text.
  }
  return new LlmProviderError(response.status, message.slice(0, 300) || response.statusText);
}

function argsOf(raw: string): unknown {
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function openAiCompatibleAdapter(config: LlmConfig, fetchImpl: typeof fetch): LlmAdapter {
  const url = `${config.baseUrl}/chat/completions`;
  return {
    async *turn(req): AsyncIterable<LlmEvent> {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
        body: JSON.stringify(bodyOf(config, req)),
        signal: req.signal,
      });
      if (!response.ok) throw await errorOf(response);
      if (!response.body) throw new LlmProviderError(response.status, 'Empty response.');

      // In arrival order. A fragment names its call by `index`; one without (Gemini's endpoint sends each call whole)
      // is a new call when it has an id no call has yet, else the rest of the last one.
      const partial: PartialCall[] = [];
      const byIndex = new Map<number, PartialCall>();
      let reasoning = '';
      let usage: LlmUsage | null = null;
      for await (const data of sseData(response.body)) {
        if (data.trim() === '[DONE]') break;
        let chunk: OpenAiChunk;
        try {
          chunk = JSON.parse(data) as OpenAiChunk;
        } catch {
          throw new LlmProviderError(response.status, 'Unreadable stream event.');
        }
        if (chunk.error) {
          // An error sent inside a 200 stream (OpenRouter does this when the model fails midway).
          const message = typeof chunk.error === 'string' ? chunk.error : (chunk.error.message ?? 'Stream error.');
          throw new LlmProviderError(response.status, message.slice(0, 300));
        }
        const delta = chunk.choices?.[0]?.delta;
        if (typeof delta?.content === 'string' && delta.content) yield { type: 'text', delta: delta.content };
        if (typeof delta?.reasoning_content === 'string') reasoning += delta.reasoning_content;
        for (const fragment of delta?.tool_calls ?? []) {
          let call =
            fragment.index !== undefined
              ? byIndex.get(fragment.index)
              : fragment.id
                ? partial.find((candidate) => candidate.id === fragment.id)
                : partial.at(-1);
          if (!call) {
            call = { id: '', name: '', args: '' };
            partial.push(call);
            if (fragment.index !== undefined) byIndex.set(fragment.index, call);
          }
          if (fragment.id) call.id = fragment.id;
          if (fragment.function?.name) call.name = fragment.function.name;
          if (fragment.function?.arguments) call.args += fragment.function.arguments;
          if (fragment.extra_content) call.extra = fragment.extra_content;
        }
        if (chunk.usage) {
          usage = { inputTokens: chunk.usage.prompt_tokens ?? 0, outputTokens: chunk.usage.completion_tokens ?? 0 };
        }
      }
      const calls: LlmToolCall[] = partial
        .filter((call) => call.name)
        .map((call, index) => ({
          id: call.id || `call_${index + 1}`,
          name: call.name,
          args: argsOf(call.args),
          ...(call.extra ? { meta: { extra_content: call.extra } } : {}),
        }));
      if (reasoning) yield { type: 'turn-meta', meta: { reasoning_content: reasoning } };
      if (calls.length > 0) yield { type: 'tool-calls', calls };
      if (usage) yield { type: 'usage', usage };
    },
  };
}
