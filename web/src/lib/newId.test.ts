import { afterEach, describe, expect, it, vi } from 'vitest';
import { newId } from './newId';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const realCrypto = globalThis.crypto;

/** A browser without randomUUID, as on a plain http address; its random bytes come from `fill`. */
function withoutRandomUUID(
  fill: (bytes: Uint8Array<ArrayBuffer>) => void = (bytes) => realCrypto.getRandomValues(bytes),
) {
  vi.stubGlobal('crypto', {
    getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => {
      fill(bytes);
      return bytes;
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('newId', () => {
  it('uses the browser’s randomUUID when there is one', () => {
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('00000000-0000-4000-8000-000000000001');

    expect(newId()).toBe('00000000-0000-4000-8000-000000000001');
  });

  it('makes a version 4 UUID from random bytes where randomUUID is missing', () => {
    withoutRandomUUID();

    const ids = Array.from({ length: 50 }, () => newId());

    for (const id of ids) expect(id).toMatch(UUID_V4);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('sets the version and variant bits whatever the random bytes are', () => {
    withoutRandomUUID((bytes) => bytes.fill(0xff));

    expect(newId()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  });
});
