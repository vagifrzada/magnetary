/**
 * A device whose color scheme a test can change. It answers `(prefers-color-scheme: dark)` live and tells the change
 * listeners when `set` flips it, as a browser does when the owner switches the system theme; every other query
 * (reduced motion, which Motion reads) answers as `test-setup.ts` does.
 */
export function stubColorScheme(initial: 'light' | 'dark') {
  let dark = initial === 'dark';
  const listeners = new Set<() => void>();
  const original = window.matchMedia;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (media: string) => ({
      media,
      get matches() {
        return media.includes('prefers-reduced-motion') || (media.includes('prefers-color-scheme: dark') && dark);
      },
      onchange: null,
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
  return {
    set(next: 'light' | 'dark') {
      dark = next === 'dark';
      for (const listener of [...listeners]) listener();
    },
    restore() {
      Object.defineProperty(window, 'matchMedia', { configurable: true, value: original });
    },
  };
}

/** Back to a page nothing has themed: no `data-theme`, no saved choice side effects beyond what the test cleared. */
export function resetThemedPage() {
  delete document.documentElement.dataset.theme;
  document.head.querySelector('meta[name="theme-color"]')?.remove();
}
