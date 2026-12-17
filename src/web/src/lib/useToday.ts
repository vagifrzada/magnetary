import { useEffect, useState } from 'react';
import { formatToday, getAppTimeZone, msUntilMidnight, zoneDate } from './today';

/**
 * The current date in the app's zone and its top bar label. It rolls over at midnight, when the page returns to the
 * foreground and when the zone changes (the zone is set before the page that uses this draws).
 */
export function useToday(): { date: string; label: string } {
  const [now, setNow] = useState(() => new Date());
  const zone = getAppTimeZone();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    const refresh = () => {
      const current = new Date();
      setNow((previous) => (zoneDate(previous) === zoneDate(current) ? previous : current));
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        refresh();
        schedule();
      }, msUntilMidnight());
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
  }, [zone]);

  return { date: zoneDate(now), label: formatToday(now) };
}
