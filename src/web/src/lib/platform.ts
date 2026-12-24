import { readStorage, writeStorage } from './storage';

/**
 * The desktop app (Tauri) or the browser. Everything that differs between them lives here, so the rest of the app never
 * asks: where the server is, the session token the desktop app keeps instead of a cookie, how links leave the app, and
 * when the window shows. In the browser every function is a no-op or the browser's own answer.
 */

/** The server address picked on the desktop login page; without one the build's `VITE_SERVER_URL` is used. */
const SERVER_KEY = 'magnetary.server';
/** How long a new window waits for its page to show it before showing itself. */
const SHOW_FALLBACK_MS = 3000;

let token: string | null = null;
let navigateTo: ((path: string) => void) | null = null;

/** True inside the Tauri shell. */
export function isDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** The server address the build was made for, without a trailing slash; empty means the page's own origin (dev proxy). */
export function defaultServerUrl(): string {
  return trimUrl(import.meta.env.VITE_SERVER_URL ?? '');
}

/** Where API calls go: empty in the browser (same origin), else the chosen or the built-in server address. */
export function serverUrl(): string {
  if (!isDesktop()) return '';
  return trimUrl(readStorage(SERVER_KEY) ?? '') || defaultServerUrl();
}

/** Keeps another server address on this computer; an empty one goes back to the built-in address. */
export function setServerUrl(url: string): void {
  writeStorage(SERVER_KEY, trimUrl(url));
}

function trimUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/** The desktop app's session token, or null (always null in the browser, which uses the cookie). */
export function authToken(): string | null {
  return token;
}

/** Keeps the token for this and later launches, or forgets it on logout or when the server ends the session. */
export async function saveToken(next: string | null): Promise<void> {
  token = next;
  if (!isDesktop()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await (next === null ? invoke('token_clear') : invoke('token_set', { token: next }));
}

/** The address of the web app, for links that are opened in a browser (family invites and resets). */
export function webOrigin(): string {
  return serverUrl() || window.location.origin;
}

/** The router hands over how to move to a path, for app links that a browser would open in a new tab. */
export function setNavigator(next: ((path: string) => void) | null): void {
  navigateTo = next;
}

/**
 * Runs before the first render: reads the kept token, marks `<html data-shell="mac">` for the title bar spacing in
 * `theme.css`, and takes over link clicks and dropped files. Nothing happens in the browser.
 */
export async function initPlatform(): Promise<void> {
  if (!isDesktop()) return;
  document.documentElement.dataset.shell = 'mac';
  const { invoke } = await import('@tauri-apps/api/core');
  token = await invoke<string | null>('token_get').catch(() => null);
  document.addEventListener('click', onLinkClick);
  document.addEventListener('dragover', refuseFiles);
  document.addEventListener('drop', refuseFiles);
}

/** A file dropped where nothing takes it would open in place of the app. What does take files answers after this. */
function refuseFiles(event: DragEvent): void {
  if (!event.dataTransfer?.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'none';
}

/** Windows open hidden so a dark page never flashes light; the page shows its window once it has drawn. */
export async function showWindow(): Promise<void> {
  if (!isDesktop()) return;
  // The shell shows it, and puts the main window back in full screen when it was there at the last quit.
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('window_ready');
}

/**
 * A browser would open an outside link or a `target="_blank"` link itself; the app window must never leave the app.
 * An outside link opens in the default browser, an app link in this window, or in a new window with ⌘ held.
 */
function onLinkClick(event: MouseEvent): void {
  if (event.defaultPrevented || event.button !== 0) return;
  const anchor = event.target instanceof Element ? event.target.closest('a') : null;
  const href = anchor?.getAttribute('href') ?? anchor?.getAttribute('xlink:href');
  if (!anchor || !href) return;
  const url = new URL(href, window.location.href);
  const inside = url.protocol === window.location.protocol && url.host === window.location.host;
  if (!inside) {
    if (['http:', 'https:', 'mailto:'].includes(url.protocol)) {
      event.preventDefault();
      void import('@tauri-apps/plugin-opener').then(({ openUrl }) => openUrl(url.href));
    }
    return;
  }
  const path = url.pathname + url.search + url.hash;
  if (event.metaKey) {
    event.preventDefault();
    void openWindow(path);
  } else if (anchor.getAttribute('target') === '_blank') {
    event.preventDefault();
    navigateTo?.(path);
  }
}

let opened = 0;

async function openWindow(path: string): Promise<void> {
  const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
  opened += 1;
  const next = new WebviewWindow(`w-${Date.now()}-${opened}`, {
    url: path,
    title: 'Magnetary',
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 640,
    titleBarStyle: 'overlay',
    hiddenTitle: true,
    dragDropEnabled: false,
    visible: false,
    userAgent: navigator.userAgent,
  });
  void next.once('tauri://created', () => {
    setTimeout(() => void next.show(), SHOW_FALLBACK_MS);
  });
}
