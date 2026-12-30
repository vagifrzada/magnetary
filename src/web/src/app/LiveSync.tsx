import { useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { startLive } from '../lib/live';

/** Shows other devices' changes as they are made. Draws nothing. */
export function LiveSync() {
  const client = useQueryClient();
  const restoring = useIsRestoring();
  useEffect(() => {
    // A test of a page answers only the requests it knows; `live.test.ts` covers this.
    if (restoring || import.meta.env.MODE === 'test') return;
    return startLive(client);
  }, [client, restoring]);
  return null;
}
