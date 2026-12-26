import { useEffect, useState } from 'react';

/**
 * The current moment, renewed on each whole second. It stands still while the page is hidden (the Mac app's window is
 * often closed to the Dock all day) and catches up when the page shows again.
 */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = () => {
      setNow(new Date());
      timer = setTimeout(tick, 1000 - (Date.now() % 1000));
    };
    const onVisibilityChange = () => {
      clearTimeout(timer);
      if (document.visibilityState === 'visible') tick();
    };

    timer = setTimeout(tick, 1000 - (Date.now() % 1000));
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  return now;
}
