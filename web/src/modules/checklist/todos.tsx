import type { DayItemView } from '@magnetary/shared';
import { useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { CheckRow } from '../../components/CheckRow';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useToast } from '../../components/Toast';
import { formatDay, formatDayHeading } from '../../lib/format';
import { EditTodoSheet } from './EditTodoSheet';
import { useAddDayItem, useClearDay, useDeleteDayItem, useToggleDayItem } from './hooks';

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
  const toggle = useToggleDayItem(date);
  const row = useRef<HTMLDivElement>(null);
  useKeepFocusWhenStored(row, item);

  const subItems = item.subItems ?? [];
  const doneSubs = subItems.filter((sub) => sub.done).length;

  return (
    <div ref={row} data-todo data-template-item={item.templateItemId ?? undefined}>
      <div className="flex items-center">
        <div className="min-w-0 flex-1">
          <CheckRow
            checked={item.done}
            label={item.text}
            tag={item.preview ? 'Preview' : item.carriedFrom ? `from ${formatDay(item.carriedFrom)}` : undefined}
            meta={subItems.length > 0 ? `${doneSubs}/${subItems.length}` : undefined}
            onToggle={() => toggle.mutate({ item, done: !item.done })}
          />
        </div>
        <EditTodo item={item} date={date} />
        <DeleteTodo item={item} date={date} />
      </div>
      {subItems.length > 0 && (
        <ul aria-label={`${item.text}: sub-items`} className="mr-11 mb-1 ml-[19px] border-l-2 border-ink/10 pl-2">
          {subItems.map((sub, index) => (
            <li key={index}>
              <CheckRow
                compact
                checked={sub.done}
                label={sub.text}
                onToggle={() => toggle.mutate({ item, done: !sub.done, sub: index })}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A quiet pencil before the delete: opens Edit to-do for this day's copy of the to-do. */
function EditTodo({ item, date }: { item: DayItemView; date: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Edit ${item.text}`}
        className="grid size-11 shrink-0 place-items-center rounded-full text-ink/72 outline-offset-2 hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/10"
      >
        <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5">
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
      <EditTodoSheet open={open} date={date} item={item} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * Keeps the keyboard where it was when a to-do goes: the next row's checkbox, else the previous
 * row's, else the Add field. Focus that has meanwhile moved somewhere else is left alone.
 */
function focusNeighbour(deleteButton: HTMLElement | null) {
  const row = deleteButton?.closest('[data-todo]');
  const section = deleteButton?.closest('section');
  if (!row || !section) return;
  const active = document.activeElement;
  if (active && active !== document.body && !row.contains(active)) return;
  // The to-do's own boxes (its sub-items too) are skipped: they go with it.
  const boxes = [...section.querySelectorAll<HTMLElement>('[role="checkbox"]')];
  const first = boxes.findIndex((box) => row.contains(box));
  const after = boxes.slice(first + 1).find((box) => !row.contains(box));
  const target =
    after ?? boxes[first - 1] ?? section.querySelector<HTMLInputElement>('input[aria-label="Add a to-do"]');
  target?.focus();
}

/** A quiet delete at the end of a to-do: one tap deletes it from the day. */
function DeleteTodo({ item, date }: { item: DayItemView; date: string }) {
  const remove = useDeleteDayItem(date);
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  const button = useRef<HTMLButtonElement>(null);

  function press() {
    if (sending.current) return;
    sending.current = true;
    remove.mutate(item, {
      onSuccess: () => {
        focusNeighbour(button.current);
        toast('To-do deleted');
      },
      onError: () => toast('Couldn’t delete the to-do. Try again.'),
      onSettled: () => {
        sending.current = false;
      },
    });
  }

  return (
    <button
      ref={button}
      type="button"
      onClick={press}
      disabled={remove.isPending}
      aria-label={`Delete ${item.text}`}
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
  const [text, setText] = useState('');
  const add = useAddDayItem(date);
  const toast = useToast();
  // A ref, not the mutation state: a second Enter can land before React has re-rendered.
  const sending = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = text.trim();
    if (trimmed === '' || sending.current) return;
    sending.current = true;
    add.mutate(trimmed, {
      onSuccess: () => setText(''),
      onError: () => toast('Couldn’t add the to-do. Try again.'),
      onSettled: () => {
        sending.current = false;
      },
    });
  }

  return (
    <form
      onSubmit={submit}
      className="flex min-h-12 items-center gap-3 rounded-xl px-2 outline-offset-2 focus-within:outline-2 focus-within:outline-teal"
    >
      <span
        aria-hidden="true"
        className="grid size-6 shrink-0 place-items-center rounded-md border-2 border-dashed border-teal/60 text-teal"
      >
        <svg viewBox="0 0 20 20" className="size-3.5">
          <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" />
        </svg>
      </span>
      <input
        type="text"
        aria-label="Add a to-do"
        placeholder="Add a to-do"
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={200}
        enterKeyHint="done"
        className="min-w-0 flex-1 bg-transparent py-2.5 text-base text-ink placeholder:text-ink/72 focus:outline-none"
      />
    </form>
  );
}

/**
 * Deletes the day's checklist, at the top of the list: a confirmation box first, then every to-do of the day goes. A
 * template's to-dos still come on the other days.
 */
export function ClearDay({ date, count }: { date: string; count: number }) {
  const clear = useClearDay(date);
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  function confirm() {
    if (clear.isPending) return;
    clear.mutate(undefined, {
      onSuccess: () => {
        setOpen(false);
        toast('Checklist deleted');
        // The button goes with the to-dos, so focus moves on to adding one.
        button.current?.closest('section')?.querySelector<HTMLInputElement>('input[aria-label="Add a to-do"]')?.focus();
      },
    });
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => {
          clear.reset();
          setOpen(true);
        }}
        aria-label="Delete this day’s checklist"
        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-ink/72 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/10"
      >
        <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4">
          <path
            d="M4.5 6h11M8 6V4.5h4V6m-6.5 0 .8 9.5h7.4L14.5 6"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Delete checklist
      </button>
      <ConfirmDialog
        open={open}
        title="Delete this checklist?"
        message={`${count === 1 ? 'The one to-do' : `All ${count} to-dos`} on ${formatDayHeading(date)} will be deleted. Are you sure?`}
        confirmLabel="Delete checklist"
        pendingLabel="Deleting…"
        pending={clear.isPending}
        error={clear.isError ? 'Couldn’t delete the checklist. Try again.' : null}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}
