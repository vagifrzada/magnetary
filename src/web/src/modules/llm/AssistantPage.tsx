import type { LlmSettings } from '@magnetary/shared';
import { useQueryClient } from '@tanstack/react-query';
import { PAGE_TITLE_CLASS } from '../../components/formControls';
import { BackLink } from '../../components/parts';
import { Switch } from '../../components/Switch';
import { useToast } from '../../components/Toast';
import { useT } from '../../lib/i18n';
import { useMeLlm, useSaveSettings, useSettings } from '../../lib/me';
import { LLM_STATUS_KEY, useLlmStatus } from './hooks';
import { messages } from './messages';

const FEATURES = ['reviews', 'screenshots', 'expenses'] as const;

/** Settings → Assistant: the switch, one for each thing the assistant does, and this month's use of their limit. */
export function AssistantPage() {
  const t = useT(messages);
  const { available } = useMeLlm();

  return (
    <div className="flex flex-col gap-3">
      <BackLink to="/settings">{t.settings}</BackLink>
      <h1 className={`px-1 ${PAGE_TITLE_CLASS}`}>{t.assistant}</h1>
      <div className="flex max-w-xl flex-col gap-3 rounded-[26px] bg-white p-3.5">
        {available ? <AssistantSettings /> : <p className="px-2 text-base text-ink/72">{t.notSetUp}</p>}
      </div>
    </div>
  );
}

function AssistantSettings() {
  const t = useT(messages);
  const { settings } = useSettings();
  const save = useSaveSettings();
  const toast = useToast();
  const client = useQueryClient();
  const status = useLlmStatus(true);

  function change(patch: Partial<LlmSettings>) {
    save({ llm: { ...settings.llm, ...patch } }).then(
      () => void client.invalidateQueries({ queryKey: LLM_STATUS_KEY }),
      () => toast(t.saveFailed, 'error'),
    );
  }

  const percent =
    status.data && status.data.monthlyTokens > 0
      ? Math.min(100, Math.round((status.data.usedTokens / status.data.monthlyTokens) * 100))
      : 0;

  return (
    <>
      <div className="px-2">
        <Switch
          label={t.enableAssistant}
          hint={t.nothingChanged}
          checked={settings.llm.enabled}
          onChange={(enabled) => change({ enabled })}
        />
      </div>
      <div className="flex flex-col gap-2 border-y border-ink/8 px-2 py-3">
        {FEATURES.map((feature) => (
          <Switch
            key={feature}
            label={t.features[feature].name}
            hint={t.features[feature].what}
            checked={settings.llm[feature]}
            onChange={(on) => change({ [feature]: on })}
            disabled={!settings.llm.enabled}
          />
        ))}
      </div>
      {status.isError && <p className="px-2 text-sm text-ink/72">{t.usageLoadFailed}</p>}
      {status.data && (
        <div className="flex flex-col gap-1.5 px-2 pb-1">
          <p className="num num-public text-sm text-ink/72">{t.usage(percent)}</p>
          <div className="h-1.5 overflow-hidden rounded-full bg-track" aria-hidden="true">
            <div className="h-full rounded-full bg-teal" style={{ width: `${percent}%` }} />
          </div>
        </div>
      )}
    </>
  );
}
