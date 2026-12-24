/** What a contract's name ends with after its coin. */
const QUOTES = ['PERP', 'USDT', 'USDC', 'USD'];

/** The coin a futures contract is on: 'btcusdt', 'BTC/USDT:USDT', 'BTC-PERP' and 'BTCUSDT.P' are all 'BTC'. */
export function baseCoin(contract: string): string {
  let coin = contract
    .toUpperCase()
    .trim()
    .replace(/\.P$/, '')
    .replace(/[^A-Z0-9]/g, '');
  for (;;) {
    const quote = QUOTES.find((end) => coin.endsWith(end) && coin.length > end.length);
    if (quote === undefined) return coin;
    coin = coin.slice(0, -quote.length);
  }
}
