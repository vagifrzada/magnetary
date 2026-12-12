import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { afterLastMutation } from './queries';

const KEY = ['things', 'tick'];

/** Starts a mutation under KEY that settles when the test says so, and checks for the last one when it does. */
function start(client: QueryClient, then: () => void) {
  let finish!: () => void;
  const answer = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const mutation = client.getMutationCache().build(client, {
    mutationKey: KEY,
    mutationFn: () => answer,
    onSettled: () => afterLastMutation(client, KEY, then),
  });
  const done = mutation.execute(undefined);
  return { finish, done };
}

const aBeat = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('afterLastMutation', () => {
  it('runs once when mutations settle together', async () => {
    const client = new QueryClient();
    const then = vi.fn();
    const first = start(client, then);
    const second = start(client, then);

    first.finish();
    second.finish();
    await Promise.all([first.done, second.done]);
    await aBeat();

    expect(then).toHaveBeenCalledTimes(1);
  });

  it('waits for a mutation that is still on its way', async () => {
    const client = new QueryClient();
    const then = vi.fn();
    const first = start(client, then);
    const second = start(client, then);

    first.finish();
    await first.done;
    await aBeat();
    expect(then).not.toHaveBeenCalled();

    second.finish();
    await second.done;
    await aBeat();
    expect(then).toHaveBeenCalledTimes(1);
  });

  it('keeps the checks of different keys apart', async () => {
    const client = new QueryClient();
    const tick = vi.fn();
    const other = vi.fn();
    const first = start(client, tick);

    first.finish();
    await first.done;
    afterLastMutation(client, ['things', 'reorder'], other);
    await aBeat();

    expect(tick).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
  });
});
