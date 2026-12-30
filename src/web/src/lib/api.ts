import { offlineEnabled } from '../offline/enabled';
import { authToken, isDesktop, saveToken, serverUrl } from './platform';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly issues?: unknown,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

let unauthorizedHandler: (() => void) | null = null;

/** The router registers a handler that sends the user to the login page. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

let reachabilityListener: ((error: ApiError | null) => void) | null = null;

/** Offline mode listens to every answer: the error of a failed call (a network failure counts), or null for a success. */
export function setReachabilityListener(listener: ((error: ApiError | null) => void) | null): void {
  reachabilityListener = listener;
}

let versionListener: ((version: number) => void) | null = null;

/** `live.ts` listens to the number the server gives each change this device saves. */
export function setVersionListener(listener: ((version: number) => void) | null): void {
  versionListener = listener;
}

/** Why a stream was ended by this app itself, which says nothing about the server. */
export const SUPERSEDED = 'superseded';

/** How long an ordinary request may take while offline mode is on: a laptop that sleeps never answers. */
const TIMEOUT_MS = 10_000;
/** The same for the questions that only ask whether the server is there. */
export const CHECK_TIMEOUT_MS = 4_000;

type ApiInit = {
  method?: string;
  /** Sent as JSON, or as it is when it is a file. */
  body?: unknown;
  /** Lets the request finish after the page is gone. Browsers cap a keepalive body at 64 KB. */
  keepalive?: boolean;
  /** Offline mode's time limit for this request; null for one that may take long (the assistant). A file has none. */
  timeoutMs?: number | null;
};

async function errorFrom(response: Response): Promise<ApiError> {
  let code = 'unknown';
  let issues: unknown;
  try {
    const body = (await response.json()) as { error?: unknown; issues?: unknown };
    if (typeof body.error === 'string') code = body.error;
    issues = body.issues;
  } catch {
    // The body isn't JSON (a proxy error page, for example), so the generic code stays.
  }
  return new ApiError(response.status, code, issues);
}

/** The headers a request needs: what its body is, and in the desktop app its client name and bearer token. */
function headersFor(body: unknown): Record<string, string> {
  const kind = body instanceof Blob ? body.type : 'application/json';
  const headers: Record<string, string> = body === undefined ? {} : { 'content-type': kind };
  if (!isDesktop()) return headers;
  headers['x-magnetary-client'] = 'desktop';
  const token = authToken();
  if (token !== null) headers.authorization = `Bearer ${token}`;
  return headers;
}

/** Ends a request that takes longer than `ms`, its body included. Null: no limit, and no signal is sent. */
function timeLimit(ms: number | null): { signal?: AbortSignal; clear: () => void } {
  if (ms === null) return { clear: () => undefined };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

/** Tells offline mode that the server can't be reached, and gives the error to throw. */
function unreachable(signal: AbortSignal | undefined): ApiError {
  const error = new ApiError(0, signal?.aborted ? 'timeout' : 'network');
  if (signal?.reason !== SUPERSEDED) reachabilityListener?.(error);
  return error;
}

/** What `read` makes of a successful answer; anything else is thrown as an `ApiError`. */
async function send<T>(path: string, init: ApiInit, read: (response: Response) => Promise<T>): Promise<T> {
  const usual = init.body instanceof Blob ? null : TIMEOUT_MS;
  const limit = timeLimit(offlineEnabled() ? (init.timeoutMs === undefined ? usual : init.timeoutMs) : null);
  try {
    const response = await answered(path, init, limit.signal);
    try {
      return await read(response);
    } catch (error) {
      throw limit.signal?.aborted ? unreachable(limit.signal) : error;
    }
  } finally {
    limit.clear();
  }
}

async function answered(path: string, init: ApiInit, signal: AbortSignal | undefined): Promise<Response> {
  const { body } = init;
  // The desktop app may call a server on another origin: no cookie goes there (the token is a header), and a keepalive
  // request that needs a CORS preflight is refused by WebKit, so it is sent as a plain request.
  const base = serverUrl();
  let response: Response;
  try {
    response = await fetch(base + path, {
      method: init.method ?? 'GET',
      credentials: base === '' ? 'include' : 'omit',
      headers: headersFor(body),
      body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
      ...(init.keepalive && base === '' ? { keepalive: true } : {}),
      ...(signal && { signal }),
    });
  } catch {
    throw unreachable(signal);
  }

  if (!response.ok) {
    const error = await errorFrom(response);
    reachabilityListener?.(error);
    // A wrong email or password at login is also a 401, but the user is already on the login page.
    if (error.status === 401 && error.code !== 'invalid_credentials') {
      if (authToken() !== null) void saveToken(null);
      unauthorizedHandler?.();
    }
    throw error;
  }

  reachabilityListener?.(null);
  const version = response.headers.get('x-magnetary-version');
  if (version !== null) versionListener?.(Number(version));
  return response;
}

/** An answer that stays open and is read as it comes, until `signal` ends it. */
export async function apiStream(path: string, signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
  const { body } = await answered(path, {}, signal);
  if (body === null) throw new ApiError(0, 'invalid_response');
  return body;
}

/** A file the API answers with. It is fetched, as an `<img>` can't send the desktop app's token. */
export async function apiFile(path: string): Promise<Blob> {
  return send(path, { timeoutMs: null }, (response) => response.blob());
}

export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  return send(path, init, async (response) => {
    if (response.status === 204) return undefined as T;
    try {
      return (await response.json()) as T;
    } catch {
      throw new ApiError(response.status, 'invalid_response');
    }
  });
}
