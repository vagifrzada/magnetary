import type { CalculatorCosts } from '@magnetary/shared';
import { BottomSheet } from '../../../components/BottomSheet';
import { Field, Segmented, TILE_PILL_CLASS } from '../../../components/formControls';
import { Switch } from '../../../components/Switch';
import { useToast } from '../../../components/Toast';
import { useT } from '../../../lib/i18n';
import { NumberInput } from './CalculatorForm';
import { DEFAULT_COSTS, evaluate } from './compute';
import { messages } from './messages';
import type { Calculator } from './useCalculator';

type CostsSheetProps = { open: boolean; calculator: Calculator; tradingBalance: string; onClose: () => void };

/** The balance, the exchange's fees and the liquidation's rate; each change applies as it is typed. */
export function CostsSheet({ open, calculator, tradingBalance, onClose }: CostsSheetProps) {
  const t = useT(messages);
  const toast = useToast();
  const { typedCosts: costs, changeCosts } = calculator;

  const number = (name: 'balance' | 'makerFee' | 'takerFee' | 'mmr', label: string, unit: string, hint?: string) => {
    const value = evaluate(costs[name]);
    const wrong = value !== null && !(value >= 0);
    return (
      <Field label={label} hint={hint} error={wrong ? t.notNumber : null}>
        {(control) => (
          <NumberInput
            {...control}
            value={costs[name]}
            onChange={(next) => changeCosts({ [name]: next })}
            placeholder={name === 'balance' ? tradingBalance : undefined}
          >
            {unit}
          </NumberInput>
        )}
      </Field>
    );
  };
  const order = (name: 'entryOrder' | 'tpOrder', legend: string) => (
    <Segmented
      legend={legend}
      value={costs[name]}
      onChange={(value) => changeCosts({ [name]: value as CalculatorCosts['entryOrder'] })}
      options={[
        { value: 'market', label: t.market },
        { value: 'limit', label: t.limit },
      ]}
    />
  );

  return (
    <BottomSheet open={open} onClose={onClose} title={t.settings}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink/72">{t.settingsLine}</p>
        {number('balance', t.balance, 'USDT', t.balanceHint)}
        <div className="grid grid-cols-2 gap-3">
          {number('makerFee', t.makerFee, '%')}
          {number('takerFee', t.takerFee, '%')}
        </div>
        {order('entryOrder', t.entryOrder)}
        {order('tpOrder', t.targetOrder)}
        <p className="-mt-2 text-sm text-ink/72">{t.stopOrderLine}</p>
        <Switch
          label={t.bnb}
          hint={t.bnbHint}
          checked={costs.bnbDiscount}
          onChange={(bnbDiscount) => changeCosts({ bnbDiscount })}
        />
        <Switch
          label={t.fit}
          hint={t.fitHint}
          checked={costs.fitFees}
          onChange={(fitFees) => changeCosts({ fitFees })}
        />
        {number('mmr', t.mmr, '%', t.mmrHint)}
        <button
          type="button"
          onClick={() => {
            changeCosts({ ...DEFAULT_COSTS, balance: costs.balance });
            toast(t.restored);
          }}
          className={TILE_PILL_CLASS}
        >
          {t.restore}
        </button>
      </div>
    </BottomSheet>
  );
}
