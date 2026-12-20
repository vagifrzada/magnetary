import { useState } from 'react';
import { useT } from '../lib/i18n';
import { useServerDown } from './connection';
import { offlineEnabled } from './enabled';
import { messages } from './messages';
import { OfflineSheet } from './OfflineSheet';
import { useOutbox } from './outbox';
import { useFailed } from './store';

const PILL =
  'flex h-11 max-w-44 items-center truncate rounded-full bg-white px-3 text-sm font-semibold whitespace-nowrap ring-1 ring-teal/10 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal lg:max-w-none lg:px-4';

/** The top bar's note while something is happening (offline with changes waiting, syncing, or changes that failed); it opens the sync sheet. */
export function OfflinePill() {
  const t = useT(messages);
  const down = useServerDown();
  const { waiting, syncing } = useOutbox();
  const failed = useFailed();
  const [open, setOpen] = useState(false);
  if (!offlineEnabled()) return null;

  let label: string;
  let tone = 'text-teal';
  if (down) {
    label = waiting.length > 0 ? t.pillOfflineWaiting(waiting.length) : t.pillOffline;
  } else if (syncing) {
    label = t.pillSyncing;
  } else if (failed.length > 0) {
    label = t.pillFailed(failed.length);
    tone = 'text-pomegranate';
  } else {
    // Nothing to show, but a sheet that is open stays until it is closed.
    return <OfflineSheet open={open} onClose={() => setOpen(false)} />;
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${PILL} ${tone}`}>
        {label}
      </button>
      <OfflineSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}
