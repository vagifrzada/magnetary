import { addDays, type DayItemView } from '@magnetary/shared';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PAGE_ACTION_CLASS, PAGE_TITLE_CLASS } from '../../components/formControls';
import { ReorderList } from '../../components/ReorderList';
import { formatDayHeading, formatMonthYear, formatWeekday } from '../../lib/format';
import { useT } from '../../lib/i18n';
import { FillSheet } from './FillSheet';
import { useDay, useReorderDay, useSaveNote } from './hooks';
import { messages } from './messages';
import { useToday } from '../../lib/useToday';
import { AddTodo, ArchiveDay, ArchivedDay, TodoRow } from './todos';
import { NoteEditor } from '../../components/NoteEditor';
import { LoadError, SkeletonRows } from '../../components/parts';
import { TileFrame } from '../../components/Tile';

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
  const t = useT(messages);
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
      ? t.today
      : date === addDays(today, -1)
        ? t.yesterday
        : date === addDays(today, 1)
          ? t.tomorrow
          : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className={PAGE_TITLE_CLASS}>{t.title}</h1>
        <Link to="/checklist/templates" className={`${PAGE_ACTION_CLASS} lg:hidden`}>
          {t.templatesLink}
        </Link>
      </div>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-base font-bold text-ink">{formatMonthYear(date.slice(0, 7))}</p>
          {/* The shown day, for a screen reader: the week strip shows it in ink. */}
          <h2 className="sr-only">
            {formatDayHeading(date)}
            {relative && <span> {relative}</span>}
          </h2>
          <div className="flex items-center gap-2">
            {date !== today && (
              <button type="button" onClick={() => go(today)} className={PAGE_ACTION_CLASS}>
                {t.backToToday}
              </button>
            )}
            {/* The ring shows on any focus: Safari never treats a date field as focus-visible. */}
            <input
              type="date"
              aria-label={t.goToDate}
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value);
                const picked = validDate(event.target.value);
                // Only a day from the year 2000 on is one to show.
                if (picked && picked >= FIRST_DAY) go(picked);
              }}
              className="num min-h-10 cursor-pointer rounded-full bg-white px-4 text-sm font-semibold text-ink outline-offset-2 focus:outline-2 focus:outline-teal"
            />
          </div>
        </div>
        <WeekStrip date={date} today={today} onPick={go} />
      </div>
      <DayList key={date} date={date} today={today} />
    </div>
  );
}

/** The seven days, Monday to Sunday, of the week the shown day is in: the shown one in ink, today marked with a dot. */
function WeekStrip({ date, today, onPick }: { date: string; today: string; onPick: (day: string) => void }) {
  const t = useT(messages);
  const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  const monday = addDays(date, -weekday);
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index));

  return (
    <ol aria-label={t.daysOfTheWeek} className="grid grid-cols-7 gap-1.5">
      {days.map((day) => {
        const shown = day === date;
        const isToday = day === today;
        return (
          <li key={day}>
            <button
              type="button"
              aria-label={isToday ? t.todayAria(formatDayHeading(day)) : formatDayHeading(day)}
              aria-current={shown ? 'date' : undefined}
              onClick={() => onPick(day)}
              className={`flex w-full flex-col items-center gap-0.5 rounded-2xl py-2 outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-teal ${
                shown ? 'bg-ink text-white' : 'bg-white text-ink hover:bg-white/60'
              }`}
            >
              <span className={`text-xs font-semibold ${shown ? 'text-white/75' : 'text-ink/72'}`}>
                {formatWeekday(day)}
              </span>
              <span className="num num-public text-lg leading-tight font-bold">{Number(day.slice(8))}</span>
              <span
                aria-hidden="true"
                className={`size-1.5 rounded-full ${isToday ? (shown ? 'bg-butter' : 'bg-teal') : 'bg-transparent'}`}
              />
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function DayList({ date, today }: { date: string; today: string }) {
  const t = useT(messages);
  const day = useDay(date);
  const saveNote = useSaveNote(date);
  const items = day.data?.items.filter((item) => !item.preview);
  const done = items?.filter((item) => item.done).length ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <TileFrame title={t.todos} titleStyle="heading" tone="white" busy={day.isPending} className="!p-5">
        {day.data && day.data.items.length > 0 && (
          <div className="absolute top-3.5 right-3.5 flex items-center gap-2">
            {items && items.length > 0 && (
              <p className="num num-public text-xs font-semibold text-ink/72">{t.doneCount(done, items.length)}</p>
            )}
            <ArchiveDay date={date} />
          </div>
        )}
        {/* Rows sit 8 px in from their own edge, so the list steps out to line them up with the title. */}
        <div className="-mx-2 mt-2">
          {day.data ? (
            <>
              <DayContent date={date} today={today} items={day.data.items} />
              {(day.data.archived?.length ?? 0) > 0 && <ArchivedDay date={date} items={day.data.archived!} />}
            </>
          ) : day.isError ? (
            <LoadError message={t.loadDayError} onRetry={() => void day.refetch()} retrying={day.isFetching} />
          ) : (
            <SkeletonRows count={3} />
          )}
        </div>
      </TileFrame>
      {day.data && (
        <section aria-label={t.note} className="rounded-[26px] bg-white p-5">
          <NoteEditor
            key={date}
            saved={day.data.note}
            heading={<h2 className="text-base font-extrabold text-ink">{t.note}</h2>}
            onSave={(body, options) => saveNote.mutate({ body, keepalive: options?.keepalive })}
          />
        </section>
      )}
    </div>
  );
}

function DayContent({ date, today, items }: { date: string; today: string; items: DayItemView[] }) {
  const t = useT(messages);
  const [filling, setFilling] = useState(false);
  const carried = items.filter((item) => item.carriedFrom !== null);
  const own = items.filter((item) => item.carriedFrom === null && !item.preview);
  const previews = items.filter((item) => item.preview);
  const hint =
    items.length > 0 ? null : date < today ? t.nothingPlanned : date === today ? t.noTodosToday : t.nothingPlannedYet;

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
          <p className="px-2 pt-3 pb-1 text-sm text-ink/72">{t.previewLine}</p>
          <ul>
            {previews.map((item) => (
              <li key={item.id}>
                <TodoRow item={item} date={date} />
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-64">
          <AddTodo date={date} />
        </div>
        {date >= today && (
          <>
            <button type="button" onClick={() => setFilling(true)} className={`mr-2 ${PAGE_ACTION_CLASS}`}>
              {t.fillFromTemplate}
            </button>
            <FillSheet date={date} open={filling} onClose={() => setFilling(false)} />
          </>
        )}
      </div>
    </>
  );
}

/** The day's own items, dragged after a press held on the row, or moved with the Move up and Move down buttons. */
function OwnItems({ date, items }: { date: string; items: DayItemView[] }) {
  const reorder = useReorderDay(date);

  return (
    <ReorderList
      items={items}
      idOf={(item) => item.id}
      labelOf={(item) => item.text}
      onReorder={(ids) => reorder.mutateAsync(ids)}
      renderRow={(item) => <TodoRow item={item} date={date} />}
      trailingButtons={2}
    />
  );
}
