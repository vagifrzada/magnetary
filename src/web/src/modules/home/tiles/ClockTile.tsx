import { HOME_TILES, type ClockTile } from '@magnetary/shared';
import { memo, type CSSProperties } from 'react';
import { TileFrame } from '../../../components/Tile';
import { textOf, useT } from '../../../lib/i18n';
import { useNow } from '../../../lib/useNow';
import { defineTile, type TileProps } from '../../types';
import { clockParts, dayLeftLabel } from '../clock';
import { messages } from '../messages';

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const HOUR_LABELS = [0, 6, 12, 18];

/**
 * The day as 24 coins, one an hour: the hours gone are the logo's coin, the current one fills like a pie with its
 * minutes and wears a ring, the rest are empty. It only repeats what the time says, so a screen reader skips it. It is
 * drawn once a minute, not on each tick of the seconds.
 */
const DayCoins = memo(function DayCoins({ minuteOfDay }: { minuteOfDay: number }) {
  const hourNow = Math.floor(minuteOfDay / 60);
  const fill = (minuteOfDay % 60) * 6;

  return (
    <div aria-hidden="true" className="mt-4 @lg:mt-5">
      <div className="grid grid-cols-24 gap-[3px] @sm:gap-1 @lg:gap-1.5">
        {HOURS.map((hour) => (
          <span
            key={hour}
            className={`aspect-square rounded-full ${
              hour < hourNow
                ? 'bg-coin'
                : hour === hourNow
                  ? 'ring-[1.5px] ring-coin ring-offset-[1.5px] ring-offset-night'
                  : 'bg-white/14'
            }`}
            style={
              hour === hourNow
                ? ({
                    background: `conic-gradient(var(--color-coin) ${fill}deg, color-mix(in oklab, var(--color-white) 14%, transparent) 0)`,
                  } satisfies CSSProperties)
                : undefined
            }
          />
        ))}
      </div>
      <div className="num num-public mt-1.5 grid grid-cols-24 gap-[3px] text-[11px] font-semibold text-white/75 @sm:gap-1 @lg:gap-1.5">
        {HOUR_LABELS.map((hour) => (
          <span key={hour} className="justify-self-center whitespace-nowrap" style={{ gridColumnStart: hour + 1 }}>
            {String(hour).padStart(2, '0')}
          </span>
        ))}
      </div>
    </div>
  );
});

/**
 * The clock: the 24-hour time in the app's zone with the seconds raised beside it, the day and date with what is left
 * of the day on its right, and the day drawn as 24 coins. The figures are not money, so privacy mode leaves them
 * readable (`num-public`).
 */
function ClockTileView({ data }: TileProps<ClockTile>) {
  const t = useT(messages);
  const { hourMinute, second, weekday, monthDay, secondOfDay } = clockParts(useNow(), data.timeZone);

  return (
    <TileFrame title={t.clock} tone="ink" hideTitle className="@container flex flex-col justify-center">
      <div className="flex items-end justify-between gap-3">
        <p className="num num-public flex items-start leading-[0.8] font-extrabold">
          <span className="text-[60px] tracking-[-0.04em] @lg:text-[88px]">{hourMinute}</span>
          <span className="ml-1.5 text-xl text-white/75 @lg:ml-2 @lg:text-[28px]">{second}</span>
        </p>
        <div className="num num-public min-w-0 pb-0.5 text-right leading-tight">
          <p className="text-base font-bold @lg:text-lg">{weekday}</p>
          <p className="text-sm font-semibold text-white/75">{monthDay}</p>
          <p className="mt-1 text-xs font-semibold text-white/75">{dayLeftLabel(secondOfDay)}</p>
        </div>
      </div>
      <DayCoins minuteOfDay={Math.floor(secondOfDay / 60)} />
    </TileFrame>
  );
}

export const clockTile = defineTile<ClockTile>({
  id: HOME_TILES.clock,
  get title() {
    return textOf({ en: 'Clock', az: 'Saat' });
  },
  order: 22,
  size: 'wide',
  Component: ClockTileView,
});
