import { useEffect, useState } from 'react';

const KNITTED_KEY = 'board.knitted';

/** Whether this session has knitted yet. Unreadable storage (private mode) counts as yes, so nothing replays. */
function knittedThisSession(): boolean {
  try {
    return window.sessionStorage.getItem(KNITTED_KEY) !== null;
  } catch {
    return true;
  }
}

/**
 * True for the first board in a browser session, so the limit bars knit in once.
 * The answer is fixed for the life of the component and written down after mount,
 * which keeps it stable under StrictMode and while the first board stays on screen.
 */
export function useKnitOnce(): boolean {
  const [knit] = useState(() => !knittedThisSession());

  useEffect(() => {
    if (!knit) return;
    try {
      window.sessionStorage.setItem(KNITTED_KEY, '1');
    } catch {
      // Without storage the bars simply knit again next time.
    }
  }, [knit]);

  return knit;
}
