import type { TemplateItemView } from '@board/shared';
import { useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../../components/BottomSheet';
import { Field, SaveAlert, SubmitButton, TextInput } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { useFormErrors } from '../../../lib/useFormErrors';
import { usePatchTemplateItem } from './hooks';
import { TEMPLATE_ARCHIVED } from './TemplateSheet';

type RenameItemSheetProps = {
  open: boolean;
  templateId: string;
  item: TemplateItemView;
  onClose: () => void;
};

/** Renames one item of a template. Like a new item, the new text only reaches days that are not stored yet. */
export function RenameItemSheet({ open, templateId, item, onClose }: RenameItemSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title="Rename item">
      <RenameForm templateId={templateId} item={item} onDone={onClose} />
    </BottomSheet>
  );
}

const FIELDS = ['text'];
const KNOWN = {
  template_archived: { message: TEMPLATE_ARCHIVED },
  not_found: { message: 'That item no longer exists.' },
};

function RenameForm({ templateId, item, onDone }: { templateId: string; item: TemplateItemView; onDone: () => void }) {
  const [text, setText] = useState(item.text);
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
    if (trimmed === item.text) {
      onDone();
      return;
    }

    sending.current = true;
    patch.mutate(
      { id: item.id, patch: { text: trimmed } },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast('Item renamed');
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
      <SubmitButton pending={patch.isPending} label="Save" pendingLabel="Saving…" />
      <SaveAlert message={errors.general} />
    </form>
  );
}
