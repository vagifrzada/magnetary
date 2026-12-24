import { toMinor, type TradingPlanView } from '@magnetary/shared';
import { useState, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { AmountInput, Field, SaveAlert, SubmitButton } from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { useT } from '../../lib/i18n';
import { useFormErrors } from '../../lib/useFormErrors';
import { readUsd, usdInput } from './format';
import { useSavePlan } from './hooks';
import { messages } from './messages';

const FIELDS = ['capital', 'monthTarget', 'dayLossLimit'] as const;
type PlanField = (typeof FIELDS)[number];

type PlanSheetProps = { open: boolean; plan: TradingPlanView; onClose: () => void };

/** The numbers to trade by: the capital, the month's target and the daily loss limit, each optional. */
export function PlanSheet({ open, plan, onClose }: PlanSheetProps) {
  const t = useT(messages);
  return (
    <BottomSheet open={open} onClose={onClose} title={t.plan}>
      <PlanForm plan={plan} onDone={onClose} />
    </BottomSheet>
  );
}

const shown = (minor: number | null) => (minor === null ? '' : usdInput(minor));

function PlanForm({ plan, onDone }: { plan: TradingPlanView; onDone: () => void }) {
  const t = useT(messages);
  const toast = useToast();
  const save = useSavePlan();
  const errors = useFormErrors(save, FIELDS);
  const [values, setValues] = useState<Record<PlanField, string>>({
    capital: shown(plan.capitalMinor),
    monthTarget: shown(plan.monthTargetMinor),
    dayLossLimit: shown(plan.dayLossLimitMinor),
  });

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
    const body = { capital: read('capital'), monthTarget: read('monthTarget'), dayLossLimit: read('dayLossLimit') };
    if (!errors.check(found)) return;
    save.mutate(body, {
      onSuccess: () => {
        toast(t.planSaved);
        onDone();
      },
    });
  }

  const hints = { capital: t.capitalHint, monthTarget: t.monthTargetHint, dayLossLimit: t.dayLossLimitHint };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <p className="text-sm text-ink/72">{t.planLine}</p>
      {FIELDS.map((field) => (
        <Field key={field} label={t[field]} hint={hints[field]} error={errors.fieldError(field)}>
          {(control) => (
            <AmountInput
              {...control}
              value={values[field]}
              onChange={(value) => {
                setValues((before) => ({ ...before, [field]: value }));
                errors.changed(field);
              }}
              currency="USD"
            />
          )}
        </Field>
      ))}
      <SubmitButton pending={save.isPending} label={t.save} pendingLabel={t.saving} />
      <SaveAlert message={errors.general} />
    </form>
  );
}
