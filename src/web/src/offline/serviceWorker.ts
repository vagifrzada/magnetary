import { offlineEnabled } from './enabled';

/**
 * Lets the app open without the server: `sw.js` (`scripts/sw.template.js`) keeps its files on the device. A new version
 * is fetched in the background and used the next time the app opens; an app left open looks for one when it is shown.
 */
export function registerServiceWorker(): void {
  if (!offlineEnabled() || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .register('/sw.js')
    .then((registration) => {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void registration.update().catch(() => undefined);
      });
    })
    // Without it the app still works, only not from a closed state while the server is off.
    .catch(() => undefined);
}
