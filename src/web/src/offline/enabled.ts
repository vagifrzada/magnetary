import { isDesktop } from '../lib/platform';

/**
 * The offline mode switch, in code. It is for the iPhone: the web app on its Home Screen works while the laptop, which
 * is the server, is off, and syncs once it is back. The Mac app sits beside the server and doesn't need it, and `vite
 * dev` and the tests run without it. Off, nothing in `src/web/src/offline/` runs and the app behaves exactly as it did
 * before offline mode.
 */
export const OFFLINE_MODE: boolean = true;

/** True where offline mode is on: the browser's production build. */
export function offlineEnabled(): boolean {
  return OFFLINE_MODE && import.meta.env.PROD && !isDesktop();
}
