/** The process environment, as the wrapper reads it (its own type: the wrapper imports nothing from the modules). */
export type LlmEnv = Readonly<Record<string, string | undefined>>;

export type LlmProviderId = 'gemini' | 'openai-compatible';

/** Everything the wrapper needs to reach one model, read from the `LLM_*` keys. */
export type LlmConfig = {
  provider: LlmProviderId;
  /** The provider's own model id. */
  model: string;
  /** Never printed or logged. */
  apiKey: string;
  /** Without a trailing slash. */
  baseUrl: string;
  /** Whether the model takes audio; off hides every mic. */
  audio: boolean;
  /** Each person's limit per month, input plus output tokens. */
  monthlyTokens: number;
  /** Names the provider on the Settings page ("Google Gemini", or the base URL's host). */
  label: string;
};

const PROVIDERS: readonly LlmProviderId[] = ['gemini', 'openai-compatible'];
const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_MONTHLY_TOKENS = 2_000_000;

function required(env: LlmEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required when LLM_PROVIDER is set.`);
  return value;
}

function baseUrlOf(env: LlmEnv, provider: LlmProviderId): string {
  const raw = env.LLM_BASE_URL?.trim();
  if (!raw) {
    if (provider === 'gemini') return GEMINI_BASE_URL;
    throw new Error('LLM_BASE_URL is required when LLM_PROVIDER is openai-compatible.');
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('LLM_BASE_URL must be an http or https URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    throw new Error('LLM_BASE_URL must be an http or https URL.');
  return raw.replace(/\/+$/, '');
}

function audioOf(env: LlmEnv, provider: LlmProviderId): boolean {
  const raw = env.LLM_AUDIO?.trim();
  if (!raw) return provider === 'gemini';
  if (raw === 'on') return true;
  if (raw === 'off') return false;
  throw new Error('LLM_AUDIO must be on, off or empty.');
}

function monthlyTokensOf(env: LlmEnv): number {
  const raw = env.LLM_MONTHLY_TOKENS?.trim();
  if (!raw) return DEFAULT_MONTHLY_TOKENS;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0)
    throw new Error('LLM_MONTHLY_TOKENS must be a positive whole number.');
  return value;
}

/**
 * The model the app talks to, or null when `LLM_PROVIDER` is not set (every assistant feature is hidden then). Throws
 * on a bad value, naming the key, so a typo stops the server at boot instead of failing later.
 */
export function llmConfig(env: LlmEnv): LlmConfig | null {
  const raw = env.LLM_PROVIDER?.trim();
  if (!raw) return null;
  if (!PROVIDERS.includes(raw as LlmProviderId)) throw new Error('LLM_PROVIDER must be gemini or openai-compatible.');
  const provider = raw as LlmProviderId;
  const model = required(env, 'LLM_MODEL');
  const apiKey = required(env, 'LLM_API_KEY');
  const baseUrl = baseUrlOf(env, provider);
  return {
    provider,
    model,
    apiKey,
    baseUrl,
    audio: audioOf(env, provider),
    monthlyTokens: monthlyTokensOf(env),
    label: provider === 'gemini' ? 'Google Gemini' : new URL(baseUrl).host,
  };
}
