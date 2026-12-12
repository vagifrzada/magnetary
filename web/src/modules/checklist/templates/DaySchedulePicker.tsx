import { isoWeekday, WEEKDAYS, type DaySchedule, type Weekday } from '@magnetary/shared';
import { useId } from 'react';
import { SelectField } from '../../../components/formControls';
import { WEEKDAY_SHORT } from '../../../lib/schedule';
import { useToday } from '../../../lib/useToday';

const KINDS = [
  { value: 'none', label: 'No repeat' },
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekends', label: 'Weekends' },
  { value: 'days', label: 'Chosen days' },
];
const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

type DaySchedulePickerProps = {
  value: DaySchedule;
  onChange(next: DaySchedule): void;
  error?: string;
};

/** Which days a template fills: none (filled by hand only), every day, weekdays, weekends or the days picked one by one. */
export function DaySchedulePicker({ value, onChange, error }: DaySchedulePickerProps) {
  const today = useToday().date;
  const groupId = useId();
  const errorId = useId();

  function pickKind(kind: string) {
    if (kind === 'days') {
      onChange({ kind: 'days', days: [isoWeekday(today) as Weekday] });
    } else {
      onChange({ kind } as DaySchedule);
    }
  }

  function toggle(day: Weekday) {
    if (value.kind !== 'days') return;
    const picked = value.days.includes(day) ? value.days.filter((d) => d !== day) : [...value.days, day];
    onChange({ kind: 'days', days: WEEKDAYS.filter((d) => picked.includes(d)) });
  }

  return (
    <div className="flex flex-col gap-3">
      <SelectField label="Repeats" value={value.kind} onChange={pickKind} options={KINDS} />
      {value.kind === 'days' && (
        <div>
          <p id={groupId} className="sr-only">
            Days
          </p>
          <div
            role="group"
            aria-labelledby={groupId}
            aria-describedby={error ? errorId : undefined}
            className="flex flex-wrap gap-1"
          >
            {WEEKDAYS.map((day) => {
              const pressed = value.days.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={pressed}
                  aria-label={WEEKDAY_NAMES[day - 1]}
                  onClick={() => toggle(day)}
                  className={`h-11 min-w-11 flex-1 rounded-full border text-sm font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal ${
                    pressed ? 'border-ink bg-ink text-white' : 'border-teal/55 bg-white text-ink'
                  }`}
                >
                  {WEEKDAY_SHORT[day - 1]}
                </button>
              );
            })}
          </div>
          {error && (
            <p id={errorId} className="mt-1.5 text-sm text-pomegranate">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
