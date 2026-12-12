import type { GoalKind, GoalView } from '@magnetary/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { SaveAlert, SubmitButton, TextField } from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { useFormErrors } from '../../lib/useFormErrors';
import { formatGoalAmount } from './format';
import { useUpdateGoal } from './hooks';
import { goalNumberError, goalNumberInput, readGoalNumber, TARGET_FIRST_ERROR } from './numberInput';

type ProgressSheetProps = {
  open: boolean;
  kind: GoalKind;
  period: string;
  goal: GoalView;
  onClose: () => void;
};

/** Sets how far a numeric goal has come; reaching the target ticks it on the server. */
export function ProgressSheet({ open, kind, period, goal, onClose }: ProgressSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title="Update progress">
      <ProgressForm kind={kind} period={period} goal={goal} onDone={onClose} />
    </BottomSheet>
  );
}

const FIELDS = ['current'];
const KNOWN = {
  goal_has_no_target: { message: TARGET_FIRST_ERROR, field: 'current' },
  goal_archived: { message: 'This goal is archived. Restore it first.' },
};

type ProgressFormProps = { kind: GoalKind; period: string; goal: GoalView; onDone: () => void };

function ProgressForm({ kind, period, goal, onDone }: ProgressFormProps) {
  const [current, setCurrent] = useState(goalNumberInput(goal.current));
  const update = useUpdateGoal(kind, period);
  const errors = useFormErrors(update, FIELDS, KNOWN);
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const read = readGoalNumber(current);
    if (!errors.check(read.ok ? {} : { current: goalNumberError(read.reason) }) || !read.ok) return;

    sending.current = true;
    update.mutate(
      { id: goal.id, patch: { current: read.value } },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast('Progress updated');
          onDone();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <p className="text-base text-ink/72 [overflow-wrap:anywhere]">{goal.title}</p>
      <TextField
        label="So far"
        hint={goal.target === null ? undefined : `of ${formatGoalAmount(goal.target, goal.unit)}`}
        value={current}
        onChange={(value) => {
          setCurrent(value);
          errors.changed('current');
        }}
        error={errors.fieldError('current')}
        inputMode="decimal"
        numeric
      />
      <SubmitButton pending={update.isPending} label="Update progress" pendingLabel="Updating progress…" />
      <SaveAlert message={errors.general} />
    </form>
  );
}
