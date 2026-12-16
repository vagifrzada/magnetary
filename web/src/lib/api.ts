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

export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const hasBody = init.body !== undefined;
  let response: Response;
  try {
    response = await fetch(path, {
      method: init.method ?? 'GET',
      credentials: 'include',
      headers: hasBody ? { 'content-type': 'application/json' } : {},
      body: hasBody ? JSON.stringify(init.body) : undefined,
      ...(init.keepalive ? { keepalive: true } : {}),
    });
  } catch {
    throw new ApiError(0, 'network');
  }

  if (!response.ok) {
    const error = await errorFrom(response);
    // A wrong email or password at login is also a 401, but the user is already on the login page.
    if (error.status === 401 && error.code !== 'invalid_credentials') unauthorizedHandler?.();
    throw error;
  }

  if (response.status === 204) return undefined as T;
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(response.status, 'invalid_response');
  }
}
