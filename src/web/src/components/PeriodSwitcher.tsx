import type { ReactNode } from 'react';

type PeriodSwitcherProps = {
  /** The period shown between the buttons: a date, a month, a week or a year. */
  label: ReactNode;
  previousLabel: string;
  nextLabel: string;
  onPrevious: () => void;
  onNext: () => void;
  /** True when there is nothing after this period, as the current month on a page that stops there. */
  nextDisabled?: boolean;
};

/** Steps through days, months, weeks or years: one white pill with a button on each side of the period's name. */
export function PeriodSwitcher({
  label,
  previousLabel,
  nextLabel,
  onPrevious,
  onNext,
  nextDisabled = false,
}: PeriodSwitcherProps) {
  return (
    <div className="inline-flex items-center gap-1 rounded-full bg-white p-1">
      <StepButton label={previousLabel} direction="previous" onClick={onPrevious} />
      <div className="min-w-44 px-2 text-center text-sm leading-tight font-semibold text-ink">{label}</div>
      <StepButton label={nextLabel} direction="next" onClick={onNext} disabled={nextDisabled} />
    </div>
  );
}

function StepButton({
  label,
  direction,
  onClick,
  disabled = false,
}: {
  label: string;
  direction: 'previous' | 'next';
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="grid size-10 shrink-0 place-items-center rounded-full text-ink outline-offset-2 transition-colors hover:bg-mist focus-visible:outline-2 focus-visible:outline-teal active:bg-track disabled:pointer-events-none disabled:opacity-40"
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
