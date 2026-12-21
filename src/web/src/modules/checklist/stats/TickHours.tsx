import type { ChecklistStatsView } from '@magnetary/shared';
import { ChartTable } from '../../../components/ChartTable';
import { TileFrame } from '../../../components/Tile';
import { formatPeriod } from '../../../lib/periodLabel';
import { useT } from '../../../lib/i18n';
import { clockTime } from './format';
import { messages } from './messages';

const LABELS = [0, 6, 12, 18];

/** 24 bars: how many to-dos got ticked in each hour of the day. */
export function TickHours({ data }: { data: ChecklistStatsView }) {
  const t = useT(messages);
  const { hours } = data;
  const max = Math.max(...hours);
  const busiest = hours.indexOf(max);
  const span = (hour: number) => `${clockTime(hour * 60)}–${clockTime(((hour + 1) % 24) * 60)}`;

  return (
    <TileFrame title={t.whenYouTick} titleStyle="heading">
      {max === 0 ? (
        <p className="mt-1 text-sm">{t.noTimesYet}</p>
      ) : (
        <>
          <p className="num num-public mt-1 text-sm">{t.busiest(span(busiest))}</p>
          <div aria-hidden="true" className="mt-3 flex h-28 items-end gap-[3px]">
            {hours.map((count, hour) => (
              <span
                key={hour}
                title={`${span(hour)}: ${count}`}
                className={`flex-1 rounded-t-[4px] ${count === 0 ? 'h-[2px] bg-ink/10' : 'bg-teal'}`}
                style={count === 0 ? undefined : { height: `${Math.max(6, (count / max) * 100)}%` }}
              />
            ))}
          </div>
          <div aria-hidden="true" className="num num-public relative mt-1 h-4 text-[11px] text-ink/72">
            {LABELS.map((hour) => (
              <span key={hour} className="absolute" style={{ left: `${(hour / 24) * 100}%` }}>
                {clockTime(hour * 60)}
              </span>
            ))}
          </div>
          <ChartTable
            caption={t.hoursCaption(formatPeriod(data.kind, data.period))}
            head={[t.hour, t.ticks]}
            rows={hours.map((count, hour) => [span(hour), String(count)])}
          />
        </>
      )}
    </TileFrame>
  );
}
