import { ApiError } from '../../../lib/api';
import { tr, useT } from '../../../lib/i18n';
import { useToast } from '../../../components/Toast';
import { usePatchTemplate } from './hooks';
import { messages } from './messages';

/** The server's own reason when the template was archived meanwhile (on another device), else the usual advice. */
export const failure = (error: unknown, fallback: string) =>
  error instanceof ApiError && error.code === 'template_archived' ? tr(messages).templateArchived : fallback;

/** Switches a template on or off and says so; used by its card and by its page. */
export function useSwitchTemplate(id: string) {
  const t = useT(messages);
  const patch = usePatchTemplate(id);
  const toast = useToast();

  function switchTo(on: boolean) {
    patch.mutate(
      { on },
      {
        onSuccess: () => toast(on ? t.switchedOn : t.switchedOff),
        onError: (error) => toast(failure(error, t.switchFailed), 'error'),
      },
    );
  }

  return { switchTo, pending: patch.isPending };
}
