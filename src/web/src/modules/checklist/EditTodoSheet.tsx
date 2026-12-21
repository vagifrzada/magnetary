import {
  MAX_SUB_DEPTH,
  sameSubItems,
  subItemNodesOf,
  type DayItemView,
  type SubItemNode,
  type SubItemView,
} from '@magnetary/shared';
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
  /** A sub-item's place under the to-do (`[1]`, `[1, 0]`): the sheet edits that sub-item and its own sub-items. */
  path?: number[];
  onClose: () => void;
};

/**
 * Edits one to-do of the day and its sub-items, or with `path` one of its sub-items and that one's own sub-items. A
 * template is only a blueprint: this day's copy changes, it does not.
 */
export function EditTodoSheet({ open, date, item, path, onClose }: EditTodoSheetProps) {
  const t = useT(messages);
  return (
    <BottomSheet open={open} onClose={onClose} title={path ? t.editSubItemTitle : t.editTodoTitle}>
      {path ? (
        <EditSubItemForm date={date} item={item} path={path} onDone={onClose} />
      ) : (
        <EditForm date={date} item={item} onDone={onClose} />
      )}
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

/** The sub-item at `path`, or undefined when the list has none there. */
function subItemAt(views: readonly SubItemView[] | undefined, path: readonly number[]): SubItemView | undefined {
  const [head, ...rest] = path;
  const view = head === undefined ? undefined : views?.[head];
  return view && rest.length > 0 ? subItemAt(view.subItems, rest) : view;
}

/** The to-do's sub-items with the one at `path` replaced by `node`; null when there is none there any more. */
function withNodeAt(nodes: readonly SubItemNode[], path: readonly number[], node: SubItemNode): SubItemNode[] | null {
  const [head, ...rest] = path;
  const target = head === undefined ? undefined : nodes[head];
  if (!target) return null;
  let next = node;
  if (rest.length > 0) {
    const subItems = withNodeAt(target.subItems ?? [], rest, node);
    if (!subItems) return null;
    next = { ...target, subItems };
  }
  return nodes.map((other, i) => (i === head ? next : other));
}

/**
 * One sub-item's text and, while it is not already as deep as a sub-item goes, its own sub-items. Saved as the
 * to-do's whole list with this one changed, so the others keep their ticks; a renamed one starts unticked, as in the
 * to-do's own sheet.
 */
function EditSubItemForm({
  date,
  item,
  path,
  onDone,
}: {
  date: string;
  item: DayItemView;
  path: number[];
  onDone: () => void;
}) {
  const t = useT(messages);
  const [start] = useState(() => {
    const view = subItemAt(item.subItems, path);
    return { text: view?.text ?? '', subItems: subItemNodesOf(view?.subItems) };
  });
  const [text, setText] = useState(start.text);
  const [subItems, setSubItems] = useState<SubItemNode[]>(start.subItems);
  const edit = useEditDayItem(date);
  const errors = useFormErrors(edit, FIELDS, { not_found: { message: t.todoGone } });
  const toast = useToast();
  const sending = useRef(false);
  useWhenQueued(edit, onDone);
  // A sub-item at the deepest level has no sub-items of its own; one level up, its sub-items do not nest.
  const nestable = path.length < MAX_SUB_DEPTH;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const trimmed = text.trim();
    if (!errors.check(trimmed === '' ? { text: t.writeSubItem } : {})) return;
    if (trimmed === start.text && sameSubItems(subItems, start.subItems)) {
      onDone();
      return;
    }
    // Built from the to-do as it is now, so a tick or a reorder made while the sheet was open is not undone.
    const next = withNodeAt(
      subItemNodesOf(item.subItems),
      path,
      subItems.length > 0 ? { text: trimmed, subItems } : { text: trimmed },
    );
    if (!next) {
      toast(t.subItemGone, 'error');
      onDone();
      return;
    }

    sending.current = true;
    edit.mutate(
      { date, item, patch: { subItems: next } },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast(t.subItemSaved);
          onDone();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label={t.subItem} error={errors.fieldError('text')}>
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
      {nestable && (
        <SubItemsField
          initial={start.subItems}
          maxLevel={MAX_SUB_DEPTH - 1 - path.length}
          onChange={(next) => {
            setSubItems(next);
            errors.changed('subItems');
          }}
          error={errors.fieldError('subItems')}
        />
      )}
      <SubmitButton pending={edit.isPending} label={t.save} pendingLabel={t.saving} />
      <SaveAlert message={errors.general} />
    </form>
  );
}
