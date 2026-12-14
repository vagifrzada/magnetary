import { ApiError } from '../../../lib/api';
import { useToast } from '../../../components/Toast';
import { usePatchTemplate } from './hooks';
import { TEMPLATE_ARCHIVED } from './TemplateSheet';

/** The server's own reason when the template was archived meanwhile (on another device), else the usual advice. */
export const failure = (error: unknown, fallback: string) =>
  error instanceof ApiError && error.code === 'template_archived' ? TEMPLATE_ARCHIVED : fallback;

/** Switches a template on or off and says so; used by its card and by its page. */
export function useSwitchTemplate(id: string) {
  const patch = usePatchTemplate(id);
  const toast = useToast();

  function switchTo(on: boolean) {
    patch.mutate(
      { on },
      {
        onSuccess: () => toast(on ? 'Template switched on. Starts tomorrow.' : 'Template switched off'),
        onError: (error) => toast(failure(error, 'Couldn’t switch the template. Try again.'), 'error'),
      },
    );
  }

  return { switchTo, pending: patch.isPending };
}
