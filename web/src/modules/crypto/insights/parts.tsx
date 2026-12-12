import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

/** A white card with a small heading, as the other sections of the wallet page. */
export function InsightCard({
  id,
  title,
  aside,
  children,
}: {
  id: string;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-[26px] bg-white p-3.5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className="text-xs font-semibold text-ink/72">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A colour key with its name and figure: the legend and the readout in one. */
export function Key({ swatch, label, value }: { swatch: string; label: string; value: string }) {
  return (
    <span className="inline-flex items-baseline gap-1.5 text-sm">
      <span aria-hidden="true" className={`inline-block size-2.5 shrink-0 rounded-[3px] ${swatch}`} />
      <span className="text-ink/72">{label}</span>
      <span className="num font-bold text-ink">{value}</span>
    </span>
  );
}

/** The width of an element as it is laid out, kept up to date; `fallback` until it has been measured. */
export function useWidth(ref: RefObject<HTMLElement | null>, fallback = 640): number {
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

const dayYear = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const dayOnly = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const monthYear = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** '2026-12-08' → 'Dec 8, 2026'. */
export const formatFullDay = (day: string) => dayYear.format(new Date(`${day}T00:00:00Z`));
/** '2026-12-08' → 'Dec 8'. */
export const formatShortDay = (day: string) => dayOnly.format(new Date(`${day}T00:00:00Z`));
/** '2026-12-08' → 'Dec 2026'. */
export const formatMonthOfDay = (day: string) => monthYear.format(new Date(`${day}T00:00:00Z`));

const moment = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** When a transfer happened, as a day in this browser's time zone: 'Dec 8, 2026'. */
export const formatMoment = (iso: string) => moment.format(new Date(iso));

const usdWhole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const usdCents = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const usdTiny = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumSignificantDigits: 3 });

/** A token price in USD: '$1,234.56' from a dollar up, '$0.5' as '$0.50' and '$0.1234' below, '$0.000123' under a cent. */
export function formatUsdPrice(price: number): string {
  if (price >= 1) return usdWhole.format(price);
  return price >= 0.01 ? usdCents.format(price) : usdTiny.format(price);
}
