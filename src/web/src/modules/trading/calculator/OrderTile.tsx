import { baseCoin } from '@magnetary/shared';
import { useId } from 'react';
import { useT } from '../../../lib/i18n';
import { CopyIcon, useCopy } from './copy';
import { figure, forExchange, quantityDecimals } from './format';
import { messages } from './messages';
import type { Calculator } from './useCalculator';

type OrderTileProps = { calculator: Calculator; saving: boolean; onSave: () => void };

/** The answer: the order's size, margin and quantity, each copied the way an exchange takes it. */
export function OrderTile({ calculator, saving, onSave }: OrderTileProps) {
  const t = useT(messages);
  const titleId = useId();
  const { inputs, calculation } = calculator;
  const { position, errors, risk, balance } = calculation;
  const { size = null, margin = null, quantity = null } = position ?? {};
  const decimals = quantity === null ? 0 : quantityDecimals(quantity);

  return (
    <section
      aria-labelledby={titleId}
      className="tile-dark flex flex-col gap-5 rounded-[26px] bg-teal p-5 text-white @xl/page:px-7 @min-[58rem]/page:px-6"
    >
      <div className="grid gap-x-9 gap-y-4 @xl/page:grid-cols-[1.5fr_1fr_1fr] @xl/page:items-end @min-[58rem]/page:grid-cols-1">
        <div aria-live="polite" className="min-w-0">
          <h2 id={titleId} className="text-sm text-white/75">
            {t.size}
          </h2>
          <Figure
            large
            shown={size === null ? null : figure(size)}
            copied={size === null ? '' : forExchange(size)}
            copyLabel={t.copySize}
          />
          {position === null && (
            <p className="text-sm text-white/75">
              {errors.risk || errors.sl ? t.fixFields : risk === null ? t.needRisk : t.needStop}
            </p>
          )}
        </div>
        <div className="min-w-0">
          <p className="text-sm text-white/75">{t.margin}</p>
          <Figure
            shown={margin === null ? null : figure(margin)}
            unit="USDT"
            copied={margin === null ? '' : forExchange(margin)}
            copyLabel={t.copyMargin}
          />
          {margin !== null && balance !== null && margin > balance && (
            <p className="num text-sm font-semibold text-loss">{t.marginTooBig(figure(balance))}</p>
          )}
        </div>
        <div className="min-w-0">
          <p className="text-sm text-white/75">{t.quantity}</p>
          <Figure
            shown={quantity === null ? null : figure(quantity, 0, decimals)}
            unit={baseCoin(inputs.symbol)}
            copied={quantity === null ? '' : forExchange(quantity, decimals)}
            copyLabel={t.copyQuantity}
          />
        </div>
      </div>
      <button
        type="button"
        disabled={saving || position === null}
        onClick={onSave}
        className="mt-auto min-h-11 self-stretch rounded-full bg-white px-6 text-sm font-semibold text-teal outline-offset-2 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-50 @xl/page:self-start @min-[58rem]/page:self-stretch"
      >
        {t.save}
      </button>
    </section>
  );
}

type FigureProps = {
  /** Null while it can't be told. */
  shown: string | null;
  copied: string;
  copyLabel: string;
  unit?: string;
  large?: boolean;
};

/** One figure; the whole line copies it. */
function Figure({ shown, copied, copyLabel, unit, large = false }: FigureProps) {
  const copy = useCopy();
  const digits = shown?.length ?? 0;
  const text = large
    ? `font-extrabold tracking-[-0.03em] ${digits > 11 ? 'text-[26px]' : digits > 8 ? 'text-[34px]' : 'text-[40px]'}`
    : 'text-xl font-bold';
  if (shown === null) return <p className={`flex min-h-11 items-center ${text}`}>–</p>;
  return (
    <button
      type="button"
      aria-label={`${copyLabel}, ${shown}`}
      title={copyLabel}
      onClick={() => void copy(copied)}
      className={`-mx-2.5 flex min-h-11 w-[calc(100%+1.25rem)] items-center gap-2 rounded-xl px-2.5 text-left leading-tight outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-white ${text}`}
    >
      <span className="num min-w-0 truncate">{shown}</span>
      {unit && <span className="text-sm font-medium text-white/75">{unit}</span>}
      <span className="ml-auto text-white/75">
        <CopyIcon />
      </span>
    </button>
  );
}
