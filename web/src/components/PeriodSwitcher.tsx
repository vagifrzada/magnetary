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
    // The circle is 40 px; the ::after reaches the 44 px a thumb needs.
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="relative grid size-10 shrink-0 place-items-center rounded-full bg-white text-ink outline-offset-2 after:absolute after:-inset-0.5 after:content-[''] focus-visible:outline-2 focus-visible:outline-teal active:bg-track"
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
