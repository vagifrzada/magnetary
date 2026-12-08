import { useEffect, useState } from 'react';
import { bakuDate, formatToday, msUntilBakuMidnight } from './today';

/** The current Baku date and its top bar label. It rolls over at midnight and when the page returns to the foreground. */
export function useToday(): { date: string; label: string } {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    const refresh = () => {
      const current = new Date();
      setNow((previous) => (bakuDate(previous) === bakuDate(current) ? previous : current));
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        refresh();
        schedule();
      }, msUntilBakuMidnight());
    };
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      refresh();
      schedule();
    };

    schedule();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  return { date: bakuDate(now), label: formatToday(now) };
}
