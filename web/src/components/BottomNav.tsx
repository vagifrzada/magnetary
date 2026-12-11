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
  'flex flex-1 flex-col items-center gap-1.5 px-1 py-3 text-sm outline-offset-[-3px] focus-visible:outline-2 focus-visible:outline-seaglass';

/** The carpet-row diamond that marks the current page. */
function Diamond({ visible }: { visible: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`size-1.5 rotate-45 bg-saffron ${visible ? '' : 'opacity-0'}`}
    />
  );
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
      className="fixed inset-x-0 bottom-0 z-40 bg-caspian pb-[env(safe-area-inset-bottom)] text-seaglass"
    >
      <div className="mx-auto flex max-w-3xl">
        {MAIN_LINKS.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.to === '/'}
            onClick={() => setMoreOpen(false)}
            className={({ isActive }) => `${itemClass} ${isActive ? 'font-semibold' : ''}`}
          >
            {({ isActive }) => (
              <>
                <Diamond visible={isActive} />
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
            className={`${itemClass} ${moreActive ? 'font-semibold' : ''}`}
          >
            <Diamond visible={moreActive} />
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
                  className="absolute right-2 bottom-full mb-2 w-44 rounded-2xl bg-surface p-1.5 text-ink shadow-lg"
                >
                  {MORE_LINKS.map((link) => (
                    <NavLink
                      key={link.to}
                      to={link.to}
                      onClick={() => setMoreOpen(false)}
                      className={({ isActive }) =>
                        `block rounded-xl px-3 py-2.5 text-base outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-caspian ${
                          isActive ? 'bg-seaglass font-semibold' : ''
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
