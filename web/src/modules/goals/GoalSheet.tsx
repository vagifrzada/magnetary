import type { GoalKind, GoalPatch, GoalView } from '@magnetary/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import {
  Field,
  SaveAlert,
  SECONDARY_BUTTON_CLASS,
  SubmitButton,
  TextField,
  TextInput,
} from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { newId } from '../../lib/newId';
import { useFormErrors } from '../../lib/useFormErrors';
import { useAddGoal, useMoveGoal, useUpdateGoal } from './hooks';
import { goalNumberError, goalNumberInput, readGoalNumber, TARGET_FIRST_ERROR, ZERO_TARGET_ERROR } from './numberInput';

type GoalSheetProps = {
  open: boolean;
  /** 'Add goal for this week' or 'Edit goal': the sheet says which period it adds to. */
  title: string;
  kind: GoalKind;
  period: string;
  /** The goal to edit, or null to add one to the period on screen. */
  goal: GoalView | null;
  onClose: () => void;
};

/**
 * Adds a goal to a period or edits one: a title, and optionally a number to reach with its unit and progress. A moved
 * goal is history, so its sheet only says so and offers Archive.
 */
export function GoalSheet({ open, title, kind, period, goal, onClose }: GoalSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title={title}>
      <GoalForm kind={kind} period={period} goal={goal} onDone={onClose} />
    </BottomSheet>
  );
}

const FIELDS = ['title', 'target', 'unit', 'current'];
const KNOWN = {
  goal_has_no_target: { message: TARGET_FIRST_ERROR },
  id_conflict: { message: 'An earlier try may have been saved. Check the list, then add the goal again.' },
  goal_archived: { message: 'This goal is archived. Restore it first.' },
};

type GoalFormProps = { kind: GoalKind; period: string; goal: GoalView | null; onDone: () => void };

/**
 * What an edit changes against the goal as the sheet opened with it, so a field left alone never overwrites what was
 * saved meanwhile (progress updated elsewhere, say).
 */
function editPatch(
  opened: GoalView,
  title: string,
  numbers: { target: string; unit: string; current: string } | null,
): GoalPatch {
  const patch: GoalPatch = {};
  if (title !== opened.title) patch.title = title;
  if (numbers === null) {
    if (opened.target !== null) patch.target = null;
    return patch;
  }
  if (numbers.target !== opened.target) patch.target = numbers.target;
  if (numbers.unit !== opened.unit) patch.unit = numbers.unit;
  if (numbers.current !== opened.current) patch.current = numbers.current;
  return patch;
}

function GoalForm({ kind, period, goal, onDone }: GoalFormProps) {
  // The goal as the sheet opened with it: the list hands over a newer one whenever its cache changes.
  const [opened] = useState(goal);
  const [title, setTitle] = useState(goal?.title ?? '');
  const [target, setTarget] = useState(goal?.target ? goalNumberInput(goal.target) : '');
  const [unit, setUnit] = useState(goal?.target ? goal.unit : '');
  const [current, setCurrent] = useState(goal?.target ? goalNumberInput(goal.current) : '');
  // The id belongs to this opening of the sheet, not to one request, so a retry cannot add the goal twice.
  const [id, setId] = useState(newId);
  const add = useAddGoal(kind, period);
  const update = useUpdateGoal(kind, period);
  const save = goal ? update : add;
  // Archiving has its own mutation, so its failure is a toast and not the form's message.
  const archive = useUpdateGoal(kind, period);
  const moveOn = useMoveGoal(kind, period);
  const errors = useFormErrors(save, FIELDS, KNOWN);
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  const hasTarget = target.trim() !== '';
  // Save, Move and Archive all change this goal, so while one is waiting none of the others can start.
  const busy = save.isPending || archive.isPending || moveOn.isPending;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || busy) return;
    const trimmed = title.trim();
    const found: Record<string, string> = {};
    if (trimmed === '') found.title = 'Give the goal a title.';
    let numbers: { target: string; unit: string; current: string } | null = null;
    if (hasTarget) {
      const targetRead = readGoalNumber(target);
      if (!targetRead.ok) found.target = goalNumberError(targetRead.reason);
      else if (!/[1-9]/.test(targetRead.value)) found.target = ZERO_TARGET_ERROR;
      // An empty So far means 0.
      const currentRead = current.trim() === '' ? ({ ok: true, value: '0.00' } as const) : readGoalNumber(current);
      if (!currentRead.ok) found.current = goalNumberError(currentRead.reason);
      if (targetRead.ok && currentRead.ok)
        numbers = { target: targetRead.value, unit: unit.trim(), current: currentRead.value };
    } else if (unit.trim() !== '') {
      found.unit = TARGET_FIRST_ERROR;
    }
    if (!errors.check(found)) return;
    const patch = opened === null ? null : editPatch(opened, trimmed, numbers);
    // Nothing changed, so there is nothing to send, as on Edit template.
    if (patch !== null && Object.keys(patch).length === 0) {
      onDone();
      return;
    }

    sending.current = true;
    const callbacks = {
      onSettled: () => {
        sending.current = false;
      },
      onSuccess: () => {
        toast(patch === null ? 'Goal added' : 'Goal saved');
        onDone();
      },
      onError: (error: Error) => {
        // The server knows this id with other contents: the next add is a new goal.
        if (error instanceof ApiError && error.code === 'id_conflict') setId(newId());
      },
    };
    if (opened === null || patch === null) add.mutate({ id, kind, period, title: trimmed, ...numbers }, callbacks);
    else update.mutate({ id: opened.id, patch }, callbacks);
  }

  /** Moves the goal to the next period or archives it: a toast says how it went, and the sheet closes if it worked. */
  async function act(run: () => Promise<unknown>, done: string, failed: string) {
    try {
      await run();
    } catch {
      toast(failed, 'error');
      return;
    }
    toast(done);
    onDone();
  }

  /** Clears the field's message, and the old failure, when its value changes. */
  function edit(field: string, set: (value: string) => void) {
    return (value: string) => {
      set(value);
      errors.changed(field);
    };
  }

  /** Emptying the target takes the unit and progress with it, as a goal without a target has neither. */
  function editTarget(value: string) {
    edit('target', setTarget)(value);
    if (value.trim() === '') {
      setUnit('');
      setCurrent('');
      errors.changed('unit');
      errors.changed('current');
    }
  }

  const archiveButton = goal !== null && (
    <button
      type="button"
      disabled={busy}
      onClick={() =>
        void act(
          () => archive.mutateAsync({ id: goal.id, patch: { archived: true } }),
          'Goal archived',
          'Couldn’t archive the goal. Try again.',
        )
      }
      className={SECONDARY_BUTTON_CLASS}
    >
      Archive goal
    </button>
  );

  if (goal?.moved) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-base text-ink">{`Moved to next ${kind}. Update the copy there; this one stays as it was.`}</p>
        {archiveButton}
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label="Title" error={errors.fieldError('title')}>
        {(control) => (
          <TextInput
            {...control}
            type="text"
            value={title}
            onChange={(event) => edit('title', setTitle)(event.target.value)}
            maxLength={120}
            autoComplete="off"
          />
        )}
      </Field>
      <TextField
        label="Target (optional)"
        hint="A number to reach, like 2500 or 4."
        value={target}
        onChange={editTarget}
        error={errors.fieldError('target')}
        inputMode="decimal"
        numeric
      />
      <Field label="Unit (optional)" hint="Like $ or books." error={errors.fieldError('unit')}>
        {(control) => (
          <TextInput
            {...control}
            type="text"
            value={unit}
            onChange={(event) => edit('unit', setUnit)(event.target.value)}
            maxLength={12}
            autoComplete="off"
          />
        )}
      </Field>
      {hasTarget && (
        <TextField
          label="So far"
          value={current}
          onChange={edit('current', setCurrent)}
          error={errors.fieldError('current')}
          inputMode="decimal"
          numeric
        />
      )}
      <SubmitButton
        pending={save.isPending}
        label={goal === null ? 'Add goal' : 'Save goal'}
        pendingLabel={goal === null ? 'Adding goal…' : 'Saving goal…'}
        disabled={busy}
      />
      <SaveAlert message={errors.general} />
      {goal !== null && !goal.done && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void act(() => moveOn.mutateAsync(goal.id), `Moved to next ${kind}`, 'Couldn’t move the goal. Try again.')
          }
          className={SECONDARY_BUTTON_CLASS}
        >
          {`Move to next ${kind}`}
        </button>
      )}
      {archiveButton}
    </form>
  );
}
