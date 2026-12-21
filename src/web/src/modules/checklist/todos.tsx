import { subItemNodesOf, type DayItemView, type SubItemNode, type SubItemView } from '@magnetary/shared';
import { useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { ArchivedGroup } from '../../components/ArchivedGroup';
import { CheckRow } from '../../components/CheckRow';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DANGER_PILL_CLASS, TILE_PILL_CLASS } from '../../components/formControls';
import { ReorderList } from '../../components/ReorderList';
import { useToast } from '../../components/Toast';
import { formatDay, formatDayHeading } from '../../lib/format';
import { useT } from '../../lib/i18n';
import { newId } from '../../lib/newId';
import { useWhenQueued } from '../../offline';
import { EditTodoSheet } from './EditTodoSheet';
import {
  useAddDayItem,
  useArchiveDay,
  useDeleteArchived,
  useDeleteDayItem,
  useDeleteSubItem,
  useReorderSubItems,
  useRestoreDay,
  useToggleDayItem,
} from './hooks';
import { messages } from './messages';
import { siblingIds } from './outline';

/**
 * Acting on a preview stores the day, so once it reloads the preview comes back as a stored row with a new id. If
 * focus was in the preview's row when it went, it moves to the stored row's box, found by its template item.
 */
function useKeepFocusWhenStored(row: RefObject<HTMLElement | null>, item: DayItemView) {
  const { preview, templateItemId } = item;
  useLayoutEffect(() => {
    const element = row.current;
    if (!preview || templateItemId === null) return;
    return () => {
      if (!element?.contains(document.activeElement)) return;
      // After the commit, when the stored row is on the page. Focus is on the page then, unless the person moved it.
      queueMicrotask(() => {
        if (document.activeElement !== document.body && document.activeElement !== null) return;
        document.querySelector<HTMLElement>(`[data-template-item="${templateItemId}"] [role="checkbox"]`)?.focus();
      });
    };
  }, [row, preview, templateItemId]);
}

export function TodoRow({ item, date }: { item: DayItemView; date: string }) {
  const t = useT(messages);
  const toggle = useToggleDayItem(date);
  const row = useRef<HTMLDivElement>(null);
  useKeepFocusWhenStored(row, item);

  const subItems = item.subItems ?? [];
  const doneSubs = subItems.filter((sub) => sub.done).length;
  const tick = (done: boolean, sub: number[]) => toggle.mutate({ date, item, done, sub });
  const reorder = useReorderSubItems(date);
  // A preview has no stored sub-items to reorder yet.
  const reorderAt = item.preview
    ? undefined
    : (path: number[], list: SubItemView[]) =>
        reorder.mutateAsync({ date, item, subItems: subItemNodesOf(withListAt(subItems, path, list)) });
  const removeSub = useDeleteSubItem(date);
  const deleteAt = (path: number[], text: string) =>
    removeSub.mutate({ date, item, subItems: withoutAt(subItemNodesOf(subItems), path), text });

  return (
    <div ref={row} data-todo data-template-item={item.templateItemId ?? undefined}>
      <div className="flex items-center">
        <div className="min-w-0 flex-1">
          <CheckRow
            checked={item.done}
            label={item.text}
            tag={item.preview ? t.preview : item.carriedFrom ? t.from(formatDay(item.carriedFrom)) : undefined}
            meta={subItems.length > 0 ? `${doneSubs}/${subItems.length}` : undefined}
            onToggle={() => toggle.mutate({ date, item, done: !item.done })}
          />
        </div>
        <EditTodo item={item} date={date} />
        <DeleteTodo item={item} date={date} />
      </div>
      {subItems.length > 0 && (
        <SubItemList
          item={item}
          date={date}
          label={item.text}
          subItems={subItems}
          path={[]}
          onTick={tick}
          onReorder={reorderAt}
          onDelete={deleteAt}
          className="mb-1 ml-[19px]"
        />
      )}
    </div>
  );
}

/** The sub-items with the list at `path` (the to-do's own list for `[]`) replaced by `list`. */
function withListAt(views: readonly SubItemView[], path: readonly number[], list: SubItemView[]): SubItemView[] {
  const [head, ...rest] = path;
  if (head === undefined) return list;
  return views.map((view, i) =>
    i === head ? { ...view, subItems: withListAt(view.subItems ?? [], rest, list) } : view,
  );
}

/** The sub-items without the one at `path`. */
function withoutAt(nodes: readonly SubItemNode[], path: readonly number[]): SubItemNode[] {
  const [head, ...rest] = path;
  if (rest.length === 0) return nodes.filter((_, i) => i !== head);
  return nodes.map((node, i) => {
    if (i !== head) return node;
    const subItems = withoutAt(node.subItems ?? [], rest);
    return subItems.length > 0 ? { ...node, subItems } : { text: node.text };
  });
}

/**
 * A to-do's sub-items, each with its own box, a pencil that edits it and a trash that deletes it; one with sub-items of its own shows how many
 * are done and lists them under it, indented. `path` is where this list sits under the to-do. With `onReorder` each
 * level is reordered among its siblings like the day's to-dos: a press held on a row drags it, or its Move up and Move
 * down buttons.
 */
function SubItemList({
  item,
  date,
  label,
  subItems,
  path,
  onTick,
  onReorder,
  onDelete,
  className = '',
}: {
  item: DayItemView;
  date: string;
  label: string;
  subItems: readonly SubItemView[];
  path: number[];
  onTick: (done: boolean, sub: number[]) => void;
  onReorder?: (path: number[], list: SubItemView[]) => Promise<unknown>;
  onDelete: (path: number[], text: string) => void;
  className?: string;
}) {
  const listLabel = useT(messages).subItemsOf(label);
  const listClass = `border-l-2 border-ink/10 pl-2 ${className}`;

  function renderRow(sub: SubItemView, index: number) {
    const at = [...path, index];
    const children = sub.subItems ?? [];
    return (
      <>
        <div className="flex items-center">
          <div className="min-w-0 flex-1">
            <CheckRow
              compact
              checked={sub.done}
              label={sub.text}
              meta={children.length > 0 ? `${children.filter((c) => c.done).length}/${children.length}` : undefined}
              onToggle={() => onTick(!sub.done, at)}
            />
          </div>
          <EditTodo item={item} date={date} path={at} label={sub.text} />
          <DeleteSubItem label={sub.text} onDelete={() => onDelete(at, sub.text)} />
        </div>
        {children.length > 0 && (
          <SubItemList
            item={item}
            date={date}
            label={sub.text}
            subItems={children}
            path={at}
            onTick={onTick}
            onReorder={onReorder}
            onDelete={onDelete}
            className="ml-[15px]"
          />
        )}
      </>
    );
  }

  if (!onReorder) {
    return (
      <ul aria-label={listLabel} className={listClass}>
        {subItems.map((sub, index) => (
          <li key={index}>{renderRow(sub, index)}</li>
        ))}
      </ul>
    );
  }

  const ids = siblingIds(subItems);
  const idOf = new Map(subItems.map((sub, i) => [sub, ids[i]!]));
  const byId = new Map(subItems.map((sub, i) => [ids[i]!, sub]));
  return (
    <ReorderList
      items={subItems}
      idOf={(sub) => idOf.get(sub)!}
      labelOf={(sub) => sub.text}
      onReorder={(order) =>
        onReorder(
          path,
          order.flatMap((id) => byId.get(id) ?? []),
        )
      }
      renderRow={(sub) => renderRow(sub, subItems.indexOf(sub))}
      trailingButtons={2}
      label={listLabel}
      className={listClass}
    />
  );
}

/**
 * A quiet pencil: before the delete it opens Edit to-do for this day's copy of the to-do; with `path`, at the end of a
 * sub-item, Edit sub-item for that one (`label` is its text). A sub-item's is the same 44 px target in its shorter row.
 */
function EditTodo({ item, date, path, label }: { item: DayItemView; date: string; path?: number[]; label?: string }) {
  const t = useT(messages);
  const [open, setOpen] = useState(false);
  const sub = path !== undefined;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t.editTodo(label ?? item.text)}
        className={`grid size-11 shrink-0 place-items-center rounded-full text-ink/72 outline-offset-2 hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/10 ${sub ? '-my-0.5' : ''}`}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true" className={sub ? 'size-4.5' : 'size-5'}>
          <path
            d="M12.5 4.5l3 3L8 15H5v-3l7.5-7.5zM11 6l3 3"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <EditTodoSheet open={open} date={date} item={item} path={path} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * A quiet trash at the end of a sub-item: one tap deletes it with its own sub-items. The keyboard moves on to the next
 * box of the to-do, else the one before it.
 */
function DeleteSubItem({ label, onDelete }: { label: string; onDelete: () => void }) {
  const t = useT(messages);
  const button = useRef<HTMLButtonElement>(null);

  function press() {
    const row = button.current?.closest('li');
    const todo = button.current?.closest('[data-todo]');
    if (row && todo && row.contains(document.activeElement)) {
      const boxes = [...todo.querySelectorAll<HTMLElement>('[role="checkbox"]')];
      const first = boxes.findIndex((box) => row.contains(box));
      (boxes.slice(first + 1).find((box) => !row.contains(box)) ?? boxes[first - 1])?.focus();
    }
    onDelete();
  }

  return (
    <button
      ref={button}
      type="button"
      onClick={press}
      aria-label={t.deleteTodo(label)}
      className="-my-0.5 grid size-11 shrink-0 place-items-center rounded-full text-ink/72 outline-offset-2 hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/10"
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4.5">
        <path
          d="M4.5 6h11M8 6V4.5h4V6m-6.5 0 .8 9.5h7.4L14.5 6"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/**
 * Keeps the keyboard where it was when a to-do goes: the next row's checkbox, else the previous
 * row's, else the Add field. Focus that has meanwhile moved somewhere else is left alone.
 */
function focusNeighbor(deleteButton: HTMLElement | null) {
  const row = deleteButton?.closest('[data-todo]');
  const section = deleteButton?.closest('section');
  if (!row || !section) return;
  const active = document.activeElement;
  if (active && active !== document.body && !row.contains(active)) return;
  // The to-do's own boxes (its sub-items too) are skipped: they go with it.
  const boxes = [...section.querySelectorAll<HTMLElement>('[role="checkbox"]')];
  const first = boxes.findIndex((box) => row.contains(box));
  const after = boxes.slice(first + 1).find((box) => !row.contains(box));
  const target = after ?? boxes[first - 1] ?? section.querySelector<HTMLInputElement>('input[data-add-todo]');
  target?.focus();
}

/** A quiet delete at the end of a to-do: one tap deletes it from the day. */
function DeleteTodo({ item, date }: { item: DayItemView; date: string }) {
  const t = useT(messages);
  const remove = useDeleteDayItem(date);
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  const button = useRef<HTMLButtonElement>(null);

  function press() {
    if (sending.current) return;
    sending.current = true;
    remove.mutate(
      { date, item },
      {
        onSuccess: () => {
          focusNeighbor(button.current);
          toast(t.todoDeleted);
        },
        onError: () => toast(t.deleteTodoFailed, 'error'),
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  }

  return (
    <button
      ref={button}
      type="button"
      onClick={press}
      disabled={remove.isPending}
      aria-label={t.deleteTodo(item.text)}
      className="grid size-11 shrink-0 place-items-center rounded-full text-ink/72 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/10 disabled:opacity-60"
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5">
        <path
          d="M4.5 6h11M8 6V4.5h4V6m-6.5 0 .8 9.5h7.4L14.5 6"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

export function AddTodo({ date }: { date: string }) {
  const t = useT(messages);
  const [text, setText] = useState('');
  const add = useAddDayItem(date);
  const toast = useToast();
  // A ref, not the mutation state: a second Enter can land before React has re-rendered.
  const sending = useRef(false);
  // A to-do waiting for the server shows on the list already, so the field clears and takes the next one at once.
  const queued = useRef(false);
  useWhenQueued(
    add,
    () => {
      queued.current = true;
      setText('');
      sending.current = false;
    },
    { quiet: true },
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = text.trim();
    if (trimmed === '' || sending.current) return;
    sending.current = true;
    queued.current = false;
    add.mutate(
      { date, id: newId(), text: trimmed },
      {
        onSuccess: () => {
          if (!queued.current) setText('');
        },
        onError: () => toast(t.addTodoFailed, 'error'),
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  }

  const empty = text.trim() === '';

  // A real field: a soft well with a plus, the placeholder, and Add at its end, live once something is typed. Enter
  // adds too. The well lights up white with a teal ring while it has focus.
  return (
    <form
      onSubmit={submit}
      className="ml-2 flex min-h-[52px] items-center gap-2 rounded-2xl bg-mist py-1 pr-1 pl-3 ring-1 ring-ink/10 transition-[box-shadow,background-color] focus-within:bg-white focus-within:ring-2 focus-within:ring-teal"
    >
      <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center text-teal">
        <svg viewBox="0 0 20 20" className="size-4">
          <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" />
        </svg>
      </span>
      <input
        type="text"
        aria-label={t.addTodo}
        data-add-todo=""
        placeholder={t.addTodoPlaceholder}
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={200}
        enterKeyHint="done"
        className="min-w-0 flex-1 bg-transparent py-2 text-base text-ink placeholder:text-ink/72 focus:outline-none"
      />
      <button
        type="submit"
        disabled={empty}
        className="min-h-11 shrink-0 rounded-xl bg-teal px-4 text-sm font-semibold text-white outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal disabled:opacity-40"
      >
        {t.add}
      </button>
    </form>
  );
}

/**
 * Archive checklist, at the top of the list: every to-do of the day moves into the Archived fold under it at once, with
 * no confirmation, since Restore brings them back. A template's to-dos still come on the other days.
 */
export function ArchiveDay({ date }: { date: string }) {
  const t = useT(messages);
  const archive = useArchiveDay(date);
  const button = useRef<HTMLButtonElement>(null);

  return (
    <button
      ref={button}
      type="button"
      disabled={archive.isPending}
      onClick={() =>
        archive.mutate(undefined, {
          // The button goes with the to-dos, so focus moves on to adding one.
          onSuccess: () =>
            button.current?.closest('section')?.querySelector<HTMLInputElement>('input[data-add-todo]')?.focus(),
        })
      }
      aria-label={t.archiveChecklistAria}
      className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-ink/72 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/10 disabled:opacity-60"
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4">
        <path
          d="M3.5 4.5h13v3h-13zM5 7.5V15.5h10V7.5M8.5 10.5h3"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {archive.isPending ? t.archiving : t.archiveChecklist}
    </button>
  );
}

/**
 * The day's archived to-dos, folded under the list: shown as they were (ticks and where they came from), with Restore,
 * and Delete, which asks in a confirmation box first since it can't be undone.
 */
export function ArchivedDay({ date, items }: { date: string; items: DayItemView[] }) {
  const t = useT(messages);
  const restore = useRestoreDay(date);
  const remove = useDeleteArchived(date);
  const toast = useToast();
  const [asking, setAsking] = useState(false);

  function confirmDelete() {
    if (remove.isPending) return;
    remove.mutate(undefined, {
      onSuccess: () => {
        setAsking(false);
        toast(t.archivedDeleted);
      },
    });
  }

  return (
    <div className="mt-3 border-t border-track px-1 pt-1">
      <ArchivedGroup count={items.length} label={t.archivedChecklist}>
        {items.map((item) => (
          <li key={item.id} className="flex min-h-10 items-center gap-3 px-2 text-sm text-ink/72">
            <span
              aria-hidden="true"
              className={`grid size-5 shrink-0 place-items-center rounded-md ring-1 ring-track ${item.done ? 'bg-track' : ''}`}
            >
              {item.done && (
                <svg viewBox="0 0 20 20" className="size-3.5">
                  <path
                    d="m5 10.5 3.2 3L15 6.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className={item.done ? 'line-through' : ''}>{item.text}</span>
              <span className="sr-only">{item.done ? `, ${t.archivedDone}` : ''}</span>
              {item.carriedFrom && <span className="ml-2 text-xs">{t.from(formatDay(item.carriedFrom))}</span>}
            </span>
          </li>
        ))}
        <li className="flex flex-wrap gap-2 px-2 pt-2 pb-1">
          <button
            type="button"
            disabled={restore.isPending}
            onClick={() => restore.mutate()}
            className={TILE_PILL_CLASS}
          >
            {restore.isPending ? t.restoring : t.restoreChecklist}
          </button>
          <button
            type="button"
            onClick={() => {
              remove.reset();
              setAsking(true);
            }}
            className={DANGER_PILL_CLASS}
          >
            {t.deleteArchived}
          </button>
        </li>
      </ArchivedGroup>
      <ConfirmDialog
        open={asking}
        title={t.deleteArchivedTitle}
        message={t.deleteArchivedMessage(items.length, formatDayHeading(date))}
        confirmLabel={t.deleteArchived}
        pendingLabel={t.deleting}
        pending={remove.isPending}
        error={remove.isError ? t.deleteArchivedFailed : null}
        onConfirm={confirmDelete}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}
