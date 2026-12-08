import { lastDayOfMonth, type DisplayCurrency, type LimitView } from '@board/shared';
import { RollingNumber } from '../../components/RollingNumber';
import { WovenBar } from '../../components/WovenBar';
import { formatDay, formatSpentOfLimit } from '../../lib/format';
import { useKnitOnce } from '../../lib/useKnitOnce';
import { Section } from './parts';

type LimitsListProps = {
  limits: LimitView[];
  leftToSpendMinor: number;
  /** The currency of the board response that left to spend came from. */
  currency: DisplayCurrency;
  month: string;
};

/** A woven bar per category limit, closed off by what is left to spend this month. */
export function LimitsList({ limits, leftToSpendMinor, currency, month }: LimitsListProps) {
  const lastDay = formatDay(`${month}-${lastDayOfMonth(month)}`);

  return (
    <Section title="Limits">
      {limits.length === 0 ? (
        <p className="px-2 py-3 text-base text-ink/65">No limits set. Add one in Settings.</p>
      ) : (
        <>
          <LimitBars limits={limits} />
          <div className="mx-2 mt-7 flex items-baseline justify-between gap-4 border-t border-caspian/20 pt-4">
            <span className="text-base text-ink">{`Left to spend until ${lastDay}`}</span>
            <RollingNumber
              minor={leftToSpendMinor}
              currency={currency}
              className={`shrink-0 text-2xl font-semibold tracking-[-0.01em] ${
                leftToSpendMinor < 0 ? 'text-pomegranate' : 'text-ink'
              }`}
            />
          </div>
        </>
      )}
    </Section>
  );
}

/*
 * The spent and limit amounts are written out beside each bar, so the state never rests on colour
 * alone (saffron is hard to tell apart for some people). The bar carries the same words for screen
 * readers, so the visible line is hidden from them.
 */
function LimitBars({ limits }: { limits: LimitView[] }) {
  const knit = useKnitOnce();

  return (
    <ul className="mt-3 flex flex-col gap-5 px-2">
      {limits.map((limit) => {
        const amounts = formatSpentOfLimit(limit.spentMinor, limit.limitMinor, limit.currency);
        return (
          <li key={limit.categoryId}>
            <div aria-hidden="true" className="mb-2 flex items-baseline justify-between gap-4">
              <span className="min-w-0 truncate text-base text-ink">{limit.name}</span>
              <span
                className={`num shrink-0 text-sm ${
                  limit.state === 'over' ? 'font-medium text-pomegranate' : 'text-ink'
                }`}
              >
                {amounts}
              </span>
            </div>
            <WovenBar
              spentMinor={limit.spentMinor}
              limitMinor={limit.limitMinor}
              knit={knit}
              label={`${limit.name} ${amounts}`}
            />
          </li>
        );
      })}
    </ul>
  );
}

/** The limits section's shape while the board loads. */
export function LimitsSkeleton() {
  return (
    <Section title="Limits" busy>
      <div aria-hidden="true" className="mt-3 flex flex-col gap-5 px-2">
        {['44%', '30%'].map((width) => (
          <div key={width}>
            <div className="mb-2.5 h-3 rounded-full bg-ink/8" style={{ width }} />
            <div className="h-3 rounded-[3px] bg-ink/8" />
          </div>
        ))}
      </div>
    </Section>
  );
}
