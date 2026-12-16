import { useRevalidator } from 'react-router';
import { messages as shared } from '../components/messages';
import { useT } from '../lib/i18n';
import { messages } from './messages';

/** Full-screen state for a session check that failed for a reason other than 401. */
export function SessionError() {
  const t = useT(messages);
  const common = useT(shared);
  const revalidator = useRevalidator();
  const retrying = revalidator.state === 'loading';

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-2xl font-semibold text-ink">{t.cantReach}</h1>
      <p className="text-ink">{t.checkConnection}</p>
      <button
        type="button"
        disabled={retrying}
        onClick={() => void revalidator.revalidate()}
        className="rounded-full bg-teal px-6 py-3 text-base font-semibold text-white outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal disabled:opacity-60"
      >
        {retrying ? common.trying : common.tryAgain}
      </button>
    </main>
  );
}
