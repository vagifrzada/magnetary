import type { Locale } from '@magnetary/shared';
import { createContext, useContext, type FormEvent, type ReactNode } from 'react';
import { LocaleProvider, useLocale, useStoredLocale, useT } from '../../lib/i18n';
import { messages } from './messages';

const SetLocale = createContext<((locale: Locale) => void) | null>(null);

/**
 * The language of the pages outside the session (login, join, reset): the one this browser last used, changed with the
 * EN | AZ switch in `AuthFrame`. Logging in then lands in the language saved with the account.
 */
export function PublicPage({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useStoredLocale();
  return (
    <SetLocale value={setLocale}>
      <LocaleProvider locale={locale}>{children}</LocaleProvider>
    </SetLocale>
  );
}

const SWITCH: readonly { locale: Locale; label: string }[] = [
  { locale: 'en', label: 'EN' },
  { locale: 'az', label: 'AZ' },
];

/** EN | AZ in the corner of a logged-out page. The language names are abbreviations, so they read the same in both. */
function LanguageSwitch() {
  const t = useT(messages);
  const locale = useLocale();
  const setLocale = useContext(SetLocale);

  return (
    <div role="group" aria-label={t.language} className="inline-flex rounded-full bg-white p-0.5">
      {SWITCH.map((option) => (
        <button
          key={option.locale}
          type="button"
          aria-pressed={locale === option.locale}
          onClick={() => setLocale?.(option.locale)}
          className={`min-h-11 rounded-full px-3.5 text-sm font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal ${
            locale === option.locale ? 'bg-ink text-white' : 'text-ink'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The page every logged-out screen shares: the name over one white card holding a form. */
export function AuthFrame({ onSubmit, children }: { onSubmit?: (event: FormEvent) => void; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col justify-center bg-mist px-6 py-10 text-ink">
      {/* The Mac app's title bar lies over the page; this strip moves the window. */}
      <div data-tauri-drag-region aria-hidden="true" className="fixed inset-x-0 top-0 hidden h-10 mac:block" />
      <div className="mx-auto w-full max-w-sm">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-[32px] leading-tight font-extrabold tracking-[-0.02em]">Magnetary</h1>
          <LanguageSwitch />
        </div>
        <form onSubmit={onSubmit} noValidate>
          <div className="mt-6 flex flex-col gap-4 rounded-[26px] bg-white p-3.5">{children}</div>
        </form>
      </div>
    </main>
  );
}
