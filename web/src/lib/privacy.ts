import { useSyncExternalStore } from 'react';

/** Privacy mode, kept in localStorage: while it is on, every amount is blurred (see `theme.css`). */
const KEY = 'magnetary.privacy';
const listeners = new Set<() => void>();

function stored(): boolean {
  try {
    return window.localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

/** Marks the page so the stylesheet blurs the amounts. */
function apply(on: boolean): void {
  document.documentElement.toggleAttribute('data-privacy', on);
}

/** Puts the saved choice on the page before the app draws, so amounts never flash in the clear. */
export function applyStoredPrivacy(): void {
  apply(stored());
}

export function setPrivacy(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(KEY, 'on');
    else window.localStorage.removeItem(KEY);
  } catch {
    // Without storage the choice lasts until the page is reloaded.
  }
  apply(on);
  for (const listener of listeners) listener();
}

/** Whether privacy mode is on, and the way to switch it. */
export function usePrivacy(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => document.documentElement.hasAttribute('data-privacy'),
    () => false,
  );
  return [on, setPrivacy];
}
