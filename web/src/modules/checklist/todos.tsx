import type { DayItemView } from '@board/shared';
import { useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { CheckRow } from '../../components/CheckRow';
import { useToast } from '../../components/Toast';
import { formatDay } from '../../lib/format';
import { useAsked } from '../../lib/useAsked';
import { useAddDayItem, useDeleteDayItem, useToggleDayItem } from './hooks';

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

  return (
    <div ref={row} data-template-item={item.templateItemId ?? undefined} className="flex items-center">
      <div className="min-w-0 flex-1">
        <CheckRow
          checked={item.done}
          label={item.text}
          tag={item.preview ? 'Preview' : item.carriedFrom ? `from ${formatDay(item.carriedFrom)}` : undefined}
          onToggle={() => toggle.mutate({ item, done: !item.done })}
        />
      </div>
      <DeleteTodo item={item} date={date} />
    </div>
  );
}

/**
 * Keeps the keyboard where it was when a to-do goes: the next row's checkbox, else the previous
 * row's, else the Add field. Focus that has meanwhile moved somewhere else is left alone.
 */
function focusNeighbour(deleteButton: HTMLElement | null) {
  const row = deleteButton?.parentElement;
  const section = deleteButton?.closest('section');
  if (!row || !section) return;
  const active = document.activeElement;
  if (active && active !== document.body && !row.contains(active)) return;
  const boxes = [...section.querySelectorAll<HTMLElement>('[role="checkbox"]')];
  const here = boxes.findIndex((box) => row.contains(box));
  const target =
    boxes[here + 1] ?? boxes[here - 1] ?? section.querySelector<HTMLInputElement>('input[aria-label="Add a to-do"]');
  target?.focus();
}

/** A quiet delete at the end of a to-do: the first tap asks, the second deletes, and the ask lapses after 3 seconds. */
function DeleteTodo({ item, date }: { item: DayItemView; date: string }) {
  const remove = useDeleteDayItem(date);
  const toast = useToast();
  const [asked, setAsked] = useAsked();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  const button = useRef<HTMLButtonElement>(null);

  function press() {
    if (sending.current) return;
    if (!asked) {
      setAsked(true);
      return;
    }
    sending.current = true;
    setAsked(false);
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
      aria-label={asked ? `Tap again to delete ${item.text}` : `Delete ${item.text}`}
      className={`shrink-0 rounded-full outline-offset-2 focus-visible:outline-2 disabled:opacity-60 ${
        asked
          ? 'min-h-11 bg-pomegranate px-3 text-sm font-semibold text-white focus-visible:outline-pomegranate'
          : 'grid size-11 place-items-center text-ink/72 focus-visible:outline-teal active:bg-teal/10'
      }`}
    >
      {asked ? (
        'Tap again to delete'
      ) : (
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
      )}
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
