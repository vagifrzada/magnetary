/**
 * The offline mode switch, in code. Off for now: the server runs on this Mac, so "offline" would only mean Docker is
 * down. Set it to true for the production build (the app talking to the VPS). Off, nothing in `src/web/src/offline/`
 * runs and the app behaves exactly as it did before offline mode.
 */
export const OFFLINE_MODE: boolean = false;

/** True when offline mode is built in (`OFFLINE_MODE`). */
export function offlineEnabled(): boolean {
  return OFFLINE_MODE;
}
