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
import { useT } from '../../lib/i18n';
import { newId } from '../../lib/newId';
import { useFormErrors } from '../../lib/useFormErrors';
import { useWhenQueued } from '../../offline';
import { useAddGoal, useMoveGoal, useUpdateGoal } from './hooks';
import { messages } from './messages';
import { goalNumberError, goalNumberInput, readGoalNumber, targetFirstError, zeroTargetError } from './numberInput';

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
  const t = useT(messages);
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
  useWhenQueued(save, onDone);
  useWhenQueued(archive, onDone);
  const errors = useFormErrors(save, FIELDS, {
    goal_has_no_target: { message: targetFirstError() },
    id_conflict: { message: t.earlierTry },
    goal_archived: { message: t.goalArchived },
  });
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
    if (trimmed === '') found.title = t.giveTitle;
    let numbers: { target: string; unit: string; current: string } | null = null;
    if (hasTarget) {
      const targetRead = readGoalNumber(target);
      if (!targetRead.ok) found.target = goalNumberError(targetRead.reason);
      else if (!/[1-9]/.test(targetRead.value)) found.target = zeroTargetError();
      // An empty So far means 0.
      const currentRead = current.trim() === '' ? ({ ok: true, value: '0.00' } as const) : readGoalNumber(current);
      if (!currentRead.ok) found.current = goalNumberError(currentRead.reason);
      if (targetRead.ok && currentRead.ok)
        numbers = { target: targetRead.value, unit: unit.trim(), current: currentRead.value };
    } else if (unit.trim() !== '') {
      found.unit = targetFirstError();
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
        toast(patch === null ? t.goalAdded : t.goalSaved);
        onDone();
      },
      onError: (error: unknown) => {
        // The server knows this id with other contents: the next add is a new goal.
        if (error instanceof ApiError && error.code === 'id_conflict') setId(newId());
      },
    };
    if (opened === null || patch === null) add.mutate({ id, kind, period, title: trimmed, ...numbers }, callbacks);
    else update.mutate({ id: opened.id, patch, title: opened.title }, callbacks);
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
          () => archive.mutateAsync({ id: goal.id, patch: { archived: true }, title: goal.title }),
          t.goalArchivedToast,
          t.archiveFailed,
        )
      }
      className={SECONDARY_BUTTON_CLASS}
    >
      {t.archiveGoal}
    </button>
  );

  if (goal?.moved) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-base text-ink">{t.movedNote[kind]}</p>
        {archiveButton}
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label={t.titleLabel} error={errors.fieldError('title')}>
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
        label={t.target}
        hint={t.targetHint}
        value={target}
        onChange={editTarget}
        error={errors.fieldError('target')}
        inputMode="decimal"
        numeric
      />
      <Field label={t.unit} hint={t.unitHint} error={errors.fieldError('unit')}>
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
          label={t.soFar}
          value={current}
          onChange={edit('current', setCurrent)}
          error={errors.fieldError('current')}
          inputMode="decimal"
          numeric
        />
      )}
      <SubmitButton
        pending={save.isPending}
        label={goal === null ? t.addGoal : t.saveGoal}
        pendingLabel={goal === null ? t.addingGoal : t.savingGoal}
        disabled={busy}
      />
      <SaveAlert message={errors.general} />
      {goal !== null && !goal.done && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void act(() => moveOn.mutateAsync(goal.id), t.movedToast[kind], t.moveFailed)}
          className={SECONDARY_BUTTON_CLASS}
        >
          {t.moveToNext[kind]}
        </button>
      )}
      {archiveButton}
    </form>
  );
}
