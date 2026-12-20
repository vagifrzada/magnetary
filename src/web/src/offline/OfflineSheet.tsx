import { useState } from 'react';
import { BottomSheet } from '../components/BottomSheet';
import { TILE_PILL_CLASS } from '../components/formControls';
import { useT } from '../lib/i18n';
import { messages } from './messages';
import { describeChange, useOutbox } from './outbox';
import { dismissFailed, useFailed, type FailedChange } from './store';

const CARD = 'flex flex-col gap-3 rounded-[26px] bg-white p-3.5';

/** Opened from the top-bar pill: what is waiting to sync, and what couldn’t (with any text it would have lost). */
export function OfflineSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT(messages);
  return (
    <BottomSheet open={open} onClose={onClose} title={t.sheetTitle}>
      <div className="flex flex-col gap-3">
        <Waiting />
        <Failed />
      </div>
    </BottomSheet>
  );
}

function Waiting() {
  const t = useT(messages);
  const { waiting } = useOutbox();
  return (
    <section className={CARD} aria-labelledby="offline-waiting">
      <h2 id="offline-waiting" className="text-base font-bold text-ink">
        {t.waitingTitle}
      </h2>
      {waiting.length === 0 ? (
        <p className="text-sm text-ink/72">{t.waitingEmpty}</p>
      ) : (
        <ol className="flex flex-col gap-1">
          {waiting.map((change) => (
            <li key={change.key} className="min-h-11 content-center rounded-[14px] bg-mist px-3 text-sm text-ink">
              {describeChange(change.id, change.variables)}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Failed() {
  const t = useT(messages);
  const failed = useFailed();
  return (
    <section className={CARD} aria-labelledby="offline-failed">
      <h2 id="offline-failed" className="text-base font-bold text-ink">
        {t.failedTitle}
      </h2>
      {failed.length === 0 ? (
        <p className="text-sm text-ink/72">{t.failedEmpty}</p>
      ) : (
        <>
          <p className="text-sm text-ink/72">{t.failedHint}</p>
          <ul className="flex flex-col gap-2">
            {failed.map((change) => (
              <FailedItem key={change.key} change={change} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function FailedItem({ change }: { change: FailedChange }) {
  const t = useT(messages);
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (change.kept === undefined) return;
    try {
      await navigator.clipboard.writeText(change.kept);
      setCopied(true);
    } catch {
      // The text is still on screen to select by hand.
    }
  }

  return (
    <li className="flex flex-col gap-2 rounded-[14px] bg-mist p-3">
      <span className="text-sm font-semibold text-ink">{change.description}</span>
      <span className="text-sm text-ink/72">{change.reason}</span>
      {change.kept !== undefined && (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-ink/72">{t.keptText}</span>
          <p className="max-h-40 overflow-auto rounded-[14px] bg-white p-3 text-sm whitespace-pre-wrap text-ink select-text">
            {change.kept}
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {change.kept !== undefined && (
          <button type="button" onClick={() => void copy()} className={TILE_PILL_CLASS}>
            {copied ? t.copied : t.copy}
          </button>
        )}
        <button type="button" onClick={() => dismissFailed(change.key)} className={TILE_PILL_CLASS}>
          {t.dismiss}
        </button>
      </div>
    </li>
  );
}
