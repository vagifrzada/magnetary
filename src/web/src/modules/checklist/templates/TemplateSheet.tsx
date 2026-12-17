import type { DaySchedule, TemplateItemInput, TemplatePatch, TemplateView } from '@magnetary/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../../components/BottomSheet';
import { SaveAlert, SubmitButton, TextField } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { tr, useT } from '../../../lib/i18n';
import { newId } from '../../../lib/newId';
import { useFormErrors } from '../../../lib/useFormErrors';
import { DaySchedulePicker } from './DaySchedulePicker';
import { useCreateTemplate, usePatchTemplate } from './hooks';
import { ItemsEditor } from './ItemsEditor';
import { messages } from './messages';

type TemplateSheetProps = {
  open: boolean;
  /** The template to edit, or null to add a new one. */
  template: TemplateView | null;
  onClose: () => void;
};

/** Adds a template with its first items, or edits a template's name and schedule. */
export function TemplateSheet({ open, template, onClose }: TemplateSheetProps) {
  const t = useT(messages);
  return (
    <BottomSheet open={open} onClose={onClose} title={template === null ? t.addTemplate : t.editTemplate}>
      {template === null ? <AddForm onDone={onClose} /> : <EditForm template={template} onDone={onClose} />}
    </BottomSheet>
  );
}

const FIELDS = ['name', 'schedule', 'items'];

/** What a form says about the server's codes it knows. */
function knownErrors(t: typeof messages.en) {
  return {
    id_conflict: { message: t.earlierTry },
    template_archived: { message: t.templateArchived },
  };
}

/** The server names the item by its place (`items.2`); the one Items list says what is wrong with any of them. */
function describeItemIssues(error: unknown): unknown {
  if (!(error instanceof ApiError) || error.code !== 'validation' || !Array.isArray(error.issues)) return error;
  const issues = (error.issues as { path?: unknown }[]).map((issue) =>
    Array.isArray(issue.path) && issue.path[0] === 'items'
      ? { path: ['items'], message: tr(messages).itemTooLong }
      : issue,
  );
  return new ApiError(error.status, error.code, issues);
}

function nameProblem(name: string): string | null {
  const t = tr(messages);
  if (name === '') return t.enterName;
  return name.length > 60 ? t.nameTooLong : null;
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
  const t = useT(messages);
  return (
    <>
      <TextField
        label={t.name}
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
  const t = useT(messages);
  const [name, setName] = useState('');
  const [schedule, setSchedule] = useState<DaySchedule>({ kind: 'daily' });
  const [items, setItems] = useState<TemplateItemInput[]>([]);
  // The id belongs to this template, not to one request, so a retry cannot add it twice.
  const [id, setId] = useState(newId);
  const create = useCreateTemplate();
  const errors = useFormErrors(
    { isError: create.isError, error: describeItemIssues(create.error), reset: create.reset },
    FIELDS,
    knownErrors(t),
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
      { id, name: trimmed, schedule, items },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast(t.templateAdded);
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
      <ItemsEditor
        onChange={(next) => {
          setItems(next);
          errors.changed('items');
        }}
        error={errors.fieldError('items')}
      />
      <SubmitButton pending={create.isPending} label={t.addTemplate} pendingLabel={t.addingTemplate} />
      <SaveAlert message={errors.general} />
    </form>
  );
}

function EditForm({ template, onDone }: { template: TemplateView; onDone: () => void }) {
  const t = useT(messages);
  const [name, setName] = useState(template.name);
  const [schedule, setSchedule] = useState<DaySchedule>(template.schedule);
  const patch = usePatchTemplate(template.id);
  const errors = useFormErrors(
    { isError: patch.isError, error: patch.error, reset: patch.reset },
    FIELDS,
    knownErrors(t),
  );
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
        toast(t.templateSaved);
        onDone();
      },
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <BasicFields name={name} onName={setName} schedule={schedule} onSchedule={setSchedule} errors={errors} />
      <SubmitButton pending={patch.isPending} label={t.save} pendingLabel={t.saving} />
      <SaveAlert message={errors.general} />
    </form>
  );
}
