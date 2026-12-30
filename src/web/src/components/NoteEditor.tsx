import { NOTE_MAX_LENGTH } from '@magnetary/shared';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useT } from '../lib/i18n';
import { Markdown } from './Markdown';
import { messages } from './messages';

export const NOTE_SAVE_DELAY_MS = 600;

export type NoteEditorProps = {
  /** The stored note. A newer one (saved on another device) shows at once, unless something typed here still waits to be
   * saved. Key the editor by the day or month. */
  saved: string;
  /** Called with the body once typing has paused for NOTE_SAVE_DELAY_MS, and on unmount while a save waits. When the
   * page is hidden or left it also gets `{ keepalive: true }`: the request has to outlive the page. The latest
   * callback is used, so an inline function is fine. */
  onSave(body: string, options?: NoteSaveOptions): void;
  /** The textarea's accessible name. */
  label?: string;
  placeholder?: string;
  /** Shown on the left of the Write and Preview tabs, such as the note's heading. */
  heading?: ReactNode;
};

export type NoteSaveOptions = { keepalive: boolean };

const TABS = ['Write', 'Preview'] as const;

type Tab = (typeof TABS)[number];

/** A note as markdown: Write is a textarea that saves once typing pauses, Preview shows the note rendered. */
export function NoteEditor({ saved, onSave, label, placeholder, heading }: NoteEditorProps): ReactNode {
  const t = useT(messages);
  const [body, setBody] = useState(saved);
  const [tab, setTab] = useState<Tab>(saved === '' ? 'Write' : 'Preview');
  const baseId = useId();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const unsaved = useRef<string | null>(null);
  const latestOnSave = useRef(onSave);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // Set when the owner clicks Write while Preview is showing, so the field takes focus once it is on the page.
  const focusField = useRef(false);

  useEffect(() => {
    latestOnSave.current = onSave;
  });

  useEffect(() => {
    if (unsaved.current === null) setBody(saved);
  }, [saved]);

  // Leaving with a save waiting sends it.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (unsaved.current !== null) latestOnSave.current(unsaved.current);
    },
    [],
  );

  function save(options?: NoteSaveOptions) {
    clearTimeout(timer.current);
    if (unsaved.current === null) return;
    if (options === undefined) latestOnSave.current(unsaved.current);
    else latestOnSave.current(unsaved.current, options);
    unsaved.current = null;
  }

  // A phone may drop the page to the background or close it without running the cleanup above, so a waiting save is
  // sent as soon as the page is hidden or left, with keepalive so the browser doesn't cancel it with the page.
  useEffect(() => {
    const flush = () => save({ keepalive: true });
    const flushWhenHidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', flushWhenHidden);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', flushWhenHidden);
      window.removeEventListener('pagehide', flush);
    };
  }, []);

  function change(value: string) {
    setBody(value);
    unsaved.current = value;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save(), NOTE_SAVE_DELAY_MS);
  }

  function select(index: number, byClick = false) {
    const next = TABS[index]!;
    tabRefs.current[index]?.focus();
    focusField.current = byClick && next === 'Write' && tab !== 'Write';
    setTab(next);
  }

  // Arrow keys, Home and End move between the tabs; only the selected one is in the tab order.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = TABS.indexOf(tab);
    const last = TABS.length - 1;
    const target = {
      ArrowRight: current === last ? 0 : current + 1,
      ArrowLeft: current === 0 ? last : current - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    select(target);
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        {heading ?? <span />}
        <div
          role="tablist"
          aria-label={t.writeOrPreview}
          onKeyDown={onKeyDown}
          className="inline-flex gap-1 rounded-full bg-mist p-1"
        >
          {TABS.map((name, index) => {
            const active = name === tab;
            return (
              <button
                key={name}
                ref={(element) => {
                  tabRefs.current[index] = element;
                }}
                type="button"
                role="tab"
                id={`${baseId}-${name}`}
                aria-selected={active}
                aria-controls={active ? `${baseId}-panel` : undefined}
                tabIndex={active ? 0 : -1}
                onClick={() => select(index, true)}
                className={`min-h-9 rounded-full px-4 text-sm font-semibold outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-teal ${
                  active ? 'bg-ink text-white' : 'text-ink/72 hover:text-ink'
                }`}
              >
                {name === 'Write' ? t.write : t.preview}
              </button>
            );
          })}
        </div>
      </div>
      <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-${tab}`} className="mt-3">
        {tab === 'Write' ? (
          <textarea
            ref={(element) => {
              if (element !== null && focusField.current) {
                focusField.current = false;
                element.focus();
              }
            }}
            aria-label={label ?? t.note}
            value={body}
            onChange={(event) => change(event.target.value)}
            placeholder={placeholder ?? t.notePlaceholder}
            maxLength={NOTE_MAX_LENGTH}
            rows={6}
            className="block min-h-40 w-full resize-none rounded-2xl border border-ink/15 bg-white px-4 py-3 text-base leading-relaxed text-ink field-sizing-content placeholder:text-ink/72 focus:border-teal focus:outline-2 focus:-outline-offset-2 focus:outline-teal"
          />
        ) : (
          <div className="min-h-40 px-4 py-3">
            {body === '' ? <p className="text-base text-ink/72">{t.nothingToPreview}</p> : <Markdown source={body} />}
          </div>
        )}
      </div>
    </div>
  );
}
