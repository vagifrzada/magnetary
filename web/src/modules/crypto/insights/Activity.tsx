import { formatMoney, type ActivityView, type Chain, type DisplayCurrency } from '@magnetary/shared';
import { useState } from 'react';
import { useT } from '../../../lib/i18n';
import { formatTokenAmount } from '../format';
import { messages } from './messages';
import { formatMoment, InsightCard } from './parts';

/** How many transfers show before Show all. */
const FIRST = 8;

const EXPLORERS: Record<Chain, { name: string; url: (txId: string) => string }> = {
  solana: { name: 'Solscan', url: (txId) => `https://solscan.io/tx/${txId}` },
  ethereum: { name: 'Etherscan', url: (txId) => `https://etherscan.io/tx/${txId}` },
};

const LINK_CLASS =
  'inline-flex min-h-11 shrink-0 items-center rounded-full px-3 text-sm font-semibold text-teal outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-track';

/** The wallet's latest transfers, newest first: what moved, what it was worth then and now, and a link to the explorer. */
export function Activity({
  rows,
  total,
  currency,
}: {
  rows: ActivityView[];
  total: number;
  currency: DisplayCurrency;
}) {
  const t = useT(messages);
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, FIRST);

  return (
    <InsightCard
      id="wallet-activity"
      title={t.activityTitle}
      aside={total > 0 && <span className="text-xs text-ink/72">{t.transfers(total)}</span>}
    >
      {rows.length === 0 ? (
        <p className="mt-2 text-sm">{t.noTransfers}</p>
      ) : (
        <>
          <ul className="mt-1 divide-y divide-ink/8">
            {shown.map((row, index) => {
              const into = row.direction === 'in';
              const what = `${formatTokenAmount(row.amount)} ${row.symbol}`;
              const explorer = EXPLORERS[row.chain];
              return (
                <li key={`${row.chain}:${row.txId}:${index}`} className="flex items-center gap-3 py-1.5">
                  <span
                    aria-hidden="true"
                    className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold ${into ? 'bg-mint text-teal' : 'bg-blush text-ink'}`}
                  >
                    {into ? '↓' : '↑'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">
                      {into ? t.received : t.sent} <span className="num">{what}</span>
                    </p>
                    <p className="text-xs text-ink/72">{formatMoment(row.at)}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="num text-sm font-bold">
                      {row.thenMinor === null ? '—' : formatMoney(row.thenMinor, currency)}
                    </p>
                    {row.nowMinor !== null && (
                      <p className="num text-xs text-ink/72">{t.now(formatMoney(row.nowMinor, currency))}</p>
                    )}
                  </div>
                  <a
                    href={explorer.url(row.txId)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t.viewLabel(into, what, formatMoment(row.at), explorer.name)}
                    className={LINK_CLASS}
                  >
                    {t.view}
                  </a>
                </li>
              );
            })}
          </ul>
          {rows.length > FIRST && (
            <button type="button" onClick={() => setAll(!all)} className={`mt-1 ${LINK_CLASS}`}>
              {all ? t.showFewer : t.showAll(rows.length)}
            </button>
          )}
          {all && total > rows.length && <p className="mt-1 text-xs text-ink/72">{t.latest(rows.length, total)}</p>}
        </>
      )}
    </InsightCard>
  );
}
