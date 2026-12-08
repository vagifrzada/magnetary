import { limitState, type LimitState } from '@board/shared';
import { motion, useReducedMotion } from 'motion/react';

type WovenBarProps = {
  spentMinor: number;
  limitMinor: number;
  /** Knit the fill in segment by segment (once per session, see useKnitOnce). */
  knit: boolean;
  label: string;
};

const FILL: Record<LimitState, string> = {
  ok: 'bg-caspian',
  warn: 'bg-saffron',
  over: 'bg-pomegranate',
};

/* Colour alone must not carry the state, so the screen reader text says it in words. */
const STATE_NOTE: Record<LimitState, string> = {
  ok: '',
  warn: ', close to the limit',
  over: ', over the limit',
};

const SEGMENTS = 12;
const STITCH_DELAY = 0.04;

/**
 * A category limit drawn as a woven carpet row: the spent part is woven in the state's color over
 * a faint row of the same motif. Over the limit the row is full and ends in a pomegranate knot.
 */
export function WovenBar({ spentMinor, limitMinor, knit, label }: WovenBarProps) {
  const reduceMotion = useReducedMotion();
  const state = limitState(spentMinor, limitMinor);
  const ratio = limitMinor > 0 ? spentMinor / limitMinor : spentMinor > 0 ? 1 : 0;
  const filled = Math.min(1, Math.max(0, ratio));
  const knitting = knit && !reduceMotion;
  const percent = Math.round(Math.max(0, ratio) * 100);
  const valueText =
    limitMinor <= 0 && state === 'over' ? 'Over the limit' : `${percent}% used${STATE_NOTE[state]}`;

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(filled * 100)}
      aria-valuetext={valueText}
      data-state={state}
      className="relative h-3"
    >
      <div className="woven absolute inset-0 rounded-[3px] bg-caspian/15" />
      <div
        className="woven absolute inset-y-0 left-0 flex overflow-hidden rounded-[3px] transition-[width] duration-500 ease-out"
        style={{ width: `${filled * 100}%` }}
      >
        {Array.from({ length: SEGMENTS }, (_, index) => (
          <motion.span
            key={index}
            data-part="segment"
            className={`h-full flex-1 origin-left transition-colors duration-300 ${FILL[state]}`}
            initial={knitting ? { opacity: 0, scaleX: 0 } : false}
            animate={{ opacity: 1, scaleX: 1 }}
            transition={{ delay: index * STITCH_DELAY, duration: 0.18, ease: 'easeOut' }}
          />
        ))}
      </div>
      {state === 'over' && (
        <motion.span
          data-part="knot"
          aria-hidden="true"
          className="absolute top-1/2 right-0 size-3 translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] bg-pomegranate ring-2 ring-surface"
          initial={knitting ? { scale: 0 } : false}
          animate={{ scale: 1 }}
          transition={{
            delay: knitting ? SEGMENTS * STITCH_DELAY : 0,
            type: 'spring',
            stiffness: 500,
            damping: 22,
          }}
        />
      )}
    </div>
  );
}
