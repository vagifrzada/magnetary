import { limitState, type LimitState } from '@magnetary/shared';

type LimitBarProps = {
  spentMinor: number;
  limitMinor: number;
  label: string;
};

const FILL: Record<LimitState, string> = {
  ok: 'bg-teal',
  warn: 'bg-warn',
  over: 'bg-pomegranate',
};

/* Colour alone must not carry the state, so the screen reader text says it in words. */
const STATE_NOTE: Record<LimitState, string> = {
  ok: '',
  warn: ', close to the limit',
  over: ', over the limit',
};

/**
 * A category limit as a plain bar: the spent part is filled in the state's colour, full once over the limit. Made of
 * spans, so it is valid phrasing content inside a button.
 */
export function LimitBar({ spentMinor, limitMinor, label }: LimitBarProps) {
  const state = limitState(spentMinor, limitMinor);
  const ratio = limitMinor > 0 ? spentMinor / limitMinor : spentMinor > 0 ? 1 : 0;
  const filled = Math.min(1, Math.max(0, ratio));
  const percent = Math.round(Math.max(0, ratio) * 100);
  const valueText = limitMinor <= 0 && state === 'over' ? 'Over the limit' : `${percent}% used${STATE_NOTE[state]}`;

  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(filled * 100)}
      aria-valuetext={valueText}
      data-state={state}
      className="block h-2.5 overflow-hidden rounded-full bg-ink/14"
    >
      <span
        data-part="fill"
        className={`block h-full rounded-full ${FILL[state]}`}
        style={{ width: `${filled * 100}%` }}
      />
    </span>
  );
}
