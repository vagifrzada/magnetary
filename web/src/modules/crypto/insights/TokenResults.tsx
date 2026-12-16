import { formatMoney, type DisplayCurrency, type TokenResultView } from '@magnetary/shared';
import { formatSignedMoney, formatSignedPercent } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { formatTokenAmount } from '../format';
import { messages } from './messages';
import { formatUsdPrice, InsightCard } from './parts';

const tone = (minor: number) => (minor > 0 ? 'text-teal' : minor < 0 ? 'text-pomegranate' : 'text-ink');

/** Each token's result: the average price it came in at, what was put in less taken out, what it is worth and the gain. */
export function TokenResults({ tokens, currency }: { tokens: TokenResultView[]; currency: DisplayCurrency }) {
  const t = useT(messages);
  const [colToken, colAvgPrice, colNetIn, colWorth, colGain] = t.resultsHead;
  return (
    <InsightCard id="wallet-results" title={t.resultsTitle}>
      {tokens.length === 0 ? (
        <p className="mt-2 text-sm">{t.noResults}</p>
      ) : (
        <div className="-mx-1 mt-2 overflow-x-auto">
          <table aria-labelledby="wallet-results" className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-xs text-ink/72">
                <th scope="col" className="px-1 py-1.5 text-left font-semibold">
                  {colToken}
                </th>
                <th scope="col" className="px-1 py-1.5 text-right font-semibold">
                  {colAvgPrice}
                </th>
                <th scope="col" className="px-1 py-1.5 text-right font-semibold">
                  {colNetIn}
                </th>
                <th scope="col" className="px-1 py-1.5 text-right font-semibold">
                  {colWorth}
                </th>
                <th scope="col" className="px-1 py-1.5 text-right font-semibold">
                  {colGain}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/8">
              {tokens.map((token) => (
                <tr key={`${token.chain}:${token.token}`}>
                  <th scope="row" className="px-1 py-2 text-left font-normal">
                    <span className="block font-semibold">{token.symbol}</span>
                    <span className="num block text-xs text-ink/72">
                      {token.amount === '0' ? t.noneLeft : t.held(formatTokenAmount(token.amount))}
                    </span>
                  </th>
                  <td className="num px-1 py-2 text-right">
                    {token.avgInUsd === null ? '—' : formatUsdPrice(token.avgInUsd)}
                  </td>
                  <td className="num px-1 py-2 text-right">{formatMoney(token.inMinor - token.outMinor, currency)}</td>
                  <td className="num px-1 py-2 text-right">{formatMoney(token.valueMinor, currency)}</td>
                  <td className={`num px-1 py-2 text-right font-bold ${tone(token.gainMinor)}`}>
                    <span className="block">{formatSignedMoney(token.gainMinor, currency)}</span>
                    {token.gainPct !== null && (
                      <span className="block text-xs font-semibold">{formatSignedPercent(token.gainPct)}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </InsightCard>
  );
}
