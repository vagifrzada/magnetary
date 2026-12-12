import type { ReactNode } from 'react';

type PeriodSwitcherProps = {
  /** The period shown between the buttons: a date, a month, a week or a year. */
  label: ReactNode;
  previousLabel: string;
  nextLabel: string;
  onPrevious: () => void;
  onNext: () => void;
};

/** Steps through days, months, weeks or years: a round white button on each side of the period's name. */
export function PeriodSwitcher({ label, previousLabel, nextLabel, onPrevious, onNext }: PeriodSwitcherProps) {
  return (
    <div className="flex items-center justify-between gap-2">
      <StepButton label={previousLabel} direction="previous" onClick={onPrevious} />
      <div className="min-w-0 flex-1 text-center text-base font-semibold text-ink">{label}</div>
      <StepButton label={nextLabel} direction="next" onClick={onNext} />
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
    // The button is the 44 px a thumb needs; the white circle drawn inside it is 40 px.
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="group grid size-11 shrink-0 place-items-center text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
    >
      <span className="grid size-10 place-items-center rounded-full bg-white group-active:bg-track">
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
      </span>
    </button>
  );
}
