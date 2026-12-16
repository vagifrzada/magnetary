import { DISPLAY_CURRENCIES } from '@magnetary/shared';
import { motion } from 'motion/react';
import { useCurrency } from '../lib/currency';
import { useT } from '../lib/i18n';
import { messages } from './messages';

export function CurrencySwitch() {
  const t = useT(messages);
  const { currency, setCurrency } = useCurrency();

  return (
    <div role="group" aria-label={t.displayCurrency} className="inline-flex rounded-full bg-white p-0.5">
      {DISPLAY_CURRENCIES.map((option) => {
        const active = option === currency;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            onClick={() => setCurrency(option)}
            className={`relative min-h-11 rounded-full px-3.5 text-sm font-medium outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal ${
              active ? 'text-white' : 'text-ink'
            }`}
          >
            {active && (
              <motion.span
                layoutId="currency-pill"
                className="absolute inset-0 rounded-full bg-ink"
                transition={{ type: 'spring', duration: 0.35, bounce: 0.15 }}
              />
            )}
            <span className="relative">{option}</span>
          </button>
        );
      })}
    </div>
  );
}
