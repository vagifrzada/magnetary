import type { DisplayCurrency } from '@magnetary/shared';
import { formatSignedMoney } from '../../lib/format';
import { tinyAmount } from './format';

export type MoneyBar = {
  key: string;
  label: string;
  minor: number;
  /** No bar at all: nothing was traded. */ empty?: boolean;
};

/** The height, in px, the largest rise and the largest fall share. */
const HEIGHT = 130;
/** The room, in px, a figure needs beside the end of its bar. */
const FIGURE = 18;

/** Profit as columns up from a line and loss as columns down from it, each with its figure. Scrolls when there are many. */
export function MoneyBars({ bars, currency }: { bars: MoneyBar[]; currency: DisplayCurrency }) {
  const high = Math.max(0, ...bars.map((bar) => bar.minor));
  const low = Math.max(0, ...bars.map((bar) => -bar.minor));
  const scale = HEIGHT / (high + low || 1);
  const size = (minor: number) => Math.max(3, Math.round(Math.abs(minor) * scale));

  return (
    <div className="mt-3 overflow-x-auto pb-1">
      <div aria-hidden="true" className="grid min-w-full grid-flow-col auto-cols-[minmax(2.75rem,1fr)]">
        {bars.map((bar) => {
          const figure = <span className="num block text-center text-xs font-semibold">{tinyAmount(bar.minor)}</span>;
          const drawn = !bar.empty;
          return (
            <div key={bar.key} title={drawn ? formatSignedMoney(bar.minor, currency) : undefined} className="text-ink">
              <div className="flex flex-col justify-end px-1" style={{ height: Math.round(high * scale) + FIGURE }}>
                {drawn && bar.minor >= 0 && (
                  <>
                    {figure}
                    <div
                      className="mx-auto w-full max-w-9 rounded-t-lg bg-mint-deep"
                      style={{ height: bar.minor === 0 ? 0 : size(bar.minor) }}
                    />
                  </>
                )}
              </div>
              <div className="h-px bg-ink/25" />
              <div className="px-1" style={{ height: low === 0 ? 0 : Math.round(low * scale) + FIGURE }}>
                {drawn && bar.minor < 0 && (
                  <>
                    <div
                      className="mx-auto w-full max-w-9 rounded-b-lg bg-blush-deep"
                      style={{ height: size(bar.minor) }}
                    />
                    {figure}
                  </>
                )}
              </div>
              <span className="mt-1 block truncate text-center text-xs text-ink/72">{bar.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
