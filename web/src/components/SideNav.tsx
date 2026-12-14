import { Link, NavLink, useLocation, type Location } from 'react-router';
import { moreEntries, navEntries, useModules } from '../modules/context';
import type { NavChild } from '../modules/types';
import { Logo } from './Logo';

const linkClass =
  'flex items-center gap-3 rounded-2xl px-3 py-2.5 text-base font-semibold outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-teal';

/**
 * How well a sub-page link matches where the app is, or -1 when it doesn't: its path must be the page or one above
 * it, and every query value it names must be there. The closest match wins, so All bills is the one lit on a bill's
 * page.
 */
function matchScore(child: NavChild, location: Location): number {
  const url = new URL(child.to, 'http://app');
  const exact = location.pathname === url.pathname;
  if (!exact && !location.pathname.startsWith(`${url.pathname}/`)) return -1;
  const params = new URLSearchParams(location.search);
  for (const [key, value] of url.searchParams) if (params.get(key) !== value) return -1;
  return url.pathname.length * 10 + url.searchParams.size + (exact ? 1 : 0);
}

/** The desktop nav: every page in one column on the left, with Add expense at the top. */
export function SideNav({ onAddExpense }: { onAddExpense: () => void }) {
  const location = useLocation();
  const modules = useModules();
  const mainLinks = navEntries(modules);
  const moreLinks = moreEntries(modules);

  return (
    <nav
      aria-label="Main"
      className="fixed inset-y-0 left-0 z-40 flex w-60 flex-col gap-6 overflow-y-auto bg-white px-4 py-6"
    >
      <Link
        to="/"
        className="flex items-center gap-2 self-start rounded-2xl px-3 text-2xl font-extrabold tracking-tight text-ink outline-offset-2 transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-teal"
      >
        <Logo className="size-8" />
        Magnetary
      </Link>
      <button
        type="button"
        onClick={onAddExpense}
        className="flex items-center justify-center gap-2 rounded-full bg-teal px-5 py-3 text-base font-semibold text-white outline-offset-2 transition-colors hover:bg-teal/90 focus-visible:outline-2 focus-visible:outline-teal"
      >
        <span aria-hidden="true" className="text-xl leading-none">
          +
        </span>
        Add expense
      </button>
      <ul className="flex flex-col gap-1">
        {mainLinks.map((link) => {
          const children = link.children ?? [];
          const scores = children.map((child) => matchScore(child, location));
          const best = Math.max(-1, ...scores);
          return (
            <li key={link.to}>
              <NavLink
                to={link.to}
                end={link.to === '/'}
                className={({ isActive }) =>
                  `${linkClass} ${isActive ? 'bg-butter text-ink' : 'text-ink/72 hover:bg-mist hover:text-ink'}`
                }
              >
                <link.icon />
                {link.label}
              </NavLink>
              {children.length > 0 && (
                <ul className="mt-1 mb-1 ml-6 flex flex-col gap-0.5 border-l border-track pl-3">
                  {children.map((child, index) => {
                    const current = best >= 0 && scores[index] === best;
                    return (
                      <li key={child.to}>
                        <Link
                          to={child.to}
                          aria-current={current ? 'page' : undefined}
                          className={`block rounded-xl px-3 py-1.5 text-sm outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-teal ${
                            current ? 'bg-mist font-semibold text-ink' : 'text-ink/72 hover:bg-mist hover:text-ink'
                          }`}
                        >
                          {child.label}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <ul className="flex flex-col gap-1 border-t border-track pt-4">
        {moreLinks.map((link) => (
          <li key={link.to}>
            <NavLink
              to={link.to}
              className={({ isActive }) =>
                `${linkClass} ${isActive ? 'bg-mist text-ink' : 'text-ink/72 hover:bg-mist hover:text-ink'}`
              }
            >
              {link.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
