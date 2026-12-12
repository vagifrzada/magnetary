import { MAX_SUB_ITEMS } from '@magnetary/shared';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

type SubRow = { key: number; text: string };

/**
 * An item's sub-items, one box each, with an empty box at the end that adds the next one. Enter moves to the next
 * box and Backspace in an empty one removes it.
 */
export function SubItemsField({
  initial,
  onChange,
  hint,
  error,
}: {
  initial: readonly string[];
  onChange: (subItems: string[]) => void;
  hint?: string;
  error?: string | null;
}) {
  const labelId = useId();
  const hintId = useId();
  const errorId = useId();
  const nextKey = useRef(initial.length + 1);
  const [rows, setRows] = useState<SubRow[]>(() => [
    ...initial.map((text, key) => ({ key, text })),
    { key: initial.length, text: '' },
  ]);
  const [focusKey, setFocusKey] = useState<number | null>(null);
  const inputs = useRef(new Map<number, HTMLInputElement>());

  useEffect(() => {
    if (focusKey === null) return;
    inputs.current.get(focusKey)?.focus();
    setFocusKey(null);
  }, [focusKey]);

  function update(next: SubRow[]) {
    const full = next.filter((row) => row.text !== '').length >= MAX_SUB_ITEMS;
    const settled = next.at(-1)?.text === '' || full ? next : [...next, { key: nextKey.current++, text: '' }];
    setRows(settled);
    onChange(settled.map((row) => row.text.trim()).filter((text) => text !== ''));
  }

  function remove(index: number) {
    const next = rows.filter((_, i) => i !== index);
    update(next);
    setFocusKey(next[Math.max(0, index - 1)]?.key ?? null);
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>, index: number) {
    const row = rows[index]!;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (row.text.trim() !== '') setFocusKey(rows[index + 1]?.key ?? null);
    } else if (event.key === 'Backspace' && row.text === '' && index > 0) {
      event.preventDefault();
      if (index === rows.length - 1) setFocusKey(rows[index - 1]!.key);
      else remove(index);
    }
  }

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p id={labelId} className="text-sm font-medium text-ink">
          Sub-items
        </p>
        {hint && (
          <span id={hintId} className="text-sm text-ink/72">
            {hint}
          </span>
        )}
      </div>
      <ul
        aria-labelledby={labelId}
        aria-describedby={[hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined}
        className="mt-1.5 divide-y divide-ink/10 rounded-[14px] border border-teal/55 bg-white"
      >
        {rows.map((row, index) => {
          const isNew = index === rows.length - 1 && row.text === '';
          return (
            <li
              key={row.key}
              className="group flex items-center gap-3 pr-1.5 pl-3.5 first:rounded-t-[14px] last:rounded-b-[14px] focus-within:bg-mist/60"
            >
              {isNew ? (
                <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0 text-teal">
                  <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              ) : (
                <span aria-hidden="true" className="size-4 shrink-0 rounded-full border-2 border-ink/25" />
              )}
              <input
                ref={(element) => {
                  if (element) inputs.current.set(row.key, element);
                  else inputs.current.delete(row.key);
                }}
                type="text"
                value={row.text}
                maxLength={200}
                aria-label={isNew ? 'New sub-item' : `Sub-item ${index + 1}`}
                placeholder={isNew ? 'Add a sub-item' : undefined}
                onChange={(event) => update(rows.map((r, i) => (i === index ? { ...r, text: event.target.value } : r)))}
                onKeyDown={(event) => keyDown(event, index)}
                className="h-11 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink/55"
              />
              {!isNew && (
                <button
                  type="button"
                  aria-label={`Remove ${row.text.trim() || `sub-item ${index + 1}`}`}
                  onClick={() => remove(index)}
                  className="grid size-9 shrink-0 place-items-center rounded-full text-ink/55 opacity-0 outline-offset-[-2px] group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-white hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-teal"
                >
                  <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4">
                    <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p id={errorId} className="mt-1.5 text-sm text-pomegranate">
          {error}
        </p>
      )}
    </div>
  );
}
