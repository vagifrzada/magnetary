import { useSyncExternalStore } from 'react';
import { readStorage, writeStorage } from './storage';

/** The color theme the owner chose: follow the device, or force light or dark. */
export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

/** Kept in localStorage; `index.html` reads the same key to set the theme before the first paint. */
const KEY = 'magnetary.theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';
/** The browser bar: the teal of the light theme's tiles, the page of the dark one. */
const BAR_COLOR: Record<ResolvedTheme, string> = { light: '#0E3B43', dark: '#10151C' };
const listeners = new Set<() => void>();

function stored(): ThemePreference {
  const value = readStorage(KEY);
  return value === 'light' || value === 'dark' ? value : 'system';
}

function prefersDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
}

/** Marks the page (`data-theme` on `<html>`, which `theme.css` reads) and tints the browser bar. */
function apply(preference: ThemePreference): void {
  const theme: ResolvedTheme = preference === 'system' ? (prefersDark() ? 'dark' : 'light') : preference;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOR[theme]);
  for (const listener of listeners) listener();
}

/** Puts the saved choice on the page before the app draws, and follows the device live while the choice is "system". */
export function applyStoredTheme(): void {
  apply(stored());
  if (typeof window.matchMedia === 'function') {
    window.matchMedia(DARK_QUERY).addEventListener('change', () => {
      if (stored() === 'system') apply('system');
    });
  }
}

export function setThemePreference(next: ThemePreference): void {
  writeStorage(KEY, next);
  apply(next);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The saved choice, and the way to change it. */
export function useThemePreference(): [ThemePreference, (next: ThemePreference) => void] {
  return [useSyncExternalStore(subscribe, stored, () => 'system'), setThemePreference];
}

/** The theme on the page now: what "system" came to, or the forced one. */
export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(
    subscribe,
    () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'),
    () => 'light',
  );
}
