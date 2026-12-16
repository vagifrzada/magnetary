import { LOCALES, type Locale } from '@magnetary/shared';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

/**
 * The interface in English and Azerbaijani, without a library. Each folder keeps its copy in a `messages.ts`:
 *
 *   const en = { title: 'Goals', left: (n: number) => (n === 1 ? '1 goal left' : `${n} goals left`) };
 *   const az: typeof en = { title: 'Hədəflər', left: (n) => `${n} hədəf qalıb` };
 *   export const messages = { en, az };
 *
 * `typeof en` makes TypeScript fail when Azerbaijani lacks a key or a function's arguments differ. A component reads
 * its copy with `const t = useT(messages)`; code outside components (formatters, hooks' toasts) uses `tr(messages)`.
 * Static registrations (nav labels, Settings cards, tile names) are `Localized` pairs read with `useText()`.
 * User data (category and account names, notes, quotes, city names) is never translated.
 */

/** One piece of copy in both languages, for static registrations. */
export type Localized = { readonly en: string; readonly az: string };

/** A folder's copy: `az` has every key of `en`, with the same shape. */
export type Messages<T> = { readonly en: T; readonly az: T };

const STORAGE_KEY = 'magnetary.locale';
/** Dates follow the language; numbers and money stay `en-US` in both (amounts are typed with a dot). */
const DATE_TAGS: Record<Locale, string> = { en: 'en-US', az: 'az' };

export function isLocale(value: unknown): value is Locale {
  return LOCALES.includes(value as Locale);
}

/** The language this browser last used: the login, join and reset pages open in it. English when unknown. */
export function readStoredLocale(): Locale {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isLocale(stored) ? stored : 'en';
  } catch {
    return 'en';
  }
}

function storeLocale(locale: Locale): void {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Private mode: the next visit starts in English.
  }
}

let current: Locale = readStoredLocale();

/** The language in effect, for code outside components. */
export function appLocale(): Locale {
  return current;
}

/** The tag `Intl.DateTimeFormat` uses for the language in effect: `'en-US'` or `'az'`. */
export function dateLocale(): string {
  return DATE_TAGS[current];
}

/** Sets the language for code outside components. `LocaleProvider` calls it while drawing; tests may call it. */
export function setAppLocale(locale: Locale): void {
  current = locale;
}

const LocaleContext = createContext<Locale | null>(null);

/**
 * Hands the language to everything inside. Key it by the language where a switch must redraw everything, formatters
 * included (`MeProvider` does). It also sets `<html lang>` and remembers the language for the public pages.
 */
export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  setAppLocale(locale);
  useEffect(() => {
    document.documentElement.lang = locale;
    storeLocale(locale);
  }, [locale]);
  return <LocaleContext value={locale}>{children}</LocaleContext>;
}

/** The language in effect. */
export function useLocale(): Locale {
  return useContext(LocaleContext) ?? current;
}

/** This folder's copy in the language in effect. */
export function useT<T>(messages: Messages<T>): T {
  return messages[useLocale()];
}

/** The same outside components (formatters, labels built in plain functions, hooks' toasts). */
export function tr<T>(messages: Messages<T>): T {
  return messages[current];
}

/** Reads a static registration's text (`nav.label`, a Settings card, a tile's title) in the language in effect. */
export function useText(): (text: Localized) => string {
  const locale = useLocale();
  return (text) => text[locale];
}

/** The same outside components. */
export function textOf(text: Localized): string {
  return text[current];
}

/** The public pages' language (login, join, reset): this browser's last one, and a switch for it. */
export function useStoredLocale(): [Locale, (locale: Locale) => void] {
  return useState<Locale>(readStoredLocale);
}
