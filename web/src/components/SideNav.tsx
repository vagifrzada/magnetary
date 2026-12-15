import { Link, NavLink, useLocation, type Location } from 'react-router';
import { moreEntries, navEntries, useModules } from '../modules/context';
import type { MoreEntry, NavChild } from '../modules/types';
import { Logo } from './Logo';

const linkClass =
  'flex items-center gap-3 rounded-2xl py-2.5 text-base font-semibold whitespace-nowrap outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-teal';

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

/** A More entry without an icon of its own shows its first letter. */
function MoreEntryIcon({ entry }: { entry: MoreEntry }) {
  if (entry.icon) return <entry.icon />;
  return (
    <span aria-hidden="true" className="grid size-5 place-items-center text-sm font-bold">
      {entry.label.charAt(0)}
    </span>
  );
}

type SideNavProps = { collapsed: boolean; onCollapsedChange: (collapsed: boolean) => void };

/**
 * The desktop nav: every page in one column on the left (Add expense and Add income are in the top bar). The small
 * round button on its edge folds it down to its icons (each named in a tooltip) and back.
 */
export function SideNav({ collapsed, onCollapsedChange }: SideNavProps) {
  const location = useLocation();
  const modules = useModules();
  const mainLinks = navEntries(modules);
  const moreLinks = moreEntries(modules);
  const label = collapsed ? 'sr-only' : '';
  const shape = collapsed ? 'justify-center px-0' : 'px-3';

  return (
    <nav
      aria-label="Main"
      className={`fixed inset-y-0 left-0 z-40 flex flex-col gap-6 overflow-x-hidden overflow-y-auto bg-white py-6 transition-[width] duration-200 ${collapsed ? 'w-18 px-3' : 'w-60 px-4'}`}
    >
      <Link
        to="/"
        title={collapsed ? 'Magnetary' : undefined}
        className={`flex items-center gap-2 rounded-2xl text-2xl font-extrabold tracking-tight whitespace-nowrap text-ink outline-offset-2 transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-teal ${collapsed ? 'justify-center' : 'self-start px-3'}`}
      >
        <Logo className="size-8 shrink-0" />
        <span className={label}>Magnetary</span>
      </Link>
      {/* Fixed, so the nav's scrolling never clips it: it sits on the nav's right edge, level with the logo. */}
      <button
        type="button"
        onClick={() => onCollapsedChange(!collapsed)}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        className={`fixed top-[1.625rem] z-50 grid size-7 place-items-center rounded-full bg-white text-ink/72 ring-1 ring-track outline-offset-2 transition-[left] duration-200 before:absolute before:-inset-2 before:content-[''] hover:text-ink focus-visible:outline-2 focus-visible:outline-teal ${collapsed ? 'left-[calc(4.5rem-0.875rem)]' : 'left-[calc(15rem-0.875rem)]'}`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className={`size-4 transition-transform duration-200 ${collapsed ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
        >
          <path d="M12 5 7 10l5 5" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <ul className="flex flex-col gap-1">
        {mainLinks.map((link) => {
          const children = collapsed ? [] : (link.children ?? []);
          const scores = children.map((child) => matchScore(child, location));
          const best = Math.max(-1, ...scores);
          return (
            <li key={link.to}>
              <NavLink
                to={link.to}
                end={link.to === '/'}
                title={collapsed ? link.label : undefined}
                className={({ isActive }) =>
                  `${linkClass} ${shape} ${isActive ? 'bg-butter text-ink' : 'text-ink/72 hover:bg-mist hover:text-ink'}`
                }
              >
                <link.icon className="shrink-0" />
                <span className={label}>{link.label}</span>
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
                          className={`block rounded-xl px-3 py-1.5 text-sm whitespace-nowrap outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-teal ${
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
              title={collapsed ? link.label : undefined}
              className={({ isActive }) =>
                `${linkClass} ${shape} ${isActive ? 'bg-mist text-ink' : 'text-ink/72 hover:bg-mist hover:text-ink'}`
              }
            >
              <MoreEntryIcon entry={link} />
              <span className={label}>{link.label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
