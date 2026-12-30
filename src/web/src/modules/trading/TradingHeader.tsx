import { useEffect, useRef, type ReactNode } from 'react';
import { NavLink } from 'react-router';
import { PAGE_TITLE_CLASS, SEGMENTED_CLASS, segmentClass } from '../../components/formControls';
import { useT } from '../../lib/i18n';
import { messages } from './messages';

const PAGES = [
  { to: '/trading', label: 'stats' },
  { to: '/trading/calendar', label: 'calendar' },
  { to: '/trading/calculator', label: 'calculator' },
  { to: '/trading/review', label: 'review' },
  { to: '/trading/plan', label: 'planTab' },
] as const;

/**
 * A page's title and its own controls. The sidebar lists the five pages, so the switch between them only shows without
 * it: on a smaller screen, or while the sidebar is folded.
 */
export function TradingHeader({ title, children }: { title: string; children?: ReactNode }) {
  const t = useT(messages);
  const pages = useRef<HTMLElement>(null);
  // The five don't fit a phone, so the row scrolls; the page that is open is never the one out of sight.
  useEffect(() => {
    const open = pages.current?.querySelector('[aria-current]');
    open?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, []);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className={`mr-auto ${PAGE_TITLE_CLASS}`}>{title}</h1>
      <div className="min-w-0 max-lg:basis-full lg:hidden group-data-folded/shell:lg:block">
        <nav ref={pages} aria-label={t.pages} className={`${SEGMENTED_CLASS} overflow-x-auto`}>
          {PAGES.map((page) => (
            <NavLink
              key={page.to}
              to={page.to}
              end
              className={({ isActive }) => `inline-flex shrink-0 items-center ${segmentClass(isActive)}`}
            >
              {t[page.label]}
            </NavLink>
          ))}
        </nav>
      </div>
      {children}
    </div>
  );
}
