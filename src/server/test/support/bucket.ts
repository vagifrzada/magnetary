/** The smallest thing the server takes for a PNG: its first bytes, then anything. */
export const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('pixels'),
]);

/** An S3 bucket in memory, for a test's `fetchImpl`. It has no bucket until the server makes one; `down` breaks it. */
export function fakeBucket() {
  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  const state = { made: false, down: false };
  const fetchImpl: typeof fetch = async (input, init) => {
    const { host, pathname, searchParams } = new URL(String(input));
    if (host !== 'storage.test' || !searchParams.has('X-Amz-Signature')) throw new Error(`Unexpected fetch: ${host}`);
    if (state.down) return new Response('<Error><Code>SlowDown</Code></Error>', { status: 503 });
    const key = pathname.replace(/^\/files\//, '');
    if (init?.method === 'PUT' && key === '') state.made = true;
    else if (!state.made) return new Response('<Error><Code>NoSuchBucket</Code></Error>', { status: 404 });
    else if (init?.method === 'PUT') files.set(key, init.body as Uint8Array<ArrayBuffer>);
    else if (init?.method === 'DELETE') files.delete(key);
    else return files.has(key) ? new Response(files.get(key)) : new Response(null, { status: 404 });
    return new Response(null, { status: init?.method === 'DELETE' ? 204 : 200 });
  };
  return { files, state, fetchImpl };
}
