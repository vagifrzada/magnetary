import { usePrivacy } from '../lib/privacy';

/** The eye in the top bar: hides every amount on the page, and shows them again. */
export function PrivacyToggle() {
  const [hidden, setHidden] = usePrivacy();

  return (
    <button
      type="button"
      aria-label={hidden ? 'Show amounts' : 'Hide amounts'}
      aria-pressed={hidden}
      title={hidden ? 'Show amounts' : 'Hide amounts'}
      onClick={() => setHidden(!hidden)}
      className="grid size-11 place-items-center rounded-full bg-white text-ink outline-offset-2 transition-colors hover:bg-white/60 focus-visible:outline-2 focus-visible:outline-teal"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill="none" stroke="currentColor" strokeWidth={2}>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"
        />
        <circle cx="12" cy="12" r="3" />
        {hidden && <path strokeLinecap="round" d="M4 4l16 16" />}
      </svg>
    </button>
  );
}
