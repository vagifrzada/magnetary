import { useEffect, useState } from 'react';

const ASKED_MS = 3000;

/** The state of a two-tap action: the first tap asks, and the question lapses after 3 seconds. */
export function useAsked(): [asked: boolean, setAsked: (asked: boolean) => void] {
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setAsked(false), ASKED_MS);
    return () => clearTimeout(timer);
  }, [asked]);

  return [asked, setAsked];
}
