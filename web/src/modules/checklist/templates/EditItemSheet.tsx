import type { TemplateItemPatch, TemplateItemView } from '@magnetary/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../../components/BottomSheet';
import { Field, SaveAlert, SubmitButton, TextInput } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { useFormErrors } from '../../../lib/useFormErrors';
import { SubItemsField } from '../SubItemsField';
import { usePatchTemplateItem } from './hooks';
import { TEMPLATE_ARCHIVED } from './TemplateSheet';

type EditItemSheetProps = {
  open: boolean;
  templateId: string;
  item: TemplateItemView;
  onClose: () => void;
};

/** Edits one item of a template and its sub-items. Like a new item, the change only reaches days not stored yet. */
export function EditItemSheet({ open, templateId, item, onClose }: EditItemSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title="Edit item">
      <EditForm templateId={templateId} item={item} onDone={onClose} />
    </BottomSheet>
  );
}

const FIELDS = ['text', 'subItems'];
const KNOWN = {
  template_archived: { message: TEMPLATE_ARCHIVED },
  not_found: { message: 'That item no longer exists.' },
};

const sameTexts = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((text, i) => text === b[i]);

function EditForm({ templateId, item, onDone }: { templateId: string; item: TemplateItemView; onDone: () => void }) {
  const [text, setText] = useState(item.text);
  const [subItems, setSubItems] = useState<string[]>(item.subItems ?? []);
  const patch = usePatchTemplateItem(templateId);
  const errors = useFormErrors(patch, FIELDS, KNOWN);
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const trimmed = text.trim();
    if (!errors.check(trimmed === '' ? { text: 'Write what the item is.' } : {})) return;
    const change: TemplateItemPatch = {};
    if (trimmed !== item.text) change.text = trimmed;
    if (!sameTexts(subItems, item.subItems ?? [])) change.subItems = subItems;
    if (Object.keys(change).length === 0) {
      onDone();
      return;
    }

    sending.current = true;
    patch.mutate(
      { id: item.id, patch: change },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast('Item saved');
          onDone();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label="Item" error={errors.fieldError('text')}>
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
        initial={item.subItems ?? []}
        hint="Ticked one by one on the day."
        onChange={(next) => {
          setSubItems(next);
          errors.changed('subItems');
        }}
        error={errors.fieldError('subItems')}
      />
      <SubmitButton pending={patch.isPending} label="Save" pendingLabel="Saving…" />
      <SaveAlert message={errors.general} />
    </form>
  );
}
