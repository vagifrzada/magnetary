import { Link, NavLink, useLocation, type Location } from 'react-router';
import { useT } from '../lib/i18n';
import { useMe } from '../lib/me';
import { useClosedSections } from '../lib/sidebar';
import { moreEntries, navEntries, useModules } from '../modules/context';
import type { MoreEntry, NavChild } from '../modules/types';
import { Logo } from './Logo';
import { messages } from './messages';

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

/** Who is logged in: a coin with their initials, then their name (just the coin, named in a tooltip, when folded). */
function Identity({ collapsed }: { collapsed: boolean }) {
  const { name } = useMe();
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');

  return (
    <div
      title={collapsed ? name : undefined}
      className={`flex items-center gap-3 py-1 ${collapsed ? 'justify-center' : 'px-3'}`}
    >
      {/* tile-dark keeps the ink text dark in dark mode, where the coin stays yellow. */}
      <span
        aria-hidden="true"
        className="tile-dark grid size-8 shrink-0 place-items-center rounded-full bg-coin text-xs font-bold text-ink"
      >
        {initials}
      </span>
      <span className={`min-w-0 truncate text-sm font-semibold text-ink ${collapsed ? 'sr-only' : ''}`}>{name}</span>
    </div>
  );
}

type SideNavProps = { collapsed: boolean; onCollapsedChange: (collapsed: boolean) => void };

/**
 * The desktop nav: every page in one column on the left (Add expense and Add income are in the top bar). The small
 * round button on its edge folds it down to its icons (each named in a tooltip) and back. A section with sub-pages has a chevron that
 * folds them away.
 */
export function SideNav({ collapsed, onCollapsedChange }: SideNavProps) {
  const t = useT(messages);
  const location = useLocation();
  const modules = useModules();
  const [closed, toggleSection] = useClosedSections();
  const mainLinks = navEntries(modules);
  const moreLinks = moreEntries(modules);
  const label = collapsed ? 'sr-only' : '';
  const shape = collapsed ? 'justify-center px-0' : 'px-3';

  return (
    <nav
      aria-label={t.mainNav}
      className={`fixed inset-y-0 left-0 z-40 bg-white transition-[width] duration-200 ${collapsed ? 'w-18' : 'w-60'}`}
    >
      {/* In the Mac app the window buttons sit here, and this strip moves the window like a title bar. */}
      <div data-tauri-drag-region aria-hidden="true" className="absolute inset-x-0 top-0 hidden h-12 mac:block" />
      {/* On the nav's right edge, level with the logo. Outside the scrolling part, which would cut it in half. */}
      <button
        type="button"
        onClick={() => onCollapsedChange(!collapsed)}
        aria-label={collapsed ? t.expandSidebar : t.collapseSidebar}
        title={collapsed ? t.expandSidebar : t.collapseSidebar}
        className="absolute top-[1.625rem] -right-3.5 z-10 grid size-7 place-items-center rounded-full bg-white text-ink ring-1 ring-ink/25 outline-offset-2 transition-colors before:absolute before:-inset-2 before:content-[''] hover:ring-ink/50 focus-visible:outline-2 focus-visible:outline-teal mac:top-[3.625rem]"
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
      <div
        className={`flex h-full flex-col gap-6 overflow-x-hidden overflow-y-auto py-6 mac:pt-14 ${collapsed ? 'px-3' : 'px-4'}`}
      >
        <Link
          to="/"
          title={collapsed ? 'Magnetary' : undefined}
          className={`flex items-center gap-2 rounded-2xl text-2xl font-extrabold tracking-tight whitespace-nowrap text-ink outline-offset-2 transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-teal ${collapsed ? 'justify-center' : 'self-start px-3'}`}
        >
          <Logo className="size-8 shrink-0" />
          <span className={label}>Magnetary</span>
        </Link>
        <ul className="flex flex-col gap-1">
          {mainLinks.map((link) => {
            const children = collapsed ? [] : (link.children ?? []);
            const scores = children.map((child) => matchScore(child, location));
            const best = Math.max(-1, ...scores);
            const open = !closed.includes(link.to);
            const listId = `sections${link.to.replaceAll('/', '-')}`;
            return (
              <li key={link.to}>
                <div className="relative">
                  <NavLink
                    to={link.to}
                    end={link.to === '/'}
                    title={collapsed ? link.label : undefined}
                    className={({ isActive }) =>
                      `${linkClass} ${shape} ${children.length > 0 ? 'pr-12' : ''} ${isActive ? 'bg-butter text-ink' : 'text-ink/72 hover:bg-mist hover:text-ink'}`
                    }
                  >
                    <link.icon className="shrink-0" />
                    <span className={label}>{link.label}</span>
                  </NavLink>
                  {children.length > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleSection(link.to)}
                      aria-label={t.subPages(link.label)}
                      aria-expanded={open}
                      aria-controls={open ? listId : undefined}
                      className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-2xl text-ink/72 outline-offset-[-2px] hover:text-ink focus-visible:outline-2 focus-visible:outline-teal"
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 20 20"
                        className={`size-4 transition-transform duration-200 ${open ? '' : '-rotate-90'}`}
                        fill="none"
                        stroke="currentColor"
                      >
                        <path d="m5 8 5 5 5-5" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  )}
                </div>
                {children.length > 0 && open && (
                  <ul id={listId} className="mt-1 mb-1 ml-6 flex flex-col gap-0.5 border-l border-track pl-3">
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
        <div className="flex flex-col gap-1 border-t border-track pt-4">
          <Identity collapsed={collapsed} />
          <ul className="flex flex-col gap-1">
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
        </div>
      </div>
    </nav>
  );
}
