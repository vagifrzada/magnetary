import { formatMoney, type DisplayCurrency, type TokenView } from '@magnetary/shared';
import { donutSlices } from '../../../lib/chart';
import { tr, useT } from '../../../lib/i18n';
import { formatPercent } from '../format';
import { messages } from './messages';
import { InsightCard } from './parts';

/** Slice tones in a fixed order picked so neighbors stay apart for color-blind eyes; the folded rest is slate. */
const TONES = [
  { stroke: 'stroke-teal', swatch: 'bg-teal' },
  { stroke: 'stroke-mint-deep', swatch: 'bg-mint-deep' },
  { stroke: 'stroke-lilac-deep', swatch: 'bg-lilac-deep' },
  { stroke: 'stroke-butter-deep', swatch: 'bg-butter-deep' },
  { stroke: 'stroke-blush-deep', swatch: 'bg-blush-deep' },
] as const;
const OTHER_TONE = { stroke: 'stroke-slate', swatch: 'bg-slate' };

const RADIUS = 40;
const STROKE = 16;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** The white gap between two slices, in the ring's units. */
const GAP = 1.6;

type Slice = { key: string; label: string; valueMinor: number; tone: { stroke: string; swatch: string } };

/** The tokens counted in the wallet's value, largest first, with everything past the fifth folded into one slice. */
export function allocationSlices(tokens: TokenView[]): Slice[] {
  const valued = tokens
    .filter((token) => token.visible && (token.valueMinor ?? 0) > 0)
    .sort((a, b) => b.valueMinor! - a.valueMinor!);
  const kept = valued.length > TONES.length + 1 ? valued.slice(0, TONES.length) : valued.slice(0, TONES.length + 1);
  const slices: Slice[] = kept.map((token, i) => ({
    key: `${token.chain}:${token.token}`,
    label: token.symbol,
    valueMinor: token.valueMinor!,
    tone: TONES[i] ?? OTHER_TONE,
  }));
  const rest = valued.slice(kept.length);
  if (rest.length > 0)
    slices.push({
      key: 'other',
      label: tr(messages).others(rest.length),
      valueMinor: rest.reduce((sum, token) => sum + token.valueMinor!, 0),
      tone: OTHER_TONE,
    });
  return slices;
}

/** How the wallet's value splits across its tokens: a ring, and the same slices listed with their share. */
export function Allocation({ tokens, currency }: { tokens: TokenView[]; currency: DisplayCurrency }) {
  const t = useT(messages);
  const slices = allocationSlices(tokens);
  const total = slices.reduce((sum, slice) => sum + slice.valueMinor, 0);
  const arcs = donutSlices(
    slices.map((slice) => slice.valueMinor),
    CIRCUMFERENCE,
  );
  const gap = slices.length > 1 ? GAP : 0;
  const top = slices[0];

  return (
    <InsightCard id="wallet-allocation" title={t.allocationTitle}>
      {total === 0 || !top ? (
        <p className="mt-2 text-sm">{t.noPrices}</p>
      ) : (
        <div className="mt-3 flex items-center gap-5">
          <div className="relative size-36 shrink-0">
            <svg aria-hidden="true" viewBox="0 0 100 100" className="size-full -rotate-90">
              {slices.map((slice, i) => (
                <circle
                  key={slice.key}
                  cx="50"
                  cy="50"
                  r={RADIUS}
                  fill="none"
                  strokeWidth={STROKE}
                  className={slice.tone.stroke}
                  strokeDasharray={`${Math.max(0.01, arcs[i]!.dash - gap)} ${CIRCUMFERENCE}`}
                  strokeDashoffset={arcs[i]!.offset - gap / 2}
                />
              ))}
            </svg>
            <p aria-hidden="true" className="absolute inset-0 grid place-content-center text-center leading-tight">
              <span className="num text-lg font-extrabold">{formatPercent(top.valueMinor / total)}</span>
              <span className="text-xs text-ink/72">{top.label}</span>
            </p>
          </div>
          <ul aria-label={t.shareLabel} className="min-w-0 flex-1 divide-y divide-ink/8">
            {slices.map((slice) => (
              <li key={slice.key} className="flex items-center gap-2 py-1.5 text-sm">
                <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-[3px] ${slice.tone.swatch}`} />
                <span className="min-w-0 flex-1 truncate font-semibold">{slice.label}</span>
                <span className="num font-bold">{formatPercent(slice.valueMinor / total)}</span>
                <span className="num w-24 shrink-0 text-right text-ink/72">
                  {formatMoney(slice.valueMinor, currency)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </InsightCard>
  );
}
