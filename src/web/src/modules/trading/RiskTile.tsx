import { formatMoney, monthOf } from '@magnetary/shared';
import { TileFrame } from '../../components/Tile';
import { useCurrency } from '../../lib/currency';
import { useT } from '../../lib/i18n';
import { useToday } from '../../lib/useToday';
import { percentInput } from './format';
import { useTradingMonth } from './hooks';
import { messages } from './messages';

/** The most to lose today and what is left of it, always as of today like the balance beside it. It opens the plan. */
export function RiskTile() {
  const t = useT(messages);
  const { currency } = useCurrency();
  const view = useTradingMonth(monthOf(useToday().date), currency).data;
  if (view === undefined) return null;

  const { risk, plan } = view;
  const percent = plan.dayRiskBp === null ? undefined : `${percentInput(plan.dayRiskBp)}%`;
  // A profit today leaves more than the limit to lose, which uses none of it.
  const used =
    risk === null || risk.limitMinor <= 0 ? 0 : Math.min(1, Math.max(0, 1 - risk.leftMinor / risk.limitMinor));

  return (
    <TileFrame title={t.dayRisk} to="/trading/plan" aside={percent}>
      {risk === null ? (
        <p className="mt-1 text-sm text-ink">{percent === undefined ? t.noRisk : t.riskNeedsBalance}</p>
      ) : (
        <>
          <p className="num mt-1 text-[26px] leading-tight font-extrabold">
            {formatMoney(risk.limitMinor, view.currency)}
          </p>
          <div
            role="progressbar"
            aria-label={t.riskUsed}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(used * 100)}
            className="mt-2 h-2 overflow-hidden rounded-full bg-track"
          >
            <div
              className={`h-full rounded-full ${used >= 1 ? 'bg-pomegranate' : used >= 0.8 ? 'bg-warn' : 'bg-teal'}`}
              style={{ width: `${used * 100}%` }}
            />
          </div>
          <p className={`num mt-1.5 text-xs ${used >= 1 ? 'font-semibold text-pomegranate' : 'text-ink/72'}`}>
            {used >= 1 ? t.limitReached : t.leftToday(formatMoney(risk.leftMinor, view.currency))}
          </p>
        </>
      )}
    </TileFrame>
  );
}
