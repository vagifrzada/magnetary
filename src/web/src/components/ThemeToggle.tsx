import { useT } from '../lib/i18n';
import { setThemePreference, useResolvedTheme } from '../lib/theme';
import { messages } from './messages';

/** The sun or moon in the top bar: switches between the light and the dark theme (Settings has "Follow the device"). */
export function ThemeToggle() {
  const t = useT(messages);
  const dark = useResolvedTheme() === 'dark';
  const label = dark ? t.switchToLight : t.switchToDark;

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => setThemePreference(dark ? 'light' : 'dark')}
      className="grid size-11 place-items-center rounded-full bg-white text-ink outline-offset-2 transition-colors hover:bg-white/60 focus-visible:outline-2 focus-visible:outline-teal"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill="none" stroke="currentColor" strokeWidth={2}>
        {dark ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path
              strokeLinecap="round"
              d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"
            />
          </>
        ) : (
          <path strokeLinecap="round" strokeLinejoin="round" d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.7 6.7 0 0 0 10.5 10.5Z" />
        )}
      </svg>
    </button>
  );
}
