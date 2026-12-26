import type { ComponentType } from 'react';
import type { RouteObject } from 'react-router';

const pages: (() => Promise<unknown>)[] = [];

/** Adds something that isn't a page (a sheet) to what `preloadPages` reads in the background. */
export function preloaded<T>(load: () => Promise<T>): () => Promise<T> {
  pages.push(load);
  return load;
}

/**
 * A route whose page is a file of its own, read when it is first opened, so the app starts with only the shell and Home:
 * `page('/goals', () => import('./GoalsPage').then((m) => m.GoalsPage))`. The router keeps the old page on screen until
 * the new one is there.
 */
export function page(path: string, load: () => Promise<ComponentType>): RouteObject {
  pages.push(load);
  return { path, lazy: async () => ({ Component: await load() }) };
}

/** Waits until the browser has nothing better to do (WebKit has no `requestIdleCallback`, so a moment there). */
function idle(): Promise<void> {
  return new Promise((done) => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => done(), { timeout: 2000 });
    else setTimeout(done, 200);
  });
}

/**
 * Reads every page's file in the background, one at a time, once the first screen has had its turn: a first click then
 * opens as fast as a later one, and a tab left open over a deploy already has the files it needs. One that fails is
 * read again when its page is opened.
 */
export async function preloadPages(): Promise<void> {
  await new Promise((done) => setTimeout(done, 1500));
  for (const load of pages) {
    await idle();
    await load().catch(() => undefined);
  }
}
