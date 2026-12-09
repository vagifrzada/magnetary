import type { DayItemView } from '@board/shared';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { CheckRow } from '../../components/CheckRow';
import { useToast } from '../../components/Toast';
import { formatDay } from '../../lib/format';
import {
  useAddDayItem,
  useDay,
  useDeleteDayItem,
  useSaveNote,
  useToggleDayItem,
} from '../../lib/queries';
import { LoadError, Section, SkeletonRows } from './parts';

const NOTE_SAVE_DELAY_MS = 600;
/** How long the second tap on Delete has to come after the first. */
const CONFIRM_MS = 3000;

/** The day's to-dos (with the ones carried over from earlier days), a line to add one, and the day's note. */
export function TodayList({ date }: { date: string }) {
  const day = useDay(date);
  const reduceMotion = useReducedMotion();

  return (
    <Section title="Today" busy={day.isPending}>
      {day.data ? (
        <>
          {day.data.items.length === 0 && (
            <p className="px-2 py-3 text-base text-ink/65">
              No to-dos yet. Add the first one for today.
            </p>
          )}
          <ul>
            <AnimatePresence initial={false}>
              {day.data.items.map((item) => (
                <motion.li
                  key={item.id}
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
                >
                  <TodoRow item={item} date={date} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          <AddTodo date={date} />
          <NoteField date={date} saved={day.data.note} />
        </>
      ) : day.isError ? (
        <LoadError
          message="Couldn’t load this section."
          onRetry={() => void day.refetch()}
          retrying={day.isFetching}
        />
      ) : (
        <SkeletonRows count={3} />
      )}
    </Section>
  );
}

export function TodoRow({ item, date }: { item: DayItemView; date: string }) {
  const toggle = useToggleDayItem(date);
  const toast = useToast();

  return (
    <div className="flex items-center">
      <div className="min-w-0 flex-1">
        <CheckRow
          checked={item.done}
          label={item.text}
          tag={item.carriedFrom ? `from ${formatDay(item.carriedFrom)}` : undefined}
          onToggle={() =>
            toggle.mutate(
              { id: item.id, done: !item.done },
              { onError: () => toast('Couldn’t update the to-do. Try again.') },
            )
          }
        />
      </div>
      <DeleteTodo item={item} />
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
    boxes[here + 1] ??
    boxes[here - 1] ??
    section.querySelector<HTMLInputElement>('input[aria-label="Add a to-do"]');
  target?.focus();
}

/** A quiet delete at the end of a to-do: the first tap asks, the second deletes, and the question lapses after 3 seconds. */
function DeleteTodo({ item }: { item: DayItemView }) {
  const remove = useDeleteDayItem();
  const toast = useToast();
  const [asked, setAsked] = useState(false);
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setAsked(false), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [asked]);

  function press() {
    if (sending.current) return;
    if (!asked) {
      setAsked(true);
      return;
    }
    sending.current = true;
    setAsked(false);
    remove.mutate(item.id, {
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
          ? 'min-h-11 bg-pomegranate px-3 text-sm font-semibold text-surface focus-visible:outline-pomegranate'
          : 'grid size-11 place-items-center text-ink/65 focus-visible:outline-caspian active:bg-caspian/10'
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
      className="flex min-h-12 items-center gap-3 rounded-xl px-2 outline-offset-2 focus-within:outline-2 focus-within:outline-caspian"
    >
      <span
        aria-hidden="true"
        className="grid size-6 shrink-0 place-items-center rounded-md border-2 border-dashed border-caspian/60 text-caspian"
      >
        <svg viewBox="0 0 20 20" className="size-3.5">
          <path
            d="M10 4v12M4 10h12"
            stroke="currentColor"
            strokeWidth={2.5}
            strokeLinecap="round"
          />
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
        className="min-w-0 flex-1 bg-transparent py-2.5 text-base text-ink placeholder:text-ink/65 focus:outline-none"
      />
    </form>
  );
}

/** Saves the note once typing has paused, and on leaving the board if a save is still waiting. */
export function NoteField({
  date,
  saved,
  placeholder = 'Anything to remember today',
}: {
  date: string;
  saved: string;
  placeholder?: string;
}) {
  const [body, setBody] = useState(saved);
  const { mutate } = useSaveNote(date);
  const toast = useToast();
  const fieldId = useId();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const unsaved = useRef<string | null>(null);

  const save = useCallback(() => {
    clearTimeout(timer.current);
    if (unsaved.current === null) return;
    mutate(unsaved.current, { onError: () => toast('Couldn’t save the note. Try again.') });
    unsaved.current = null;
  }, [mutate, toast]);

  useEffect(() => save, [save]);

  function change(value: string) {
    setBody(value);
    unsaved.current = value;
    clearTimeout(timer.current);
    timer.current = setTimeout(save, NOTE_SAVE_DELAY_MS);
  }

  return (
    <div className="mt-4 px-2">
      <label htmlFor={fieldId} className="text-sm font-medium text-ink/65">
        Note
      </label>
      <textarea
        id={fieldId}
        value={body}
        onChange={(event) => change(event.target.value)}
        placeholder={placeholder}
        maxLength={5000}
        rows={2}
        className="mt-1.5 block min-h-[4.5rem] w-full resize-none rounded-xl border border-caspian/60 bg-surface px-3.5 py-3 text-base text-ink field-sizing-content placeholder:text-ink/65 focus:border-caspian focus:outline-2 focus:-outline-offset-2 focus:outline-caspian"
      />
    </div>
  );
}
