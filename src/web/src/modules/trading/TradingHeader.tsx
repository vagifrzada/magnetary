import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { PAGE_TITLE_CLASS, SEGMENTED_CLASS, segmentClass } from '../../components/formControls';
import { useT } from '../../lib/i18n';
import { messages } from './messages';

const PAGES = [
  { to: '/trading', label: 'calendar' },
  { to: '/trading/calculator', label: 'calculator' },
  { to: '/trading/stats', label: 'stats' },
] as const;

/** The title, the way between the three pages (a More entry has no sub-pages in the sidebar) and the page's own controls. */
export function TradingHeader({ children }: { children?: ReactNode }) {
  const t = useT(messages);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className={`mr-auto ${PAGE_TITLE_CLASS}`}>{t.title}</h1>
      <nav aria-label={t.pages} className={SEGMENTED_CLASS}>
        {PAGES.map((page) => (
          <NavLink
            key={page.to}
            to={page.to}
            end
            className={({ isActive }) => `inline-flex items-center ${segmentClass(isActive)}`}
          >
            {t[page.label]}
          </NavLink>
        ))}
      </nav>
      {children}
    </div>
  );
}
