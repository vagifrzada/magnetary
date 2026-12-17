import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createLimiter } from '../src/modules/crypto/http';
import { createPriceClient, createSolanaSymbols, priceId } from '../src/modules/crypto/prices';
import { ProviderError } from '../src/modules/crypto/types';

const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, 'fixtures/crypto', name), 'utf8'));

const ETH = 'ethereum:0x0000000000000000000000000000000000000000';
const SOL = 'solana:So11111111111111111111111111111111111111112';
const SOLANA_USDC = 'solana:EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const ETHEREUM_USDC = 'ethereum:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const ABSENT = 'ethereum:0x000000000000000000000000000000000000dead';

// The two moments the batch fixture was recorded for (2024-12-10 and 2024-12-11, midnight UTC).
const DAY_ONE = '2024-12-10T00:00:00.000Z';
const DAY_TWO = '2024-12-11T00:00:00.000Z';

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

const clientFor = (handler: (url: string) => unknown) => {
  const urls: string[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    return json(handler(url));
  }) as unknown as typeof fetch;
  return { client: createPriceClient(fetchImpl, 'https://llama.test', createLimiter(0)), urls };
};

const idsOf = (url: string) => decodeURIComponent(url.split('/prices/current/')[1]!).split(',');
const coinsOf = (url: string) => JSON.parse(new URL(url).searchParams.get('coins')!) as Record<string, number[]>;

describe('priceId', () => {
  it('maps price ids', () => {
    expect(priceId('ethereum', 'native')).toBe('ethereum:0x0000000000000000000000000000000000000000');
    expect(priceId('solana', 'native')).toBe('solana:So11111111111111111111111111111111111111112');
    expect(priceId('ethereum', '0xabc')).toBe('ethereum:0xabc');
    expect(priceId('solana', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')).toBe(SOLANA_USDC);
  });
});

describe('current prices', () => {
  it('returns only confident, known prices', async () => {
    const recorded = fixture('llama-current.json');
    const { client, urls } = clientFor(() => recorded);
    const prices = await client.current([ETH, SOL, SOLANA_USDC, ETHEREUM_USDC, ABSENT]);
    expect(urls).toEqual([
      `https://llama.test/prices/current/${[ETH, SOL, SOLANA_USDC, ETHEREUM_USDC, ABSENT].join(',')}`,
    ]);
    expect([...prices.keys()].sort()).toEqual([ETH, SOL, SOLANA_USDC, ETHEREUM_USDC].sort());
    expect(prices.get(ETH)).toBe(recorded.coins[ETH].price);
    expect(prices.has(ABSENT)).toBe(false);

    const doubtful = structuredClone(recorded);
    doubtful.coins[SOL].confidence = 0.5;
    const second = await clientFor(() => doubtful).client.current([ETH, SOL]);
    expect(second.has(SOL)).toBe(false);
    expect(second.get(ETH)).toBe(recorded.coins[ETH].price);
  });

  it('keeps a price that sits exactly on the confidence threshold', async () => {
    const edge = { coins: { [ETH]: { price: 1500, timestamp: 1, confidence: 0.9 } } };
    expect((await clientFor(() => edge).client.current([ETH])).get(ETH)).toBe(1500);
  });

  it('drops a price that is zero or negative', async () => {
    const coins = {
      [ETH]: { price: 0, timestamp: 1, confidence: 0.99 },
      [SOL]: { price: -3, timestamp: 1, confidence: 0.99 },
      [SOLANA_USDC]: { price: 1, timestamp: 1, confidence: 0.99 },
    };
    const prices = await clientFor(() => ({ coins })).client.current([ETH, SOL, SOLANA_USDC]);
    expect([...prices]).toEqual([[SOLANA_USDC, 1]]);
  });

  it('chunks 250 ids into three current calls', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => priceId('ethereum', `0x${i.toString(16).padStart(40, '0')}`));
    const { client, urls } = clientFor((url) => ({
      coins: Object.fromEntries(idsOf(url).map((id) => [id, { price: 2, timestamp: 1, confidence: 0.99 }])),
    }));
    const prices = await client.current(ids);
    expect(urls).toHaveLength(3);
    expect(urls.map((url) => idsOf(url).length)).toEqual([100, 100, 50]);
    expect(urls.every((url) => url.length < 9000)).toBe(true);
    expect(prices.size).toBe(250);
  });

  it('asks nothing when there are no ids, and asks once for a repeated id', async () => {
    const { client, urls } = clientFor(() => ({ coins: {} }));
    expect((await client.current([])).size).toBe(0);
    expect(urls).toEqual([]);
    await client.current([ETH, ETH]);
    expect(idsOf(urls[0]!)).toEqual([ETH]);
  });

  it('turns a failed call into a provider error without the query string', async () => {
    const fetchImpl = (async () => new Response('nope', { status: 400 })) as unknown as typeof fetch;
    const client = createPriceClient(fetchImpl, 'https://llama.test', createLimiter(0));
    await expect(client.current([ETH])).rejects.toBeInstanceOf(ProviderError);
  });
});

describe('historical prices', () => {
  const requests = [ETH, SOL, SOLANA_USDC, ETHEREUM_USDC, ABSENT].flatMap((id) => [
    { id, at: DAY_ONE },
    { id, at: DAY_TWO },
  ]);

  it('prices history at the requested moment within six hours', async () => {
    const recorded = fixture('llama-batch-historical.json');
    const { client, urls } = clientFor(() => recorded);
    const prices = await client.historical(requests);
    expect(urls).toHaveLength(1);
    expect(urls[0]!.startsWith('https://llama.test/batchHistorical?coins=')).toBe(true);
    expect(coinsOf(urls[0]!)[ETH]).toEqual([1733788800, 1733875200]);
    expect(prices.size).toBe(8);
    expect(prices.get(`${ETH}@${DAY_ONE}`)).toBe(3717.31);
    expect(prices.get(`${ETH}@${DAY_TWO}`)).toBe(3627.68);
    expect(prices.get(`${SOL}@${DAY_ONE}`)).toBe(217.75);
    expect(prices.get(`${SOLANA_USDC}@${DAY_TWO}`)).toBe(0.999159);
    expect(prices.has(`${ABSENT}@${DAY_ONE}`)).toBe(false);
  });

  it('ignores a point seven hours away and keeps one five hours away', async () => {
    const recorded = fixture('llama-batch-historical.json');
    recorded.coins[ETH].prices[1].timestamp = 1733875200 + 7 * 3600;
    recorded.coins[SOL].prices[1].timestamp = 1733875200 - 5 * 3600;
    const prices = await clientFor(() => recorded).client.historical(requests);
    expect(prices.has(`${ETH}@${DAY_TWO}`)).toBe(false);
    expect(prices.get(`${ETH}@${DAY_ONE}`)).toBe(3717.31);
    expect(prices.get(`${SOL}@${DAY_TWO}`)).toBe(213.81);
  });

  it('drops a low-confidence point', async () => {
    const recorded = fixture('llama-batch-historical.json');
    recorded.coins[ETH].prices[0].confidence = 0.5;
    const prices = await clientFor(() => recorded).client.historical(requests);
    expect(prices.has(`${ETH}@${DAY_ONE}`)).toBe(false);
    expect(prices.get(`${ETH}@${DAY_TWO}`)).toBe(3627.68);
  });

  it('drops a point whose price is zero or negative', async () => {
    const recorded = fixture('llama-batch-historical.json');
    recorded.coins[ETH].prices[0].price = 0;
    recorded.coins[ETH].prices[1].price = -5;
    const prices = await clientFor(() => recorded).client.historical(requests);
    expect(prices.has(`${ETH}@${DAY_ONE}`)).toBe(false);
    expect(prices.has(`${ETH}@${DAY_TWO}`)).toBe(false);
    expect(prices.get(`${SOL}@${DAY_TWO}`)).toBe(213.81);
  });

  it('matches each moment of one token to its own point', async () => {
    const recorded = fixture('llama-batch-historical.json');
    // The provider answers in the order asked, but a moment with no data may be skipped.
    recorded.coins[ETH].prices.shift();
    const prices = await clientFor(() => recorded).client.historical(requests);
    expect(prices.has(`${ETH}@${DAY_ONE}`)).toBe(false);
    expect(prices.get(`${ETH}@${DAY_TWO}`)).toBe(3627.68);
  });

  it('splits a long list into calls under 8,000 characters and merges the answers', async () => {
    const start = Date.parse(DAY_ONE);
    const many = Array.from({ length: 1500 }, (_, i) => ({ id: ETH, at: new Date(start + i * 60_000).toISOString() }));
    const { client, urls } = clientFor((url) => ({
      coins: Object.fromEntries(
        Object.entries(coinsOf(url)).map(([id, stamps]) => [
          id,
          { symbol: 'ETH', prices: stamps.map((timestamp) => ({ timestamp, price: 2000, confidence: 0.99 })) },
        ]),
      ),
    }));
    const prices = await client.historical(many);
    expect(urls.length).toBeGreaterThan(1);
    expect(urls.every((url) => url.length < 8000)).toBe(true);
    expect(prices.size).toBe(1500);
    expect(prices.get(`${ETH}@${many[1499]!.at}`)).toBe(2000);
  });

  it('asks nothing when there are no requests', async () => {
    const { client, urls } = clientFor(() => ({ coins: {} }));
    expect((await client.historical([])).size).toBe(0);
    expect(urls).toEqual([]);
  });
});

describe('Solana token symbols', () => {
  const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

  it('upper-cases the symbol of each known mint and leaves an unknown one out', async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      urls.push(String(input));
      return json(fixture('llama-current.json'));
    }) as unknown as typeof fetch;
    const symbols = await createSolanaSymbols(
      fetchImpl,
      'https://llama.test',
      createLimiter(0),
    )([USDC_MINT, 'unknownMint']);
    expect(symbols).toEqual(new Map([[USDC_MINT, 'USDC']]));
    expect(urls).toHaveLength(1);
    expect(idsOf(urls[0]!)).toEqual([SOLANA_USDC, 'solana:unknownMint']);
  });

  it('skips a symbol that is empty, too long or not text', async () => {
    const fetchImpl = vi.fn(async () =>
      json({
        coins: {
          'solana:a': { symbol: '' },
          'solana:b': { symbol: 'X'.repeat(33) },
          'solana:c': { symbol: 7 },
          'solana:d': { symbol: 'ok' },
        },
      }),
    ) as unknown as typeof fetch;
    const symbols = await createSolanaSymbols(fetchImpl, 'https://llama.test', createLimiter(0))(['a', 'b', 'c', 'd']);
    expect(symbols).toEqual(new Map([['d', 'OK']]));
  });
});
