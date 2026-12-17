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
