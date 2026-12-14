import { useSyncExternalStore } from 'react';

/** A screen wide enough for the desktop layout: the sidebar, four tile columns and centered dialogs. */
export const DESKTOP = '(min-width: 1024px)';

/** Whether a media query matches now, kept up to date as the window is resized. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Whether the desktop layout is showing. */
export function useDesktop(): boolean {
  return useMediaQuery(DESKTOP);
}
