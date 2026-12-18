import type { RequestHandler } from 'express';

/**
 * Where the desktop app's pages come from: Tauri serves them as `tauri://localhost` on macOS and `http(s)://tauri.localhost`
 * on Windows. Only these origins may call the API from another origin; the browser app is same-origin and needs none.
 */
export const APP_ORIGINS: readonly string[] = ['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost'];

/**
 * CORS for the desktop app. It sends its session as an `Authorization: Bearer` header, never a cookie, so no credentials
 * are allowed and other sites gain nothing. A preflight from an app origin answers 204; any other origin gets no CORS
 * headers at all.
 */
export function appCors(): RequestHandler {
  return (req, res, next) => {
    const origin = req.get('origin');
    res.vary('Origin');
    if (origin === undefined || !APP_ORIGINS.includes(origin)) return next();
    res.set('Access-Control-Allow-Origin', origin);
    if (req.method !== 'OPTIONS') return next();
    res.set({
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Magnetary-Client',
      'Access-Control-Max-Age': '600',
    });
    res.status(204).end();
  };
}
