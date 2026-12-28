import {
  formatMoney,
  fromMinor,
  monthOf,
  roundHalfAwayFromZero,
  toMinor,
  type TradingMonthView,
} from '@magnetary/shared';
import { useState, type FormEvent } from 'react';
import { AmountInput, Field, SaveAlert, SubmitButton } from '../../components/formControls';
import { LoadError, SkeletonRows } from '../../components/parts';
import { TileFrame } from '../../components/Tile';
import { useToast } from '../../components/Toast';
import { useCurrency } from '../../lib/currency';
import { useT } from '../../lib/i18n';
import { useFormErrors } from '../../lib/useFormErrors';
import { useToday } from '../../lib/useToday';
import { percentInput, readPercent, readUsd, usdInput } from './format';
import { useSavePlan, useTradingMonth } from './hooks';
import { messages } from './messages';
import { TradingHeader } from './TradingHeader';

const FIELDS = ['dayRiskPercent', 'dayLossLimit', 'capital', 'monthTarget'] as const;
type PlanField = (typeof FIELDS)[number];

/** The numbers to trade by, each optional: the daily risk, the capital and the month's target. */
export function PlanPage() {
  const t = useT(messages);
  const { currency } = useCurrency();
  const view = useTradingMonth(monthOf(useToday().date), currency);

  return (
    <div className="flex flex-col gap-5">
      <TradingHeader title={t.plan} />
      <div className="max-w-2xl">
        <TileFrame title={t.plan} hideTitle busy={view.isPending} className="p-5!">
          {view.data ? (
            <PlanForm data={view.data} />
          ) : view.isError ? (
            <LoadError message={t.loadError} onRetry={() => void view.refetch()} retrying={view.isFetching} />
          ) : (
            <SkeletonRows count={3} />
          )}
        </TileFrame>
      </div>
    </div>
  );
}

const shown = (minor: number | null) => (minor === null ? '' : usdInput(minor));

function PlanForm({ data: { plan, balance } }: { data: TradingMonthView }) {
  const t = useT(messages);
  const toast = useToast();
  const save = useSavePlan();
  const errors = useFormErrors(save, FIELDS);
  const [values, setValues] = useState<Record<PlanField, string>>({
    dayRiskPercent: plan.dayRiskBp === null ? '' : percentInput(plan.dayRiskBp),
    dayLossLimit: plan.dayRiskBp === null ? shown(plan.dayLossLimitMinor) : '',
    capital: shown(plan.capitalMinor),
    monthTarget: shown(plan.monthTargetMinor),
  });

  // The server's rule (`loss_limit` in plan.rs), so the amount follows the percent as it is typed. The capital is where
  // the balance starts until the balance is set by hand.
  const byPercent = values.dayRiskPercent.trim() !== '';
  const risk = readPercent(values.dayRiskPercent);
  const capital = readUsd(values.capital);
  const start = plan.balanceStartMinor ?? (capital === null ? null : toMinor(capital));
  const opening = start === null ? null : start + balance.usdBeforeTodayMinor;
  const limit =
    risk === null || opening === null || opening <= 0 ? null : roundHalfAwayFromZero((opening * risk) / 10_000);

  const change = (field: PlanField, value: string) => {
    // An amount typed by hand is a fixed one.
    setValues((before) => ({ ...before, ...(field === 'dayLossLimit' && { dayRiskPercent: '' }), [field]: value }));
    errors.changed(field);
  };

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const found: Record<string, string> = {};
    const read = (field: PlanField) => {
      if (values[field].trim() === '') return null;
      const amount = readUsd(values[field]);
      if (amount === null || toMinor(amount) === 0) found[field] = t.positiveAmount;
      return amount;
    };
    if (byPercent && risk === null) found.dayRiskPercent = t.percentInvalid;
    const body = {
      capital: read('capital'),
      monthTarget: read('monthTarget'),
      dayLossLimit: byPercent ? null : read('dayLossLimit'),
      dayRiskPercent: risk === null ? null : fromMinor(risk),
    };
    if (!errors.check(found)) return;
    save.mutate(body, { onSuccess: () => toast(t.planSaved) });
  }

  const field = (name: PlanField, label: string, hint: string, value = values[name]) => (
    <Field label={label} hint={hint} error={errors.fieldError(name)}>
      {(control) => (
        <AmountInput
          {...control}
          value={value}
          onChange={(next) => change(name, next)}
          currency={name === 'dayRiskPercent' ? '%' : 'USD'}
        />
      )}
    </Field>
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <p className="text-sm text-ink/72">{t.planLine}</p>
      <div>
        <div className="grid gap-4 md:grid-cols-2">
          {field('dayRiskPercent', t.dayRisk, t.dayRiskHint)}
          {field('dayLossLimit', t.dayLossLimit, t.dayLossLimitHint, byPercent ? shown(limit) : values.dayLossLimit)}
        </div>
        <p className="num mt-2 text-sm text-ink/72">
          {!byPercent
            ? t.riskFixed
            : opening === null || opening <= 0
              ? t.riskNeedsBalance
              : t.riskFrom(formatMoney(opening, 'USD'))}
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {field('capital', t.capital, t.capitalHint)}
        {field('monthTarget', t.monthTarget, t.monthTargetHint)}
      </div>
      <SubmitButton pending={save.isPending} label={t.save} pendingLabel={t.saving} />
      <SaveAlert message={errors.general} />
    </form>
  );
}
