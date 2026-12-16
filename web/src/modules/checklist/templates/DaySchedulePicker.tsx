import { isoWeekday, WEEKDAYS, type DaySchedule, type Weekday } from '@magnetary/shared';
import { useId } from 'react';
import { SelectField } from '../../../components/formControls';
import { useT } from '../../../lib/i18n';
import { useToday } from '../../../lib/useToday';
import { messages } from './messages';

const KIND_VALUES = ['none', 'daily', 'weekdays', 'weekends', 'days'] as const;

type DaySchedulePickerProps = {
  value: DaySchedule;
  onChange(next: DaySchedule): void;
  error?: string;
};

/** Which days a template fills: none (filled by hand only), every day, weekdays, weekends or the days picked one by one. */
export function DaySchedulePicker({ value, onChange, error }: DaySchedulePickerProps) {
  const t = useT(messages);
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
      <SelectField
        label={t.repeats}
        value={value.kind}
        onChange={pickKind}
        options={KIND_VALUES.map((kind) => ({ value: kind, label: t.kinds[kind] }))}
      />
      {value.kind === 'days' && (
        <div>
          <p id={groupId} className="sr-only">
            {t.days}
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
                  aria-label={t.weekdayNames[day - 1]}
                  onClick={() => toggle(day)}
                  className={`h-11 min-w-11 flex-1 rounded-full border text-sm font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal ${
                    pressed ? 'border-ink bg-ink text-white' : 'border-teal/55 bg-white text-ink'
                  }`}
                >
                  {t.weekdayShort[day - 1]}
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
