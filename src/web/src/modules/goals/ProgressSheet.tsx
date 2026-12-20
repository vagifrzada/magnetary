import type { GoalKind, GoalView } from '@magnetary/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { SaveAlert, SubmitButton, TextField } from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { useT } from '../../lib/i18n';
import { useFormErrors } from '../../lib/useFormErrors';
import { formatGoalAmount } from './format';
import { useWhenQueued } from '../../offline';
import { useUpdateGoal } from './hooks';
import { messages } from './messages';
import { goalNumberError, goalNumberInput, readGoalNumber, targetFirstError } from './numberInput';

type ProgressSheetProps = {
  open: boolean;
  kind: GoalKind;
  period: string;
  goal: GoalView;
  onClose: () => void;
};

/** Sets how far a numeric goal has come; reaching the target ticks it on the server. */
export function ProgressSheet({ open, kind, period, goal, onClose }: ProgressSheetProps) {
  const t = useT(messages);
  return (
    <BottomSheet open={open} onClose={onClose} title={t.updateProgress}>
      <ProgressForm kind={kind} period={period} goal={goal} onDone={onClose} />
    </BottomSheet>
  );
}

const FIELDS = ['current'];

type ProgressFormProps = { kind: GoalKind; period: string; goal: GoalView; onDone: () => void };

function ProgressForm({ kind, period, goal, onDone }: ProgressFormProps) {
  const t = useT(messages);
  const [current, setCurrent] = useState(goalNumberInput(goal.current));
  const update = useUpdateGoal(kind, period, 'goals.progress');
  const errors = useFormErrors(update, FIELDS, {
    goal_has_no_target: { message: targetFirstError(), field: 'current' },
    goal_archived: { message: t.goalArchived },
  });
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  useWhenQueued(update, onDone);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const read = readGoalNumber(current);
    if (!errors.check(read.ok ? {} : { current: goalNumberError(read.reason) }) || !read.ok) return;

    sending.current = true;
    update.mutate(
      { id: goal.id, patch: { current: read.value }, title: goal.title },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast(t.progressUpdated);
          onDone();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <p className="text-base text-ink/72 [overflow-wrap:anywhere]">{goal.title}</p>
      <TextField
        label={t.soFar}
        hint={goal.target === null ? undefined : t.ofTarget(formatGoalAmount(goal.target, goal.unit))}
        value={current}
        onChange={(value) => {
          setCurrent(value);
          errors.changed('current');
        }}
        error={errors.fieldError('current')}
        inputMode="decimal"
        numeric
      />
      <SubmitButton pending={update.isPending} label={t.updateProgress} pendingLabel={t.updatingProgress} />
      <SaveAlert message={errors.general} />
    </form>
  );
}
