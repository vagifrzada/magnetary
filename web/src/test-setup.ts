import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { setAppLocale } from './lib/i18n';
import { setAppTimeZone } from './lib/today';

// jsdom has no scrolling; the app shell's scroll restoration calls this on every page change.
window.scrollTo = () => {};

/*
 * Tests run as on a phone set to reduce motion, so sheets open and close at once and no page test
 * waits on an animation. The component tests that check the animations install their own query.
 * jsdom has no matchMedia at all, and Motion reads it once per test file.
 */
Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  value: (media: string) => ({
    media,
    matches: media.includes('prefers-reduced-motion'),
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }),
});

// Motion says once per file that reduced motion is on; with the query above that is expected.
const warn = console.warn.bind(console);
console.warn = (...args: unknown[]) => {
  if (String(args[0]).includes('Reduced Motion enabled')) return;
  warn(...args);
};

// Every test starts on the Baku calendar, as the owner's account does; a test of another zone sets its own.
beforeEach(() => {
  setAppTimeZone('Asia/Baku');
  setAppLocale('en');
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});
