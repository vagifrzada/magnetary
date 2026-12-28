import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { useT } from '../lib/i18n';
import { barEntries, barMoreEntries, useModules } from '../modules/context';
import type { NavIcon } from '../modules/types';
import { messages } from './messages';

const itemClass =
  'flex flex-1 flex-col items-center gap-1.5 px-1 pt-3 pb-2.5 text-[11px] font-semibold outline-offset-[-3px] focus-visible:outline-2 focus-visible:outline-teal';

/** The chip over each label, holding its icon: the current page's is butter. */
function Chip({ current, Icon }: { current: boolean; Icon: NavIcon }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-8 w-8 items-center justify-center rounded-[10px] ${current ? 'bg-butter' : 'bg-track'}`}
    >
      <Icon />
    </span>
  );
}

/** Three dots, for More. */
const MoreIcon: NavIcon = ({ className }) => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className={className}>
    <circle cx="4.5" cy="10" r="1.7" />
    <circle cx="10" cy="10" r="1.7" />
    <circle cx="15.5" cy="10" r="1.7" />
  </svg>
);

/** Whether a path is a page of the entry or sits under it, so a wallet's page belongs to Accounts. */
function isUnder(pathname: string, to: string): boolean {
  return pathname === to || pathname.startsWith(`${to}/`);
}

export function BottomNav() {
  const t = useT(messages);
  const { pathname } = useLocation();
  const modules = useModules();
  const mainLinks = barEntries(modules);
  const moreLinks = barMoreEntries(modules);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const moreActive = moreLinks.some((link) => isUnder(pathname, link.to));

  useEffect(() => {
    if (!moreOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      setMoreOpen(false);
      moreButton.current?.focus();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [moreOpen]);

  return (
    <nav
      aria-label={t.mainNav}
      className="fixed inset-x-0 bottom-0 z-40 rounded-t-[26px] bg-white pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex max-w-3xl">
        {mainLinks.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.to === '/'}
            onClick={() => setMoreOpen(false)}
            className={({ isActive }) => `${itemClass} ${isActive ? 'text-ink' : 'text-ink/72'}`}
          >
            {({ isActive }) => (
              <>
                <Chip current={isActive} Icon={link.icon} />
                {link.label}
              </>
            )}
          </NavLink>
        ))}
        <div className="relative flex flex-1">
          <button
            ref={moreButton}
            type="button"
            aria-expanded={moreOpen}
            aria-current={moreActive || undefined}
            aria-controls={menuId}
            onClick={() => setMoreOpen((open) => !open)}
            className={`${itemClass} ${moreActive ? 'text-ink' : 'text-ink/72'}`}
          >
            <Chip current={moreActive} Icon={MoreIcon} />
            {t.more}
          </button>
          <AnimatePresence>
            {moreOpen && (
              <>
                <div data-testid="more-backdrop" className="fixed inset-0 -z-10" onClick={() => setMoreOpen(false)} />
                <motion.div
                  id={menuId}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  transition={{ duration: 0.15 }}
                  className="absolute right-2 bottom-full mb-2 w-44 rounded-[20px] bg-white p-1.5 text-ink ring-1 ring-ink/10"
                >
                  {moreLinks.map((link) => (
                    <NavLink
                      key={link.to}
                      to={link.to}
                      onClick={() => setMoreOpen(false)}
                      className={({ isActive }) =>
                        `block rounded-xl px-3 py-2.5 text-base outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal ${
                          isActive ? 'bg-mist font-semibold' : ''
                        }`
                      }
                    >
                      {link.label}
                    </NavLink>
                  ))}
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      </div>
    </nav>
  );
}
