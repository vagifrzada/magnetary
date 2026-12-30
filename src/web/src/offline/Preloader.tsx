import { useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useCurrency } from '../lib/currency';
import { zoneDate } from '../lib/today';
import { useModules } from '../modules/context';
import { offlineEnabled } from './enabled';
import { startPreload } from './preload';

/** Keeps the phone's copy of the data filled while offline mode is on. Draws nothing. */
export function Preloader() {
  return offlineEnabled() ? <Running /> : null;
}

function Running() {
  const client = useQueryClient();
  const modules = useModules();
  const restoring = useIsRestoring();
  const { currency } = useCurrency();
  const latest = useRef(currency);
  latest.current = currency;

  useEffect(() => {
    if (restoring) return;
    return startPreload(client, modules, () => ({ currency: latest.current, today: zoneDate() }));
  }, [client, modules, restoring]);
  return null;
}
