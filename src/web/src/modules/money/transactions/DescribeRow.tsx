import type { DraftView } from '@magnetary/shared';
import { onlineManager } from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';
import { Field, TextInput, TILE_PILL_CLASS } from '../../../components/formControls';
import { ApiError } from '../../../lib/api';
import { useT } from '../../../lib/i18n';
import { offlineEnabled } from '../../../offline';
import { useDraft } from './hooks';
import { messages } from './messages';
import type { QuickAddKind } from './QuickAddSheet';

type DescribeRowProps = { kind: QuickAddKind; onDraft: (draft: DraftView) => void };

const subscribeOnline = (listener: () => void) => onlineManager.subscribe(listener);
const isOnline = () => onlineManager.isOnline();

/**
 * One sentence ("taksi 12 manat dünən") that the assistant turns into the sheet's fields. It sits above the form, so
 * Enter here fills the sheet and never saves the expense. A failure leaves every field as it was.
 */
export function DescribeRow({ kind, onDraft }: DescribeRowProps) {
  const t = useT(messages);
  const draft = useDraft();
  const [text, setText] = useState('');
  const online = useSyncExternalStore(subscribeOnline, isOnline);
  const offline = offlineEnabled() && !online;

  function fill() {
    const sentence = text.trim();
    if (!sentence || draft.isPending || offline) return;
    draft.mutate(
      { kind, text: sentence },
      {
        onSuccess: (answer) => {
          onDraft(answer);
          setText('');
        },
      },
    );
  }

  const code = draft.error instanceof ApiError ? draft.error.code : null;
  const error = draft.isError
    ? code === 'llm_limit_reached'
      ? t.draftLimit
      : code === 'llm_off'
        ? t.draftOff
        : t.draftFailed
    : null;

  return (
    <div className="flex flex-col gap-1.5">
      <Field label={t.describeIt}>
        {(control) => (
          <div className="flex items-center gap-2">
            <TextInput
              {...control}
              type="text"
              placeholder={t.describeExample}
              maxLength={500}
              autoComplete="off"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                if (draft.isError) draft.reset();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  fill();
                }
              }}
            />
            <button
              type="button"
              onClick={fill}
              disabled={draft.isPending || offline || text.trim() === ''}
              className={TILE_PILL_CLASS}
            >
              {draft.isPending ? t.reading : t.fillIn}
            </button>
          </div>
        )}
      </Field>
      {error && (
        <p role="alert" className="px-1 text-sm text-ink/72">
          {error}
        </p>
      )}
    </div>
  );
}
