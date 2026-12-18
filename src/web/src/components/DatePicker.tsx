import { addDays, isoWeekday, lastDayOfMonth, monthOf, nextPeriod, previousPeriod } from '@magnetary/shared';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { formatFullDate, formatMonthYear, formatWeekday } from '../lib/format';
import { useT } from '../lib/i18n';
import { zoneDate } from '../lib/today';
import { messages } from './messages';

/** The trigger in the sheets' field look (as `TextInput`). */
export const DATE_FIELD_CLASS =
  'flex h-12 w-full items-center justify-between gap-2 rounded-[14px] border border-teal/55 bg-white px-3.5 text-left text-base text-ink focus:border-teal focus:outline-2 focus:-outline-offset-2 focus:outline-teal disabled:opacity-50 aria-invalid:border-pomegranate';

type DatePickerProps = {
  /** 'YYYY-MM-DD', or '' for none yet. */
  value: string;
  onChange: (date: string) => void;
  min?: string;
  max?: string;
  id?: string;
  'aria-label'?: string;
  'aria-invalid'?: true | undefined;
  'aria-describedby'?: string | undefined;
  /** The trigger's look; the field look by default. */
  className?: string;
};

/** Space between the trigger and the calendar, and kept clear around the window's edges. */
const GAP = 6;
const EDGE = 8;

/** The same day `by` months on (or back), or that month's last day when it is shorter. */
function shiftMonth(date: string, by: number): string {
  let month = monthOf(date);
  for (let step = 0; step < Math.abs(by); step += 1) {
    month = by > 0 ? nextPeriod('month', month) : previousPeriod('month', month);
  }
  return `${month}-${String(Math.min(Number(date.slice(8)), lastDayOfMonth(month))).padStart(2, '0')}`;
}

function clamp(date: string, min?: string, max?: string): string {
  if (min && date < min) return min;
  if (max && date > max) return max;
  return date;
}

/**
 * A date field that opens a calendar in the app's own look, in place of the browser's date box (whose macOS popup
 * can't be styled). The calendar floats over everything, sheets included, and is used with the keyboard as a date
 * picker should be: arrows move a day or a week, Home and End the week's ends, Page Up and Page Down a month (with
 * Shift a year), Enter picks, Escape closes.
 */
export function DatePicker({ value, onChange, min, max, className = DATE_FIELD_CLASS, ...aria }: DatePickerProps) {
  const t = useT(messages);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const valueId = useId();
  const describedBy = [valueId, aria['aria-describedby']].filter(Boolean).join(' ');

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  }, []);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        id={aria.id}
        aria-label={aria['aria-label']}
        aria-invalid={aria['aria-invalid']}
        aria-describedby={describedBy}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-value={value}
        onClick={() => setOpen((shown) => !shown)}
        className={className}
      >
        <span id={valueId} className="num num-public truncate">
          {value ? formatFullDate(value) : t.pickADate}
        </span>
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-[18px] shrink-0 text-teal">
          <rect x="3" y="4.5" width="14" height="12.5" rx="3" fill="none" stroke="currentColor" strokeWidth={1.7} />
          <path d="M3 8.5h14M7 3v3M13 3v3" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <Calendar
          anchor={trigger}
          value={value}
          min={min}
          max={max}
          onPick={(date) => {
            onChange(date);
            close(true);
          }}
          onClose={close}
        />
      )}
    </>
  );
}

type CalendarProps = {
  anchor: RefObject<HTMLButtonElement | null>;
  value: string;
  min?: string;
  max?: string;
  onPick: (date: string) => void;
  onClose: (refocus: boolean) => void;
};

function Calendar({ anchor, value, min, max, onPick, onClose }: CalendarProps) {
  const t = useT(messages);
  const labelId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const today = zoneDate();
  const [focused, setFocused] = useState(() => clamp(value || today, min, max));
  const [month, setMonth] = useState(() => monthOf(focused));
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  // Focus follows the focused day when the calendar opens and after a key moves it, not after a month button.
  const wantFocus = useRef(true);

  // Below the trigger, or above it when it doesn't fit below; kept inside the window.
  const placeIt = useCallback(() => {
    const box = anchor.current?.getBoundingClientRect();
    const element = panel.current;
    if (!box || !element) return;
    const { offsetWidth: width, offsetHeight: height } = element;
    const below = box.bottom + GAP;
    const above = box.top - GAP - height;
    const top = below + height <= window.innerHeight - EDGE || above < EDGE ? below : above;
    const left = Math.max(EDGE, Math.min(box.left, window.innerWidth - EDGE - width));
    setPlace({ top, left });
  }, [anchor]);

  useLayoutEffect(() => {
    placeIt();
    window.addEventListener('resize', placeIt);
    window.addEventListener('scroll', placeIt, true);
    return () => {
      window.removeEventListener('resize', placeIt);
      window.removeEventListener('scroll', placeIt, true);
    };
  }, [placeIt]);

  // A press anywhere else closes it (a press on the trigger toggles it there).
  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (panel.current?.contains(target) || anchor.current?.contains(target)) return;
      onClose(false);
    }
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [anchor, onClose]);

  const ready = place !== null;
  const shownMonthHasFocused = monthOf(focused) === month;
  const tabbable = shownMonthHasFocused ? focused : clamp(`${month}-01`, min, max);

  useLayoutEffect(() => {
    if (!ready || !wantFocus.current) return;
    wantFocus.current = false;
    panel.current?.querySelector<HTMLButtonElement>(`[data-date="${focused}"]`)?.focus();
  }, [ready, focused]);

  function moveTo(date: string) {
    const next = clamp(date, min, max);
    wantFocus.current = true;
    setFocused(next);
    setMonth(monthOf(next));
  }

  function onDayKey(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const moves: Record<string, () => string> = {
      ArrowLeft: () => addDays(day, -1),
      ArrowRight: () => addDays(day, 1),
      ArrowUp: () => addDays(day, -7),
      ArrowDown: () => addDays(day, 7),
      Home: () => addDays(day, 1 - isoWeekday(day)),
      End: () => addDays(day, 7 - isoWeekday(day)),
      PageUp: () => shiftMonth(day, event.shiftKey ? -12 : -1),
      PageDown: () => shiftMonth(day, event.shiftKey ? 12 : 1),
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    moveTo(move());
  }

  // Escape closes the calendar alone (the sheet under it stays), and Tab stays among its own buttons.
  function onPanelKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose(true);
    } else if (event.key === 'Tab' && panel.current) {
      event.preventDefault();
      event.stopPropagation();
      const stops = [...panel.current.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter(
        (button) => button.tabIndex === 0,
      );
      const at = stops.indexOf(document.activeElement as HTMLButtonElement);
      stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
    }
  }

  const lead = isoWeekday(`${month}-01`) - 1;
  const days = Array.from(
    { length: lastDayOfMonth(month) },
    (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`,
  );
  const cells: (string | null)[] = [...Array<null>(lead).fill(null), ...days];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
  const monday = addDays(`${month}-01`, -lead);
  const weekdays = Array.from({ length: 7 }, (_, index) => addDays(monday, index));
  const atFirst = min !== undefined && month <= monthOf(min);
  const atLast = max !== undefined && month >= monthOf(max);

  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-label={t.chooseDate}
      onKeyDown={onPanelKey}
      style={place ?? { top: 0, left: 0, visibility: 'hidden' }}
      className="fixed z-[60] rounded-[22px] bg-white p-3 text-ink shadow-[0_18px_48px_-18px_color-mix(in_oklab,var(--color-scrim)_45%,transparent)] ring-1 ring-ink/10"
    >
      <div className="flex items-center justify-between gap-2 pb-1">
        <button
          type="button"
          aria-label={t.previousMonth}
          disabled={atFirst}
          onClick={() => setMonth(previousPeriod('month', month))}
          className="grid size-11 place-items-center rounded-full text-ink/72 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal disabled:opacity-35"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5">
            <path
              d="m12 5-5 5 5 5"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <p id={labelId} aria-live="polite" className="num num-public text-[15px] font-bold">
          {formatMonthYear(month)}
        </p>
        <button
          type="button"
          aria-label={t.nextMonth}
          disabled={atLast}
          onClick={() => setMonth(nextPeriod('month', month))}
          className="grid size-11 place-items-center rounded-full text-ink/72 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal disabled:opacity-35"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5">
            <path
              d="m8 5 5 5-5 5"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
      <table aria-labelledby={labelId} className="border-separate border-spacing-0">
        <thead>
          <tr>
            {weekdays.map((day) => (
              <th key={day} scope="col" className="h-8 w-11 text-xs font-semibold text-ink/72">
                {formatWeekday(day)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, row) => (
            <tr key={row}>
              {week.map((day, column) =>
                day === null ? (
                  <td key={column} />
                ) : (
                  <td key={day} className="p-0">
                    <button
                      type="button"
                      data-date={day}
                      tabIndex={day === tabbable ? 0 : -1}
                      disabled={(min !== undefined && day < min) || (max !== undefined && day > max)}
                      aria-label={formatFullDate(day)}
                      aria-pressed={day === value}
                      aria-current={day === today ? 'date' : undefined}
                      onKeyDown={(event) => onDayKey(event, day)}
                      onClick={() => onPick(day)}
                      className={`num num-public relative grid size-11 place-items-center rounded-full text-sm font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal disabled:opacity-35 ${
                        day === value ? 'bg-ink text-white' : day === today ? 'text-teal' : 'text-ink'
                      }`}
                    >
                      {Number(day.slice(8))}
                      {day === today && (
                        <span
                          aria-hidden="true"
                          className={`absolute bottom-1.5 size-1 rounded-full ${day === value ? 'bg-butter' : 'bg-teal'}`}
                        />
                      )}
                    </button>
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>,
    document.body,
  );
}
