import { afterEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../test-utils';
import { api, ApiError, setUnauthorizedHandler } from './api';

function stubFetch(response: Response | Error) {
  const fetchMock = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function failureOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  }
  throw new Error('expected the request to fail');
}

afterEach(() => {
  setUnauthorizedHandler(null);
  vi.unstubAllGlobals();
});

describe('api', () => {
  it('sends a GET with the session cookie and no body', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { ok: true }));

    await expect(api('/api/auth/me')).resolves.toEqual({ ok: true });

    expect(fetchMock).toHaveBeenCalledWith('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
      headers: {},
      body: undefined,
    });
  });

  it('sends the body as JSON with the method it was given', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { id: 'a' }));

    await api('/api/money/transactions', { method: 'POST', body: { amount: '12.50' } });

    expect(fetchMock).toHaveBeenCalledWith('/api/money/transactions', {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: '{"amount":"12.50"}',
    });
  });

  it('passes keepalive on only when asked, so a request can outlive the page', async () => {
    const fetchMock = stubFetch(jsonResponse(204));

    await api('/api/checklist/days/2026-12-07/note', { method: 'PUT', body: { body: 'Call' }, keepalive: true });
    await api('/api/checklist/days/2026-12-07/note', { method: 'PUT', body: { body: 'Call' }, keepalive: false });

    const sent = fetchMock.mock.calls as unknown as [string, RequestInit][];
    expect(sent[0]![1]).toMatchObject({ keepalive: true });
    expect(sent[1]![1]).not.toHaveProperty('keepalive');
  });

  it('resolves to undefined on a 204 with no body', async () => {
    stubFetch(jsonResponse(204));

    await expect(api('/api/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('calls the unauthorized handler and throws on a 401', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    stubFetch(jsonResponse(401, { error: 'unauthorized' }));

    const error = await failureOf(api('/api/ping'));

    expect(error.status).toBe(401);
    expect(error.code).toBe('unauthorized');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('still throws on a 401 when no handler is set', async () => {
    stubFetch(jsonResponse(401, { error: 'unauthorized' }));

    expect((await failureOf(api('/api/ping'))).status).toBe(401);
  });

  it('does not call the handler for a wrong password at login', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    stubFetch(jsonResponse(401, { error: 'invalid_password' }));

    const error = await failureOf(
      api('/api/auth/login', { method: 'POST', body: { password: 'nope' } }),
    );

    expect(error.status).toBe(401);
    expect(error.code).toBe('invalid_password');
    expect(handler).not.toHaveBeenCalled();
  });

  it('puts the error code and the validation issues on the ApiError', async () => {
    const issues = [{ path: ['amount'], message: 'Invalid' }];
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    stubFetch(jsonResponse(400, { error: 'validation', issues }));

    const error = await failureOf(api('/api/money/transactions', { method: 'POST', body: {} }));

    expect(error.status).toBe(400);
    expect(error.code).toBe('validation');
    expect(error.issues).toEqual(issues);
    expect(handler).not.toHaveBeenCalled();
  });

  it('gives an error with an unreadable body a generic code', async () => {
    stubFetch(new Response('<html>Bad gateway</html>', { status: 502 }));

    const error = await failureOf(api('/api/ping'));

    expect(error.status).toBe(502);
    expect(error.code).toBe('unknown');
  });

  it('turns a network failure into an ApiError with status 0', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    stubFetch(new TypeError('Failed to fetch'));

    const error = await failureOf(api('/api/ping'));

    expect(error.status).toBe(0);
    expect(error.code).toBe('network');
    expect(handler).not.toHaveBeenCalled();
  });

  it('turns a success body that is not JSON into an ApiError', async () => {
    stubFetch(new Response('not json', { status: 200 }));

    const error = await failureOf(api('/api/ping'));

    expect(error.status).toBe(200);
    expect(error.code).toBe('invalid_response');
  });
});
