import { formatMoney, type AnalyticsView } from '@magnetary/shared';
import { TileFrame } from '../../../components/Tile';
import { donutSlices, foldCategories } from './geometry';
import { nothingSpent } from './text';

/** The chart tones, in the order slices are drawn: teal first, ink for the seventh. */
const TONES = [
  { stroke: 'stroke-teal', swatch: 'bg-teal' },
  { stroke: 'stroke-blush-deep', swatch: 'bg-blush-deep' },
  { stroke: 'stroke-lilac-deep', swatch: 'bg-lilac-deep' },
  { stroke: 'stroke-butter-deep', swatch: 'bg-butter-deep' },
  { stroke: 'stroke-mint-deep', swatch: 'bg-mint-deep' },
  { stroke: 'stroke-slate', swatch: 'bg-slate' },
  { stroke: 'stroke-ink', swatch: 'bg-ink' },
] as const;

const RADIUS = 40;
const STROKE = 18;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** The total fits the hole of the ring up to this many characters; a longer one is set smaller. */
const LONG_TOTAL = 9;

/** The month's spending by category: a ring of up to seven slices, with the same rows listed beside it. */
export function CategoryDonut({ data }: { data: AnalyticsView }) {
  const { month, currency, state } = data;
  const rows = foldCategories(data.categories, TONES.length);
  const total = rows.reduce((sum, row) => sum + row.spentMinor, 0);
  const slices = donutSlices(
    rows.map((row) => row.spentMinor),
    CIRCUMFERENCE,
  );
  const totalText = formatMoney(total, currency);

  return (
    <TileFrame title="Where it went" titleStyle="heading" tone="white">
      {total === 0 ? (
        <p className="mt-2 text-sm">{nothingSpent(month, state)}</p>
      ) : (
        <div className="mt-3 flex items-center gap-4">
          <div className="relative size-32 shrink-0">
            <svg aria-hidden="true" viewBox="0 0 100 100" className="size-full -rotate-90">
              {rows.map((row, index) => (
                <circle
                  key={index}
                  cx="50"
                  cy="50"
                  r={RADIUS}
                  fill="none"
                  strokeWidth={STROKE}
                  className={TONES[index]!.stroke}
                  strokeDasharray={`${slices[index]!.dash} ${CIRCUMFERENCE - slices[index]!.dash}`}
                  strokeDashoffset={slices[index]!.offset}
                />
              ))}
            </svg>
            <p className="absolute inset-0 grid place-items-center text-center">
              <span className={`num font-extrabold ${totalText.length <= LONG_TOTAL ? 'text-sm' : 'text-[11px]'}`}>
                <span className="sr-only">Total </span>
                {totalText}
              </span>
            </p>
          </div>
          <ul aria-label="Spending by category" className="flex min-w-0 flex-1 flex-col gap-2">
            {rows.map((row, index) => (
              <li key={index} className="flex items-baseline gap-2 text-sm">
                <span
                  aria-hidden="true"
                  className={`size-2.5 shrink-0 translate-y-px rounded-[3px] ${TONES[index]!.swatch}`}
                />
                <span className="min-w-0 flex-1 truncate">{row.name}</span>
                <span className={`num shrink-0 ${row.over ? 'font-bold text-pomegranate' : ''}`}>
                  {row.over ? `${formatMoney(row.spentMinor, currency)}, over` : formatMoney(row.spentMinor, currency)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </TileFrame>
  );
}
