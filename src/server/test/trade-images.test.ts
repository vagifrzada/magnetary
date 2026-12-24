import { randomUUID } from 'node:crypto';
import type request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { loggedInAgent, resetDb, TEST_TODAY, testDeps } from './helpers';
import { type AppDeps, createApp, runJob } from './support/app';
import { fakeBucket, PNG } from './support/bucket';
import { tradeImages } from './support/schema';

type Trade = { id: string; imageIds: string[] };

describe('images on a trade', () => {
  let bucket: ReturnType<typeof fakeBucket>;
  let deps: AppDeps;
  let agent: request.Agent;
  const trade = { id: randomUUID(), date: TEST_TODAY, pnl: '10.00' };
  const add = (id: string, file: Buffer = PNG) =>
    agent.put(`/api/trading/trades/${trade.id}/images/${id}`).type('png').send(file);
  const shown = async () => {
    const month = await agent.get('/api/trading/months/2026-12?currency=USD').expect(200);
    return (month.body as { trades: Trade[] }).trades[0]?.imageIds;
  };

  beforeEach(async () => {
    bucket = fakeBucket();
    deps = await testDeps({ fetchImpl: bucket.fetchImpl });
    await resetDb(deps.db);
    agent = await loggedInAgent(createApp(deps));
    await agent.post('/api/trading/trades').send(trade).expect(201);
  });

  it('are stored, listed in order, read back byte for byte and deleted with their files', async () => {
    const [first, second] = [randomUUID(), randomUUID()];
    await add(first).expect(201);
    await add(second).expect(201);
    expect(await shown()).toEqual([first, second]);
    const read = await agent.get(`/api/trading/images/${first}`).expect(200);
    expect(read.headers).toMatchObject({ 'content-type': 'image/png', 'cache-control': 'private, no-store' });
    expect(PNG.equals(read.body as Buffer)).toBe(true);

    await agent.delete(`/api/trading/images/${first}`).expect(204);
    await agent.get(`/api/trading/images/${first}`).expect(404);
    expect([await shown(), bucket.files.size]).toEqual([[second], 1]);
    await agent.delete(`/api/trading/trades/${trade.id}`).expect(204);
    expect([bucket.files.size, await deps.db.select().from(tradeImages)]).toEqual([0, []]);
  });

  it('can be sent again: the same file changes nothing, another one under the id is refused', async () => {
    const id = randomUUID();
    await add(id).expect(201);
    await add(id).expect(200);
    expect((await add(id, Buffer.concat([PNG, PNG]))).body).toEqual({ error: 'id_conflict' });
    // The form's own retry sends the trade again as well.
    await agent.post('/api/trading/trades').send(trade).expect(200);
    expect(await shown()).toEqual([id]);
  });

  it('must be images, of a size and a number that make sense', async () => {
    const svg = await add(randomUUID(), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'));
    expect([svg.status, svg.body]).toEqual([415, { error: 'image_type' }]);
    const big = await add(randomUUID(), Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]));
    expect([big.status, big.body]).toEqual([413, { error: 'image_too_large' }]);
    for (let i = 0; i < 10; i++) await add(randomUUID()).expect(201);
    const extra = await add(randomUUID());
    expect([extra.status, extra.body]).toEqual([400, { error: 'too_many_images' }]);
    expect(bucket.files.size).toBe(10);
  });

  it('survive storage that is down: a failed upload can be retried, and a deleted file goes later', async () => {
    const id = randomUUID();
    bucket.state.down = true;
    const failed = await add(id);
    expect([failed.status, failed.body]).toEqual([503, { error: 'storage_unavailable' }]);
    expect(await shown()).toEqual([]);
    bucket.state.down = false;
    await add(id).expect(201);

    bucket.state.down = true;
    await agent.delete(`/api/trading/trades/${trade.id}`).expect(204);
    expect(bucket.files.size).toBe(1);
    bucket.state.down = false;
    await runJob(deps, 'trading', 'clear images');
    expect(bucket.files.size).toBe(1);
    await deps.db.update(tradeImages).set({ createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) });
    await runJob(deps, 'trading', 'clear images');
    expect([bucket.files.size, await deps.db.select().from(tradeImages)]).toEqual([0, []]);
  });
});
