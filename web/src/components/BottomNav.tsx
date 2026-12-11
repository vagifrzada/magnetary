import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router';

const MAIN_LINKS = [
  { to: '/', label: 'Board' },
  { to: '/transactions', label: 'Transactions' },
  { to: '/days', label: 'Days' },
  { to: '/accounts', label: 'Accounts' },
];

const MORE_LINKS = [
  { to: '/spending', label: 'Spending' },
  { to: '/settings', label: 'Settings' },
];

const itemClass =
  'flex flex-1 flex-col items-center gap-1.5 px-1 pt-3 pb-2.5 text-[11px] font-semibold outline-offset-[-3px] focus-visible:outline-2 focus-visible:outline-teal';

/** The chip over each label: the current page's is butter. */
function Chip({ current }: { current: boolean }) {
  return <span aria-hidden="true" className={`h-8 w-8 rounded-[10px] ${current ? 'bg-butter' : 'bg-track'}`} />;
}

export function BottomNav() {
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const moreActive = MORE_LINKS.some((link) => link.to === pathname);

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
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 rounded-t-[26px] bg-white pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto flex max-w-3xl">
        {MAIN_LINKS.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.to === '/'}
            onClick={() => setMoreOpen(false)}
            className={({ isActive }) => `${itemClass} ${isActive ? 'text-ink' : 'text-ink/72'}`}
          >
            {({ isActive }) => (
              <>
                <Chip current={isActive} />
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
            aria-controls={menuId}
            onClick={() => setMoreOpen((open) => !open)}
            className={`${itemClass} ${moreActive ? 'text-ink' : 'text-ink/72'}`}
          >
            <Chip current={moreActive} />
            More
          </button>
          <AnimatePresence>
            {moreOpen && (
              <>
                <div
                  data-testid="more-backdrop"
                  className="fixed inset-0 -z-10"
                  onClick={() => setMoreOpen(false)}
                />
                <motion.div
                  id={menuId}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  transition={{ duration: 0.15 }}
                  className="absolute right-2 bottom-full mb-2 w-44 rounded-[20px] bg-white p-1.5 text-ink ring-1 ring-ink/10"
                >
                  {MORE_LINKS.map((link) => (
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
