import { useState } from 'react';
import { readStorage, writeStorage } from './storage';

/** Whether the desktop sidebar is folded down to its icons, kept in localStorage. */
const KEY = 'magnetary.sidebar';

/** The sidebar's state and the way to fold or unfold it; the choice is remembered on this browser. */
export function useSidebarCollapsed(): [boolean, (collapsed: boolean) => void] {
  const [collapsed, setCollapsed] = useState(() => readStorage(KEY) === 'collapsed');
  function change(next: boolean) {
    setCollapsed(next);
    writeStorage(KEY, next ? 'collapsed' : 'open');
  }
  return [collapsed, change];
}

/** The sidebar sections whose sub-pages are folded away, by the path of their nav entry; every other one is open. */
const CLOSED_KEY = 'magnetary.sidebar.closed';

export function useClosedSections(): [readonly string[], (section: string) => void] {
  const [closed, setClosed] = useState(() => (readStorage(CLOSED_KEY) ?? '').split(',').filter(Boolean));
  function toggle(section: string) {
    const next = closed.includes(section) ? closed.filter((one) => one !== section) : [...closed, section];
    setClosed(next);
    writeStorage(CLOSED_KEY, next.join(','));
  }
  return [closed, toggle];
}
