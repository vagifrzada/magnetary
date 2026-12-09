import { addDays, type DayItemView } from '@board/shared';
import { AnimatePresence, Reorder, useDragControls, useReducedMotion } from 'motion/react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useToast } from '../../components/Toast';
import { formatDayHeading } from '../../lib/format';
import { useDay } from '../../lib/queries';
import { useToday } from '../../lib/useToday';
import { AddTodo, NoteField, TodoRow } from '../board/TodayList';
import { LoadError, Section, SkeletonRows } from '../board/parts';
import { useReorderDay } from './hooks';

/** The earliest day the date field goes to. */
const FIRST_DAY = '2000-01-01';

/** The date if it is a real calendar day written as YYYY-MM-DD, else null. */
function validDate(value: string | null): string | null {
  if (value === null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? value
    : null;
}

/** Past, present and future days: their to-dos (the day's own ones can be reordered) and their note. */
export function DaysPage() {
  const [params, setParams] = useSearchParams();
  const today = useToday().date;
  const date = validDate(params.get('date')) ?? today;
  // What the date field shows while a year is being typed, which passes through 0002, 0020 and 0202
  // before it is a day to go to. It follows the page whenever the day changes.
  const [typed, setTyped] = useState(date);
  const [typedFor, setTypedFor] = useState(date);
  if (typedFor !== date) {
    setTypedFor(date);
    setTyped(date);
  }

  function go(next: string) {
    setParams(next === today ? {} : { date: next });
  }

  const relative =
    date === today
      ? 'Today'
      : date === addDays(today, -1)
        ? 'Yesterday'
        : date === addDays(today, 1)
          ? 'Tomorrow'
          : null;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="sr-only">Days</h1>
      <div>
        <div className="flex items-center justify-between gap-2">
          <StepButton
            label="Previous day"
            direction="previous"
            onClick={() => go(addDays(date, -1))}
          />
          <h2 className="min-w-0 text-center text-2xl font-semibold tracking-tight text-ink">
            {formatDayHeading(date)}
            {relative && (
              <span className="block text-base font-medium text-ink/65">{relative}</span>
            )}
          </h2>
          <StepButton label="Next day" direction="next" onClick={() => go(addDays(date, 1))} />
        </div>
        <label className="mt-3 flex items-center justify-center gap-2 text-sm text-ink/65">
          Go to date
          {/* The ring shows on any focus: Safari never treats a date field as focus-visible. */}
          <input
            type="date"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              const picked = validDate(event.target.value);
              // Only a day from the year 2000 on is one to show.
              if (picked && picked >= FIRST_DAY) go(picked);
            }}
            className="num min-h-11 rounded-xl border border-caspian/60 bg-surface px-3 text-base text-ink outline-offset-2 focus:outline-2 focus:outline-caspian"
          />
        </label>
      </div>
      <DayList key={date} date={date} today={today} />
    </div>
  );
}

function StepButton({
  label,
  direction,
  onClick,
}: {
  label: string;
  direction: 'previous' | 'next';
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid size-12 shrink-0 place-items-center rounded-full text-caspian outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian active:bg-caspian/10"
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5">
        <path
          d={direction === 'previous' ? 'M12.5 4 6.5 10l6 6' : 'M7.5 4l6 6-6 6'}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.25}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

function DayList({ date, today }: { date: string; today: string }) {
  const day = useDay(date);

  return (
    <Section title="To-dos" busy={day.isPending}>
      {day.data ? (
        <DayContent date={date} today={today} items={day.data.items} note={day.data.note} />
      ) : day.isError ? (
        <LoadError
          message="Couldn’t load this day."
          onRetry={() => void day.refetch()}
          retrying={day.isFetching}
        />
      ) : (
        <SkeletonRows count={3} />
      )}
    </Section>
  );
}

function DayContent({
  date,
  today,
  items,
  note,
}: {
  date: string;
  today: string;
  items: DayItemView[];
  note: string;
}) {
  const carried = items.filter((item) => item.carriedFrom !== null);
  const own = items.filter((item) => item.carriedFrom === null);
  const future = date > today;
  const hint = future
    ? 'Plan ahead: add to-dos for this day.'
    : items.length > 0
      ? null
      : date < today
        ? 'Nothing was planned for this day.'
        : 'No to-dos yet. Add the first one for today.';

  return (
    <>
      {hint && <p className="px-2 py-3 text-base text-ink/65">{hint}</p>}
      {carried.length > 0 && (
        <ul>
          {carried.map((item) => (
            <li key={item.id}>
              <TodoRow item={item} date={date} />
            </li>
          ))}
        </ul>
      )}
      <OwnItems date={date} items={own} />
      <AddTodo date={date} />
      <NoteField date={date} saved={note} placeholder="Anything to remember" />
    </>
  );
}

/** The day's own items, which can be dragged by their handle or moved with the Move up and Move down buttons. */
function OwnItems({ date, items }: { date: string; items: DayItemView[] }) {
  const reorder = useReorderDay(date);
  const toast = useToast();
  const reduceMotion = useReducedMotion();
  // The order while it is being changed, until the server has answered.
  const [pending, setPending] = useState<string[] | null>(null);

  const shown = pending
    ? [
        ...pending.flatMap((id) => items.find((item) => item.id === id) ?? []),
        ...items.filter((item) => !pending.includes(item.id)),
      ]
    : items;
  const ids = shown.map((item) => item.id);

  function save(next: string[]) {
    if (next.join() === items.map((item) => item.id).join()) {
      setPending(null);
      return;
    }
    setPending(next);
    reorder.mutate(next, {
      onError: () => toast('Couldn’t save the order. Try again.'),
      onSettled: () => setPending(null),
    });
  }

  function move(index: number, by: -1 | 1) {
    const next = [...ids];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    save(next);
  }

  if (shown.length === 0) return null;
  if (shown.length === 1) {
    return (
      <ul>
        <li>
          <TodoRow item={shown[0]} date={date} />
        </li>
      </ul>
    );
  }

  return (
    <Reorder.Group as="ul" axis="y" values={ids} onReorder={setPending}>
      <AnimatePresence initial={false}>
        {shown.map((item, index) => (
          <OwnRow
            key={item.id}
            item={item}
            date={date}
            canMoveUp={index > 0}
            canMoveDown={index < shown.length - 1}
            onMove={(by) => move(index, by)}
            onDrop={() => pending && save(pending)}
            reduceMotion={reduceMotion ?? false}
          />
        ))}
      </AnimatePresence>
    </Reorder.Group>
  );
}

type OwnRowProps = {
  item: DayItemView;
  date: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (by: -1 | 1) => void;
  onDrop: () => void;
  reduceMotion: boolean;
};

function OwnRow({ item, date, canMoveUp, canMoveDown, onMove, onDrop, reduceMotion }: OwnRowProps) {
  const controls = useDragControls();

  return (
    <Reorder.Item
      as="li"
      value={item.id}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDrop}
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      whileDrag={reduceMotion ? undefined : { scale: 1.02, backgroundColor: '#F4F8F7' }}
      transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
      className="relative flex items-center rounded-xl"
    >
      <div className="min-w-0 flex-1">
        <TodoRow item={item} date={date} />
      </div>
      {/*
        The Move buttons are for the keyboard and screen readers; a finger or a mouse drags the handle.
        Until focus reaches them they are visually hidden but still read, and nothing invisible sits
        over the row, so a VoiceOver double tap on them cannot land on the checkbox underneath. Shown,
        they sit left of the row's Delete button (44 px) and the drag handle (44 px), not over them.
      */}
      <div
        role="group"
        aria-label={item.text}
        className="absolute top-1/2 right-[5.75rem] flex -translate-y-1/2 gap-1 rounded-full bg-surface p-0.5 shadow-sm not-focus-within:sr-only"
      >
        <MoveButton
          label="Move up"
          direction="up"
          disabled={!canMoveUp}
          onClick={() => onMove(-1)}
        />
        <MoveButton
          label="Move down"
          direction="down"
          disabled={!canMoveDown}
          onClick={() => onMove(1)}
        />
      </div>
      <span
        aria-hidden="true"
        onPointerDown={(event) => controls.start(event)}
        className="grid size-11 shrink-0 cursor-grab touch-none place-items-center text-caspian/60 active:cursor-grabbing"
      >
        <svg viewBox="0 0 20 20" className="size-5" fill="currentColor">
          {[5, 10, 15].map((y) => (
            <g key={y}>
              <circle cx={7.5} cy={y} r={1.4} />
              <circle cx={12.5} cy={y} r={1.4} />
            </g>
          ))}
        </svg>
      </span>
    </Reorder.Item>
  );
}

function MoveButton({
  label,
  direction,
  disabled,
  onClick,
}: {
  label: string;
  direction: 'up' | 'down';
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-full text-caspian outline-offset-1 focus-visible:outline-2 focus-visible:outline-caspian enabled:active:bg-caspian/10 disabled:text-caspian/30"
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4">
        <path
          d={direction === 'up' ? 'M5 12.5l5-5 5 5' : 'M5 7.5l5 5 5-5'}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.25}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
