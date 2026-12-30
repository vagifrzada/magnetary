import { useToast } from '../../../components/Toast';
import { useT } from '../../../lib/i18n';
import { messages } from './messages';

/** Puts a figure on the clipboard the way an exchange takes it (a plain number) and says so. */
export function useCopy(): (text: string) => Promise<void> {
  const t = useT(messages);
  const toast = useToast();
  return async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(t.copied(text));
    } catch {
      toast(t.copyFailed, 'error');
    }
  };
}

export function CopyIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      className="size-[18px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
    >
      <rect x="7" y="7" width="9" height="9" rx="2" />
      <path d="M13 4.5H6A1.5 1.5 0 0 0 4.5 6v7" strokeLinecap="round" />
    </svg>
  );
}
