import { keepPreviousData } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { createQueryClient } from './queryClient';

function retryOf(client = createQueryClient()) {
  const retry = client.getDefaultOptions().queries?.retry;
  if (typeof retry !== 'function') throw new Error('expected a retry function');
  return retry;
}

describe('createQueryClient', () => {
  it('keeps the previous data on screen while a query refetches', () => {
    expect(createQueryClient().getDefaultOptions().queries?.placeholderData).toBe(keepPreviousData);
  });

  it('retries network and server failures twice', () => {
    const retry = retryOf();

    expect(retry(0, new ApiError(0, 'network'))).toBe(true);
    expect(retry(1, new ApiError(503, 'internal'))).toBe(true);
    expect(retry(2, new ApiError(503, 'internal'))).toBe(false);
  });

  it('does not retry a client error', () => {
    const retry = retryOf();

    expect(retry(0, new ApiError(401, 'unauthorized'))).toBe(false);
    expect(retry(0, new ApiError(404, 'not_found'))).toBe(false);
  });

  it('does not retry a 503 for missing exchange rates, which stays until the rates are loaded', () => {
    const retry = retryOf();

    expect(retry(0, new ApiError(503, 'rates_missing'))).toBe(false);
    expect(retry(0, new ApiError(503, 'internal'))).toBe(true);
    expect(retry(0, new ApiError(500, 'internal'))).toBe(true);
  });
});
