/**
 * The `data:` payload of each server-sent event in `body`, in order. Multi-line data is joined with `\n`; comment lines
 * and events without data are skipped.
 */
export async function* sseData(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const decoder = new TextDecoder();
  let buffer = '';
  let data: string[] = [];

  function* lines(final: boolean): Generator<string> {
    let at: number;
    while ((at = buffer.search(/\r\n|\r|\n/)) >= 0) {
      // A `\r` at the very end may be the first half of a `\r\n` split across two chunks.
      if (!final && at === buffer.length - 1 && buffer[at] === '\r') break;
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + (buffer.startsWith('\r\n', at) ? 2 : 1));
      yield line;
    }
    if (final && buffer) {
      yield buffer;
      buffer = '';
    }
  }

  function* take(line: string): Generator<string> {
    if (line === '') {
      if (data.length > 0) yield data.join('\n');
      data = [];
      return;
    }
    if (line.startsWith(':')) return;
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    if (field !== 'data') return;
    let value = colon < 0 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    data.push(value);
  }

  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      for (const line of lines(false)) yield* take(line);
    }
    buffer += decoder.decode();
    for (const line of lines(true)) yield* take(line);
    yield* take('');
  } finally {
    // Frees the connection when the reader stops early (an error, a timeout, `[DONE]`); a no-op once the stream ended.
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
