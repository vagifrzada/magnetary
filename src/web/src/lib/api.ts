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

type ApiInit = {
  method?: string;
  body?: unknown;
  /** Lets the request finish after the page is gone. Browsers cap a keepalive body at 64 KB. */
  keepalive?: boolean;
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

/** The headers a request needs: JSON for a body, and in the desktop app its client name and bearer token. */
function headersFor(hasBody: boolean): Record<string, string> {
  const headers: Record<string, string> = hasBody ? { 'content-type': 'application/json' } : {};
  if (!isDesktop()) return headers;
  headers['x-magnetary-client'] = 'desktop';
  const token = authToken();
  if (token !== null) headers.authorization = `Bearer ${token}`;
  return headers;
}

export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const hasBody = init.body !== undefined;
  // The desktop app may call a server on another origin: no cookie goes there (the token is a header), and a keepalive
  // request that needs a CORS preflight is refused by WebKit, so it is sent as a plain request.
  const base = serverUrl();
  let response: Response;
  try {
    response = await fetch(base + path, {
      method: init.method ?? 'GET',
      credentials: base === '' ? 'include' : 'omit',
      headers: headersFor(hasBody),
      body: hasBody ? JSON.stringify(init.body) : undefined,
      ...(init.keepalive && base === '' ? { keepalive: true } : {}),
    });
  } catch {
    const error = new ApiError(0, 'network');
    reachabilityListener?.(error);
    throw error;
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
  if (response.status === 204) return undefined as T;
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(response.status, 'invalid_response');
  }
}
