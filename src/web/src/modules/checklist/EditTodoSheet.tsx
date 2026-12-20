import { sameSubItems, subItemNodesOf, type DayItemView, type SubItemNode } from '@magnetary/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { Field, SaveAlert, SubmitButton, TextInput } from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { useT } from '../../lib/i18n';
import { useFormErrors } from '../../lib/useFormErrors';
import { useWhenQueued } from '../../offline';
import { useEditDayItem } from './hooks';
import { messages } from './messages';
import { SubItemsField } from './SubItemsField';

type EditTodoSheetProps = {
  open: boolean;
  date: string;
  item: DayItemView;
  onClose: () => void;
};

/** Edits one to-do of the day and its sub-items. A template is only a blueprint: this day's copy changes, it does not. */
export function EditTodoSheet({ open, date, item, onClose }: EditTodoSheetProps) {
  const t = useT(messages);
  return (
    <BottomSheet open={open} onClose={onClose} title={t.editTodoTitle}>
      <EditForm date={date} item={item} onDone={onClose} />
    </BottomSheet>
  );
}

const FIELDS = ['text', 'subItems'];

function EditForm({ date, item, onDone }: { date: string; item: DayItemView; onDone: () => void }) {
  const t = useT(messages);
  const [before] = useState(() => subItemNodesOf(item.subItems));
  const [text, setText] = useState(item.text);
  const [subItems, setSubItems] = useState<SubItemNode[]>(before);
  const edit = useEditDayItem(date);
  const errors = useFormErrors(edit, FIELDS, { not_found: { message: t.todoGone } });
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  useWhenQueued(edit, onDone);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const trimmed = text.trim();
    if (!errors.check(trimmed === '' ? { text: t.writeTodo } : {})) return;
    const patch: { text?: string; subItems?: SubItemNode[] } = {};
    if (trimmed !== item.text) patch.text = trimmed;
    if (!sameSubItems(subItems, before)) patch.subItems = subItems;
    if (Object.keys(patch).length === 0) {
      onDone();
      return;
    }

    sending.current = true;
    edit.mutate(
      { date, item, patch },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast(t.todoSaved);
          onDone();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label={t.todo} error={errors.fieldError('text')}>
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
      <SubmitButton pending={edit.isPending} label={t.save} pendingLabel={t.saving} />
      <SaveAlert message={errors.general} />
    </form>
  );
}
