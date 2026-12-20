/** `GET /api/llm/status`: the assistant as the Settings page shows it. */
export type LlmStatus = {
  /** The server has a model (`LLM_PROVIDER`). */
  available: boolean;
  /** The person's own switch. */
  enabled: boolean;
  /** The model hears audio. */
  audio: boolean;
  /** Who the data goes to ("Google Gemini", or the base URL's host); null without a model. */
  provider: string | null;
  /** This month's input plus output tokens, in the person's own time zone. */
  usedTokens: number;
  /** The monthly limit per person; 0 without a model. */
  monthlyTokens: number;
};
