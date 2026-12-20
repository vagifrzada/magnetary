// What other modules may use from the llm module: the one way a feature reaches the model.
import type { ChatEvent, ChatRequest, ExtractRequest, Llm, OnUsage, WriteRequest } from '../../llm';
import { loadSettings } from '../../auth/settings';
import { HttpError } from '../../errors';
import type { Scope } from '../scope';
import type { ModuleDeps } from '../types';
import { addUsage, monthTokens } from './usage';

/**
 * The model for one person's request: 503 `llm_unavailable` without `LLM_PROVIDER`, 409 `llm_off` while their switch
 * is off. Each call first answers 429 `llm_limit_reached` once their month's tokens reach the limit (one call may run
 * past it), then counts its own tokens. Every feature goes through this, so none can skip the switch or the limit.
 */
export async function scopedLlm(deps: Pick<ModuleDeps, 'llm'>, scope: Scope): Promise<Llm> {
  const llm = deps.llm;
  if (!llm) throw new HttpError(503, 'llm_unavailable');
  const settings = await loadSettings(scope.db, scope.userId);
  if (!settings.llm.enabled) throw new HttpError(409, 'llm_off');

  const count =
    (also?: OnUsage): OnUsage =>
    async (usage) => {
      await also?.(usage);
      await addUsage(scope, usage);
    };

  const underLimit = async () => {
    if ((await monthTokens(scope)) >= llm.monthlyTokens) throw new HttpError(429, 'llm_limit_reached');
  };

  return {
    label: llm.label,
    audio: llm.audio,
    monthlyTokens: llm.monthlyTokens,

    async *chat(req: ChatRequest): AsyncIterable<ChatEvent> {
      await underLimit();
      for await (const event of llm.chat(req)) {
        if (event.type === 'usage') await addUsage(scope, event.usage);
        yield event;
      }
    },

    // Counted turn by turn, so the tokens of an answer that fails validation (or a retry) still count.
    async extract<T>(req: ExtractRequest<T>) {
      await underLimit();
      return llm.extract({ ...req, onUsage: count(req.onUsage) });
    },

    async write(req: WriteRequest) {
      await underLimit();
      return llm.write({ ...req, onUsage: count(req.onUsage) });
    },
  };
}
