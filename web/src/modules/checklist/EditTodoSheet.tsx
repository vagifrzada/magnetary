import type { DayItemView } from '@magnetary/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { Field, SaveAlert, SubmitButton, TextInput } from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { useFormErrors } from '../../lib/useFormErrors';
import { useEditDayItem } from './hooks';
import { SubItemsField } from './SubItemsField';

type EditTodoSheetProps = {
  open: boolean;
  date: string;
  item: DayItemView;
  onClose: () => void;
};

/** Edits one to-do of the day and its sub-items. A template is only a blueprint: this day's copy changes, it does not. */
export function EditTodoSheet({ open, date, item, onClose }: EditTodoSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title="Edit to-do">
      <EditForm date={date} item={item} onDone={onClose} />
    </BottomSheet>
  );
}

const FIELDS = ['text', 'subItems'];
const KNOWN = { not_found: { message: 'That to-do no longer exists.' } };

const sameTexts = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((text, i) => text === b[i]);

function EditForm({ date, item, onDone }: { date: string; item: DayItemView; onDone: () => void }) {
  const before = (item.subItems ?? []).map((sub) => sub.text);
  const [text, setText] = useState(item.text);
  const [subItems, setSubItems] = useState<string[]>(before);
  const edit = useEditDayItem(date);
  const errors = useFormErrors(edit, FIELDS, KNOWN);
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const trimmed = text.trim();
    if (!errors.check(trimmed === '' ? { text: 'Write what the to-do is.' } : {})) return;
    const patch: { text?: string; subItems?: string[] } = {};
    if (trimmed !== item.text) patch.text = trimmed;
    if (!sameTexts(subItems, before)) patch.subItems = subItems;
    if (Object.keys(patch).length === 0) {
      onDone();
      return;
    }

    sending.current = true;
    edit.mutate(
      { item, patch },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast('To-do saved');
          onDone();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label="To-do" error={errors.fieldError('text')}>
        {(control) => (
          <TextInput
            {...control}
            type="text"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              errors.changed('text');
            }}
            maxLength={200}
            autoComplete="off"
            enterKeyHint="done"
          />
        )}
      </Field>
      <SubItemsField
        initial={before}
        onChange={(next) => {
          setSubItems(next);
          errors.changed('subItems');
        }}
        error={errors.fieldError('subItems')}
      />
      <SubmitButton pending={edit.isPending} label="Save" pendingLabel="Saving…" />
      <SaveAlert message={errors.general} />
    </form>
  );
}
