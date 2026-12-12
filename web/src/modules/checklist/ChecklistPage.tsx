import { addDays, type DayItemView } from '@board/shared';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { SECONDARY_BUTTON_CLASS } from '../../components/formControls';
import { ReorderList } from '../../components/ReorderList';
import { formatDayHeading } from '../../lib/format';
import { FillSheet } from './FillSheet';
import { useDay, useReorderDay, useSaveNote } from './hooks';
import { useToday } from '../../lib/useToday';
import { AddTodo, TodoRow } from './todos';
import { NoteEditor } from '../../components/NoteEditor';
import { PeriodSwitcher } from '../../components/PeriodSwitcher';
import { LoadError, SkeletonRows } from '../../components/parts';
import { TileFrame } from '../../components/Tile';
import { useToast } from '../../components/Toast';

/** The earliest day the date field goes to. */
const FIRST_DAY = '2000-01-01';

/** The date if it is a real calendar day written as YYYY-MM-DD, else null. */
function validDate(value: string | null): string | null {
  if (value === null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null;
}

/** Past, present and future days: their to-dos (the day's own ones can be reordered) and their note. */
export function ChecklistPage() {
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
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ink">Checklist</h1>
        <Link
          to="/checklist/templates"
          className="inline-flex min-h-11 items-center rounded-full bg-white px-4 text-sm font-semibold text-ink ring-1 ring-ink/20 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-mist"
        >
          Templates
        </Link>
      </div>
      <div>
        <PeriodSwitcher
          previousLabel="Previous day"
          nextLabel="Next day"
          onPrevious={() => go(addDays(date, -1))}
          onNext={() => go(addDays(date, 1))}
          label={
            <h2>
              {formatDayHeading(date)}
              {relative && <span className="block text-sm font-medium text-ink/72">{relative}</span>}
            </h2>
          }
        />
        <label className="mt-3 flex items-center justify-center gap-2 text-sm text-ink/72">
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
            className="num min-h-11 rounded-[14px] border border-teal/55 bg-white px-3 text-base text-ink outline-offset-2 focus:outline-2 focus:outline-teal"
          />
        </label>
      </div>
      <DayList key={date} date={date} today={today} />
    </div>
  );
}

function DayList({ date, today }: { date: string; today: string }) {
  const day = useDay(date);
  const saveNote = useSaveNote(date);
  const toast = useToast();

  return (
    <div className="flex flex-col gap-2.5">
      <TileFrame title="To-dos" tone="butter" busy={day.isPending}>
        {/* Rows sit 8 px in from their own edge, so the list steps out to line them up with the title. */}
        <div className="-mx-2 mt-1">
          {day.data ? (
            <DayContent date={date} today={today} items={day.data.items} />
          ) : day.isError ? (
            <LoadError message="Couldn’t load this day." onRetry={() => void day.refetch()} retrying={day.isFetching} />
          ) : (
            <SkeletonRows count={3} />
          )}
        </div>
      </TileFrame>
      {day.data && (
        <TileFrame title="Note" tone="white">
          <NoteEditor
            key={date}
            saved={day.data.note}
            onSave={(body, options) =>
              saveNote.mutate(
                { body, keepalive: options?.keepalive },
                { onError: () => toast('Couldn’t save the note. Try again.') },
              )
            }
          />
        </TileFrame>
      )}
    </div>
  );
}

function DayContent({ date, today, items }: { date: string; today: string; items: DayItemView[] }) {
  const [filling, setFilling] = useState(false);
  const carried = items.filter((item) => item.carriedFrom !== null);
  const own = items.filter((item) => item.carriedFrom === null && !item.preview);
  const previews = items.filter((item) => item.preview);
  const hint =
    items.length > 0
      ? null
      : date < today
        ? 'Nothing was planned for this day.'
        : date === today
          ? 'No to-dos yet. Add the first one for today.'
          : 'Nothing planned yet. Add a to-do or fill from a template.';

  return (
    <>
      {hint && <p className="px-2 py-3 text-sm">{hint}</p>}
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
      {previews.length > 0 && (
        <>
          <p className="px-2 pt-3 pb-1 text-sm text-ink/72">Preview: templates add these when the day starts.</p>
          <ul>
            {previews.map((item) => (
              <li key={item.id}>
                <TodoRow item={item} date={date} />
              </li>
            ))}
          </ul>
        </>
      )}
      <AddTodo date={date} />
      {date >= today && (
        <>
          <button type="button" onClick={() => setFilling(true)} className={`mx-2 mt-3 ${SECONDARY_BUTTON_CLASS}`}>
            Fill from template
          </button>
          <FillSheet date={date} open={filling} onClose={() => setFilling(false)} />
        </>
      )}
    </>
  );
}

/** The day's own items, which can be dragged by their handle or moved with the Move up and Move down buttons. */
function OwnItems({ date, items }: { date: string; items: DayItemView[] }) {
  const reorder = useReorderDay(date);

  return (
    <ReorderList
      items={items}
      idOf={(item) => item.id}
      labelOf={(item) => item.text}
      onReorder={(ids) => reorder.mutateAsync(ids)}
      renderRow={(item) => <TodoRow item={item} date={date} />}
    />
  );
}
