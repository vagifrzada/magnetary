import type { DaySchedule, TemplatePatch, TemplateView } from '@board/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../../components/BottomSheet';
import { Field, SaveAlert, SubmitButton, TextArea, TextField } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { newId } from '../../../lib/newId';
import { useFormErrors } from '../../../lib/useFormErrors';
import { DaySchedulePicker } from './DaySchedulePicker';
import { useCreateTemplate, usePatchTemplate } from './hooks';

type TemplateSheetProps = {
  open: boolean;
  /** The template to edit, or null to add a new one. */
  template: TemplateView | null;
  onClose: () => void;
};

/** Adds a template with its first items, or edits a template's name and schedule. */
export function TemplateSheet({ open, template, onClose }: TemplateSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title={template === null ? 'Add template' : 'Edit template'}>
      {template === null ? <AddForm onDone={onClose} /> : <EditForm template={template} onDone={onClose} />}
    </BottomSheet>
  );
}

const FIELDS = ['name', 'schedule', 'items'];
export const TEMPLATE_ARCHIVED = 'This template is archived. Restore it to change it.';
const KNOWN = {
  id_conflict: { message: 'An earlier try may have been saved. Check the list, then save again.' },
  template_archived: { message: TEMPLATE_ARCHIVED },
};
const ITEM_TOO_LONG = 'Keep each item to 200 characters.';

/** The server names the item by its line (`items.2`); the one Items field says what is wrong with any of them. */
function describeItemIssues(error: unknown): unknown {
  if (!(error instanceof ApiError) || error.code !== 'validation' || !Array.isArray(error.issues)) return error;
  const issues = (error.issues as { path?: unknown }[]).map((issue) =>
    Array.isArray(issue.path) && issue.path[0] === 'items' ? { path: ['items'], message: ITEM_TOO_LONG } : issue,
  );
  return new ApiError(error.status, error.code, issues);
}

/** Each line is an item: spaces around it go, and blank lines are no item. */
const itemsOf = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

function nameProblem(name: string): string | null {
  if (name === '') return 'Enter a name.';
  return name.length > 60 ? 'Use 60 characters or fewer.' : null;
}

type Errors = ReturnType<typeof useFormErrors>;

type BasicFieldsProps = {
  name: string;
  onName: (name: string) => void;
  schedule: DaySchedule;
  onSchedule: (schedule: DaySchedule) => void;
  errors: Errors;
};

/** What every template has: a name and the days it repeats on. */
function BasicFields({ name, onName, schedule, onSchedule, errors }: BasicFieldsProps) {
  return (
    <>
      <TextField
        label="Name"
        value={name}
        onChange={(value) => {
          onName(value);
          errors.changed('name');
        }}
        error={errors.fieldError('name')}
      />
      <DaySchedulePicker
        value={schedule}
        onChange={(next) => {
          onSchedule(next);
          errors.changed('schedule');
        }}
        error={errors.fieldError('schedule') ?? undefined}
      />
    </>
  );
}

function AddForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('');
  const [schedule, setSchedule] = useState<DaySchedule>({ kind: 'daily' });
  const [itemsText, setItemsText] = useState('');
  // The id belongs to this template, not to one request, so a retry cannot add it twice.
  const [id, setId] = useState(newId);
  const create = useCreateTemplate();
  const errors = useFormErrors(
    { isError: create.isError, error: describeItemIssues(create.error), reset: create.reset },
    FIELDS,
    KNOWN,
  );
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const trimmed = name.trim();
    const problem = nameProblem(trimmed);
    if (!errors.check(problem === null ? {} : { name: problem })) return;

    sending.current = true;
    create.mutate(
      { id, name: trimmed, schedule, items: itemsOf(itemsText) },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast('Template added');
          onDone();
        },
        // The server knows this id with other contents: the next save is a new template.
        onError: (error) => {
          if (error instanceof ApiError && error.code === 'id_conflict') setId(newId());
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <BasicFields name={name} onName={setName} schedule={schedule} onSchedule={setSchedule} errors={errors} />
      <Field label="Items" hint="One per line." error={errors.fieldError('items')}>
        {(control) => (
          <TextArea
            {...control}
            value={itemsText}
            onChange={(event) => {
              setItemsText(event.target.value);
              errors.changed('items');
            }}
          />
        )}
      </Field>
      <SubmitButton pending={create.isPending} label="Add template" pendingLabel="Adding template…" />
      <SaveAlert message={errors.general} />
    </form>
  );
}

function EditForm({ template, onDone }: { template: TemplateView; onDone: () => void }) {
  const [name, setName] = useState(template.name);
  const [schedule, setSchedule] = useState<DaySchedule>(template.schedule);
  const patch = usePatchTemplate(template.id);
  const errors = useFormErrors({ isError: patch.isError, error: patch.error, reset: patch.reset }, FIELDS, KNOWN);
  const toast = useToast();
  const sending = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const trimmed = name.trim();
    const problem = nameProblem(trimmed);
    if (!errors.check(problem === null ? {} : { name: problem })) return;

    // Only what changed goes to the server; the schedule travels whole.
    const change: TemplatePatch = {};
    if (trimmed !== template.name) change.name = trimmed;
    if (JSON.stringify(schedule) !== JSON.stringify(template.schedule)) change.schedule = schedule;
    if (Object.keys(change).length === 0) {
      onDone();
      return;
    }

    sending.current = true;
    patch.mutate(change, {
      onSettled: () => {
        sending.current = false;
      },
      onSuccess: () => {
        toast('Template saved');
        onDone();
      },
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <BasicFields name={name} onName={setName} schedule={schedule} onSchedule={setSchedule} errors={errors} />
      <SubmitButton pending={patch.isPending} label="Save" pendingLabel="Saving…" />
      <SaveAlert message={errors.general} />
    </form>
  );
}
