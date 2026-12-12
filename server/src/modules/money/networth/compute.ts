import type { AccountView, DisplayCurrency } from '@magnetary/shared';
import type { RateBook } from '../fx/ratebook';

/** Non-archived bank and cash accounts plus the crypto value (USD cents), in the display currency at today's rate. */
export function netWorth(
  accounts: AccountView[],
  rates: RateBook,
  display: DisplayCurrency,
  today: string,
  cryptoUsdMinor: number,
): { totalMinor: number; banksMinor: number; cryptoMinor: number } {
  const banksMinor = accounts
    .filter((a) => !a.archived)
    .reduce((sum, a) => sum + rates.convert(a.balanceMinor, a.currency, display, today), 0);
  // No crypto needs no rate, so a board of AZN accounts keeps working before the first rates arrive.
  const cryptoMinor = cryptoUsdMinor === 0 ? 0 : rates.convert(cryptoUsdMinor, 'USD', display, today);
  return { totalMinor: banksMinor + cryptoMinor, banksMinor, cryptoMinor };
}
