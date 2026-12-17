import { formatMoney, type Currency } from '@magnetary/shared';
import { motion, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { useEffect } from 'react';

type RollingNumberProps = {
  minor: number;
  /** The currency the amount is in (take it from the same response as `minor`). */
  currency: Currency;
  className?: string;
};

/* Damped just past critical, so the digits never overshoot the real amount. */
const ROLL = { stiffness: 280, damping: 34 };

/**
 * An amount whose digits roll like an odometer to each new value. Screen readers get only the
 * final value (in the label and as hidden text, so the live region announces it once).
 */
export function RollingNumber({ minor, currency, className }: RollingNumberProps) {
  const reduceMotion = useReducedMotion();
  const value = useSpring(minor, ROLL);
  const rolling = useTransform(value, (latest) => formatMoney(Math.round(latest), currency));
  const final = formatMoney(minor, currency);

  useEffect(() => {
    if (reduceMotion) value.jump(minor);
    else value.set(minor);
  }, [minor, reduceMotion, value]);

  return (
    <span aria-live="polite" aria-label={final} className={`num ${className ?? ''}`}>
      <span className="sr-only">{final}</span>
      {reduceMotion ? (
        <span aria-hidden="true">{final}</span>
      ) : (
        <motion.span aria-hidden="true">{rolling}</motion.span>
      )}
    </span>
  );
}
