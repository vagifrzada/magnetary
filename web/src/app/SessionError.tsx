import { useRevalidator } from 'react-router';

/** Full-screen state for a session check that failed for a reason other than 401. */
export function SessionError() {
  const revalidator = useRevalidator();
  const retrying = revalidator.state === 'loading';

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-2xl font-semibold text-ink">Can't reach the server</h1>
      <p className="text-ink">Check your connection and try again.</p>
      <button
        type="button"
        disabled={retrying}
        onClick={() => void revalidator.revalidate()}
        className="rounded-full bg-caspian px-6 py-3 text-base font-semibold text-surface outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian disabled:opacity-60"
      >
        {retrying ? 'Trying…' : 'Try again'}
      </button>
    </main>
  );
}
