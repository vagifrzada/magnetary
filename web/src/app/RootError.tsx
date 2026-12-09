import { useNavigate } from 'react-router';

/** Full-screen state for an error no page handled, in place of React Router's developer screen. */
export function RootError() {
  const navigate = useNavigate();

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-2xl font-semibold text-ink">Something went wrong.</h1>
      <button
        type="button"
        // Going 0 steps through the history loads the page again.
        onClick={() => void navigate(0)}
        className="rounded-full bg-caspian px-6 py-3 text-base font-semibold text-surface outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian"
      >
        Reload
      </button>
    </main>
  );
}
