import type { BoardView, DisplayCurrency } from '@board/shared';
import { useId } from 'react';
import { RollingNumber } from '../../components/RollingNumber';

type NetWorthBandProps = {
  netWorth: BoardView['netWorth'];
  /** The currency of the response the amounts came from, not the one just picked. */
  currency: DisplayCurrency;
};

/*
 * The band runs edge to edge under the top bar on a phone and becomes a rounded panel on wider
 * screens. Its hem is the carpet row of the limit bars, so the two read as one weave.
 */
const BAND =
  'relative -mx-4 -mt-4 overflow-hidden bg-caspian px-6 pt-6 pb-8 text-surface sm:mx-0 sm:mt-0 sm:rounded-3xl';

function Hem() {
  return (
    <span aria-hidden="true" className="woven absolute inset-x-0 bottom-0 h-2.5 bg-seaglass/30" />
  );
}

/** Net worth across every account, with this month's change and the banks and crypto parts. */
export function NetWorthBand({ netWorth, currency }: NetWorthBandProps) {
  const titleId = useId();
  const change = netWorth.changeMonthMinor;

  return (
    <section aria-labelledby={titleId} className={BAND}>
      <h2 id={titleId} className="text-sm font-medium text-seaglass">
        Net worth
      </h2>
      <RollingNumber
        minor={netWorth.totalMinor}
        currency={currency}
        className="mt-1.5 block text-[clamp(2.25rem,11.5vw,3rem)] leading-none font-semibold tracking-[-0.02em]"
      />
      {change !== null && (
        <p className="mt-3 text-sm text-seaglass">
          {change > 0 && <Direction glyph="▲" word="Up" />}
          {change < 0 && <Direction glyph="▼" word="Down" />}
          <RollingNumber
            minor={Math.abs(change)}
            currency={currency}
            className="font-medium text-surface"
          />{' '}
          this month
        </p>
      )}
      <p className="mt-5 flex flex-wrap gap-x-6 gap-y-1 text-sm text-seaglass">
        <span>
          Banks{' '}
          <RollingNumber
            minor={netWorth.banksMinor}
            currency={currency}
            className="font-medium text-surface"
          />
        </span>
        <span>
          Crypto{' '}
          <RollingNumber
            minor={netWorth.cryptoMinor}
            currency={currency}
            className="font-medium text-surface"
          />
        </span>
      </p>
      <Hem />
    </section>
  );
}

/** The arrow is for the eye; screen readers hear the word. */
function Direction({ glyph, word }: { glyph: string; word: string }) {
  return (
    <>
      <span aria-hidden="true" className="mr-1.5 text-[0.7em] text-surface">
        {glyph}
      </span>
      <span className="sr-only">{word} </span>
    </>
  );
}

/** The band's shape while the board loads. */
export function NetWorthBandSkeleton() {
  return (
    <div aria-hidden="true" className={BAND}>
      <div className="h-3.5 w-20 rounded-full bg-seaglass/15" />
      <div className="mt-3 h-10 w-60 max-w-full rounded-lg bg-seaglass/15" />
      <div className="mt-6 h-3.5 w-52 rounded-full bg-seaglass/15" />
      <Hem />
    </div>
  );
}
