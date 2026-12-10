import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

// `npx tsx scripts/crypto-stub.ts`: one local server that answers for the three crypto providers from the recorded
// fixtures in server/test/fixtures/crypto/, so the end-to-end run never calls a live API and needs no key. Point the
// API at it with HELIUS_RPC_URL=http://localhost:4200/helius, ALCHEMY_URL_TEMPLATE=http://localhost:4200/alchemy/{slug}
// and LLAMA_URL=http://localhost:4200/llama. Every wallet gets the same answers whatever its address, and a key in the
// URL is ignored. Anything it has no fixture for is a 404 that says what was asked, so a missing route fails loudly.

const PORT = Number(process.env.CRYPTO_STUB_PORT || 4200);
const FIXTURES = new URL('../test/fixtures/crypto/', import.meta.url);

/** The fixture's own text, so integers above 2^53 reach the client with every digit. */
const text = (name: string) => readFileSync(new URL(name, FIXTURES), 'utf8');
const json = (name: string) => JSON.parse(text(name)) as any;

class NotFound extends Error {}

type Reply = { status: number; body: string };
const ok = (body: string): Reply => ({ status: 200, body });
const rpcResult = (result: unknown) => ok(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));

/** Helius: JSON-RPC at `/helius/`, told apart by `method`. */
function helius(method: string, params: any): Reply {
  switch (method) {
    case 'searchAssets':
      // One short page, so the provider stops after it.
      return params.page > 1
        ? rpcResult({ total: 0, limit: params.limit, page: params.page, items: [] })
        : ok(text('helius-search-assets.json'));
    case 'getBalance':
      return rpcResult({
        context: { slot: 1 },
        value: json('helius-search-assets.json').result.nativeBalance.lamports,
      });
    case 'getTransactionsForAddress': {
      const config = params[1] ?? {};
      // A run resuming after the last slot it saw finds nothing new.
      if (config.filters?.slot) return rpcResult({ data: [], paginationToken: null });
      return ok(text(config.paginationToken ? 'helius-txs-page2.json' : 'helius-txs-page1.json'));
    }
  }
  throw new NotFound(`Helius method ${method}`);
}

/** Alchemy: JSON-RPC at `/alchemy/{slug}/{key}`, told apart by `method`. */
function alchemy(slug: string, method: string, params: any): Reply {
  if (slug !== 'eth-mainnet') throw new NotFound(`Alchemy network ${slug}`);
  switch (method) {
    case 'eth_blockNumber':
      return ok(text('alchemy-block-number.json'));
    case 'eth_getBalance':
      return ok(text('alchemy-balance.json'));
    case 'alchemy_getTokenBalances':
      return ok(text('alchemy-token-balances.json'));
    case 'alchemy_getTokenMetadata':
      return ok(text('alchemy-token-metadata.json'));
    case 'alchemy_getAssetTransfers': {
      const query = params[0] ?? {};
      if (query.toAddress) return ok(text('alchemy-transfers-to.json'));
      // The provider restarts a full page at the last block it saw, so the second page is asked for from there.
      const firstPage = json('alchemy-transfers-from-page1.json').result;
      const lastBlock = BigInt(firstPage.transfers.at(-1).blockNum);
      return ok(
        text(
          BigInt(query.fromBlock) < lastBlock
            ? 'alchemy-transfers-from-page1.json'
            : 'alchemy-transfers-from-page2.json',
        ),
      );
    }
  }
  throw new NotFound(`Alchemy method ${method}`);
}

/** DefiLlama: `/llama/prices/current/{ids}` and `/llama/batchHistorical?coins=…`. */
function llama(path: string, search: URLSearchParams): Reply {
  if (path.startsWith('prices/current/')) {
    const wanted = decodeURIComponent(path.slice('prices/current/'.length)).split(',');
    const known = json('llama-current.json').coins;
    // A coin it has no quote for is left out, as the real service does.
    return ok(
      JSON.stringify({ coins: Object.fromEntries(wanted.filter((id) => id in known).map((id) => [id, known[id]])) }),
    );
  }
  if (path === 'batchHistorical') {
    const asked = JSON.parse(search.get('coins') ?? '{}') as Record<string, number[]>;
    const known = json('llama-batch-historical.json').coins;
    // Every asked moment gets a point at that moment, priced like the first point the fixture holds for the coin.
    const coins = Object.fromEntries(
      Object.entries(asked)
        .filter(([id]) => id in known)
        .map(([id, stamps]) => [
          id,
          {
            symbol: known[id].symbol,
            prices: stamps.map((timestamp) => ({ timestamp, price: known[id].prices[0].price, confidence: 0.99 })),
          },
        ]),
    );
    return ok(JSON.stringify({ coins }));
  }
  throw new NotFound(`DefiLlama path /${path}`);
}

async function bodyOf(request: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return chunks.length === 0 ? {} : JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function answer(request: IncomingMessage): Promise<Reply> {
  const url = new URL(request.url ?? '/', 'http://stub');
  const [, provider = '', ...rest] = url.pathname.split('/');
  if (request.method === 'GET' && provider === 'health') return ok('ok');
  if (request.method === 'GET' && provider === 'llama') return llama(rest.join('/'), url.searchParams);
  if (request.method === 'POST' && (provider === 'helius' || provider === 'alchemy')) {
    const { method, params } = await bodyOf(request);
    return provider === 'helius' ? helius(method, params) : alchemy(rest[0] ?? '', method, params);
  }
  throw new NotFound(`${request.method} ${url.pathname}`);
}

function reply(response: ServerResponse, { status, body }: Reply) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(body);
}

createServer((request, response) => {
  answer(request).then(
    (result) => reply(response, result),
    (error: unknown) => {
      const message =
        error instanceof NotFound
          ? `crypto-stub has nothing for ${error.message}.`
          : `crypto-stub failed: ${String(error)}`;
      console.error(message);
      reply(response, { status: error instanceof NotFound ? 404 : 500, body: JSON.stringify({ error: message }) });
    },
  );
}).listen(PORT, () => console.log(`Crypto stub listening on http://localhost:${PORT}`));
