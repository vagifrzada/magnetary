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
  const send = (id: string, file: Buffer = PNG) => agent.put(`/api/trading/images/${id}`).type('png').send(file);
  const save = (imageIds: string[]) => agent.patch(`/api/trading/trades/${trade.id}`).send({ imageIds });
  const age = (hours: number) =>
    deps.db.update(tradeImages).set({ createdAt: new Date(Date.now() - hours * 60 * 60 * 1000) });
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

  it('are sent before the trade, which takes them when saved, and go with their files when it lets go of them', async () => {
    const [first, second, third] = [randomUUID(), randomUUID(), randomUUID()];
    for (const id of [first, second, third]) await send(id).expect(201);
    await agent.get(`/api/trading/images/${first}`).expect(404);
    const other = { ...trade, id: randomUUID(), imageIds: [third] };
    expect((await agent.post('/api/trading/trades').send(other).expect(201)).body).toMatchObject({ imageIds: [third] });
    // The same save again, as after a lost answer.
    await agent.post('/api/trading/trades').send(other).expect(200);
    await agent.delete(`/api/trading/trades/${other.id}`).expect(204);

    expect((await save([second, first]).expect(200)).body).toMatchObject({ imageIds: [first, second] });
    expect(await shown()).toEqual([first, second]);
    const read = await agent.get(`/api/trading/images/${first}`).expect(200);
    expect(read.headers).toMatchObject({ 'content-type': 'image/png', 'cache-control': 'private, no-store' });
    expect(PNG.equals(read.body as Buffer)).toBe(true);

    // A save that says nothing of images keeps them.
    await agent.patch(`/api/trading/trades/${trade.id}`).send({ note: 'Kept' }).expect(200);
    await save([second]).expect(200);
    await agent.get(`/api/trading/images/${first}`).expect(404);
    expect([await shown(), bucket.files.size]).toEqual([[second], 1]);
    await agent.delete(`/api/trading/trades/${trade.id}`).expect(204);
    expect([bucket.files.size, await deps.db.select().from(tradeImages)]).toEqual([0, []]);
  });

  it('can be sent again: the same file changes nothing, another one under the id is refused', async () => {
    const id = randomUUID();
    await send(id).expect(201);
    await send(id).expect(200);
    expect((await send(id, Buffer.concat([PNG, PNG]))).body).toEqual({ error: 'id_conflict' });
    await save([id]).expect(200);
    await send(id).expect(200);
    expect(await shown()).toEqual([id]);
  });

  it('are taken only when they are there to take, and then all or none', async () => {
    const [mine, used] = [randomUUID(), randomUUID()];
    await send(mine).expect(201);
    await send(used).expect(201);
    await agent
      .post('/api/trading/trades')
      .send({ ...trade, id: randomUUID(), imageIds: [used] })
      .expect(201);
    for (const wrong of [used, randomUUID()]) {
      const refused = await agent
        .patch(`/api/trading/trades/${trade.id}`)
        .send({ note: 'Not saved', imageIds: [mine, wrong] });
      expect([refused.status, refused.body]).toEqual([400, { error: 'unknown_image' }]);
      const added = await agent.post('/api/trading/trades').send({ ...trade, id: randomUUID(), imageIds: [wrong] });
      expect([added.status, added.body]).toEqual([400, { error: 'unknown_image' }]);
    }
    const month = await agent.get('/api/trading/months/2026-12?currency=USD').expect(200);
    const { trades } = month.body as { trades: (Trade & { note: string })[] };
    expect(trades.map(({ note, imageIds }) => [note, imageIds])).toEqual([
      ['', []],
      ['', [used]],
    ]);
  });

  it('must be images, of a size and a number that make sense', async () => {
    const svg = await send(randomUUID(), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'));
    expect([svg.status, svg.body]).toEqual([415, { error: 'image_type' }]);
    const big = await send(randomUUID(), Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]));
    expect([big.status, big.body]).toEqual([413, { error: 'image_too_large' }]);
    const many = await save(Array.from({ length: 11 }, () => randomUUID()));
    expect([many.status, many.body]).toMatchObject([400, { error: 'validation', issues: [{ path: ['imageIds'] }] }]);
    expect(bucket.files.size).toBe(0);
  });

  it('survive storage that is down: a failed upload can be retried, and a deleted file goes later', async () => {
    const id = randomUUID();
    bucket.state.down = true;
    const failed = await send(id);
    expect([failed.status, failed.body]).toEqual([503, { error: 'storage_unavailable' }]);
    // Its row is there, but not its file.
    expect((await save([id])).body).toEqual({ error: 'unknown_image' });
    bucket.state.down = false;
    await send(id).expect(201);
    await save([id]).expect(200);

    bucket.state.down = true;
    await agent.delete(`/api/trading/trades/${trade.id}`).expect(204);
    expect(bucket.files.size).toBe(1);
    bucket.state.down = false;
    // A form may stay open for hours before it is saved.
    await age(23);
    await runJob(deps, 'trading', 'clear images');
    expect(bucket.files.size).toBe(1);
    await age(25);
    await runJob(deps, 'trading', 'clear images');
    expect([bucket.files.size, await deps.db.select().from(tradeImages)]).toEqual([0, []]);
  });
});
