import { MAX_SUB_ITEMS, type TemplateItemInput } from '@magnetary/shared';
import { useEffect, useId, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';

const MAX_ITEM_LENGTH = 200;

type Row = { key: number; text: string; sub: boolean };

type ItemsEditorProps = {
  /** Called with the typed items after every change: trimmed, without blanks, sub-items under their item. */
  onChange: (items: TemplateItemInput[]) => void;
  error?: string | null;
};

/**
 * The items a row list stands for. Spaces around each go and blank rows are no item. A sub-item row belongs to the
 * item above it; one with no item above it is an item itself. An item without sub-items is sent as its text alone.
 */
export function itemsOf(rows: readonly Row[]): TemplateItemInput[] {
  const items: { text: string; subItems: string[] }[] = [];
  for (const row of rows) {
    const text = row.text.trim();
    if (text === '') continue;
    const parent = items.at(-1);
    if (row.sub && parent && parent.subItems.length < MAX_SUB_ITEMS) parent.subItems.push(text);
    else items.push({ text, subItems: [] });
  }
  return items.map((item) => (item.subItems.length === 0 ? item.text : item));
}

/**
 * A template's first items as a list of rows, one box each. The last row is always empty and adds the next item as
 * soon as something is typed in it. Enter moves to the next row, Tab makes a row a sub-item of the item above it and
 * Shift+Tab makes it an item again, Backspace in an empty row removes it, and pasting several lines adds a row per line.
 */
export function ItemsEditor({ onChange, error }: ItemsEditorProps) {
  const labelId = useId();
  const hintId = useId();
  const errorId = useId();
  const nextKey = useRef(1);
  const [rows, setRows] = useState<Row[]>([{ key: 0, text: '', sub: false }]);
  const [focusKey, setFocusKey] = useState<number | null>(null);
  const inputs = useRef(new Map<number, HTMLInputElement>());

  useEffect(() => {
    if (focusKey === null) return;
    inputs.current.get(focusKey)?.focus();
    setFocusKey(null);
  }, [focusKey]);

  const newRow = (text = '', sub = false): Row => ({ key: nextKey.current++, text, sub });

  /** Keeps one empty row at the end, keeps the first row an item, and reports the items. */
  function update(next: Row[]) {
    let settled = next.length > 0 && next.at(-1)!.text === '' ? next : [...next, newRow('', next.at(-1)?.sub ?? false)];
    if (settled[0]!.sub) settled = [{ ...settled[0]!, sub: false }, ...settled.slice(1)];
    setRows(settled);
    onChange(itemsOf(settled));
  }

  const change = (index: number, patch: Partial<Row>) =>
    update(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  function remove(index: number) {
    const next = rows.filter((_, i) => i !== index);
    update(next);
    setFocusKey(next[Math.max(0, index - 1)]?.key ?? null);
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>, index: number) {
    const row = rows[index]!;
    const last = index === rows.length - 1;
    if (event.key === 'Tab' && !event.shiftKey && !row.sub && index > 0) {
      event.preventDefault();
      change(index, { sub: true });
    } else if (event.key === 'Tab' && event.shiftKey && row.sub) {
      event.preventDefault();
      change(index, { sub: false });
    } else if (event.key === 'Enter') {
      // Enter never sends the form from here: it moves on to the next row, at the same level.
      event.preventDefault();
      if (row.text.trim() === '') {
        // An empty sub-item row becomes an item row, as in a notes app.
        if (row.sub) change(index, { sub: false });
        return;
      }
      const following = rows[index + 1];
      if (following && following.text === '') {
        if (following.sub !== row.sub) change(index + 1, { sub: row.sub });
        setFocusKey(following.key);
      } else {
        const added = newRow('', row.sub);
        update([...rows.slice(0, index + 1), added, ...rows.slice(index + 1)]);
        setFocusKey(added.key);
      }
    } else if (event.key === 'Backspace' && row.text === '' && index > 0) {
      event.preventDefault();
      if (row.sub) change(index, { sub: false });
      else if (last) setFocusKey(rows[index - 1]!.key);
      else remove(index);
    }
  }

  function paste(event: ClipboardEvent<HTMLInputElement>, index: number) {
    const lines = event.clipboardData
      .getData('text')
      .split(/\r?\n/)
      .filter((line) => line.trim() !== '');
    if (lines.length < 2) return;
    event.preventDefault();
    const current = rows[index]!;
    // An indented line, or one starting with a dash or a bullet, is a sub-item.
    const pasted = lines.map((line) => {
      const sub = /^(\s+|\s*[-*•]\s)/.test(line);
      const text = line
        .trim()
        .replace(/^[-*•]\s*/, '')
        .slice(0, MAX_ITEM_LENGTH);
      return newRow(text, sub);
    });
    const kept = current.text.trim() === '' ? [] : [current];
    update([...rows.slice(0, index), ...kept, ...pasted, ...rows.slice(index + 1)]);
    setFocusKey(pasted.at(-1)!.key);
  }

  let itemNumber = 0;
  let subNumber = 0;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p id={labelId} className="text-sm font-medium text-ink">
          Items
        </p>
        <span id={hintId} className="text-sm text-ink/72">
          Enter adds the next one, Tab makes a sub-item.
        </span>
      </div>
      <ul
        aria-labelledby={labelId}
        aria-describedby={[hintId, error ? errorId : null].filter(Boolean).join(' ')}
        className={`mt-1.5 divide-y divide-ink/10 rounded-[14px] border bg-white ${
          error ? 'border-pomegranate' : 'border-teal/55'
        }`}
      >
        {rows.map((row, index) => {
          const isNew = index === rows.length - 1 && row.text === '';
          if (row.sub) subNumber += 1;
          else {
            itemNumber += 1;
            subNumber = 0;
          }
          const name = isNew
            ? row.sub
              ? 'New sub-item'
              : 'New item'
            : row.sub
              ? `Sub-item ${subNumber} of item ${itemNumber}`
              : `Item ${itemNumber}`;
          return (
            <li
              key={row.key}
              className={`group flex items-center gap-3 pr-1.5 first:rounded-t-[14px] last:rounded-b-[14px] focus-within:bg-mist/60 ${
                row.sub ? 'pl-10' : 'pl-3.5'
              }`}
            >
              {isNew ? (
                <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5 shrink-0 text-teal">
                  <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              ) : (
                <span
                  aria-hidden="true"
                  className={`shrink-0 rounded-full border-2 border-ink/25 ${row.sub ? 'size-4' : 'size-5'}`}
                />
              )}
              <input
                ref={(element) => {
                  if (element) inputs.current.set(row.key, element);
                  else inputs.current.delete(row.key);
                }}
                type="text"
                value={row.text}
                maxLength={MAX_ITEM_LENGTH}
                aria-label={name}
                aria-invalid={error ? true : undefined}
                placeholder={
                  isNew
                    ? index === 0
                      ? 'Add the first item'
                      : row.sub
                        ? 'Add a sub-item'
                        : 'Add another item'
                    : undefined
                }
                onChange={(event) => change(index, { text: event.target.value })}
                onKeyDown={(event) => keyDown(event, index)}
                onPaste={(event) => paste(event, index)}
                className="h-12 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink/55"
              />
              {index > 0 && (
                <button
                  type="button"
                  aria-label={
                    row.sub
                      ? `Make ${row.text.trim() || 'this row'} an item`
                      : `Make ${row.text.trim() || 'this row'} a sub-item`
                  }
                  title={row.sub ? 'Make it an item (Shift+Tab)' : 'Make it a sub-item (Tab)'}
                  onClick={() => change(index, { sub: !row.sub })}
                  className={ROW_BUTTON_CLASS}
                >
                  <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4">
                    <path
                      d={row.sub ? 'M12 6l-4 4 4 4M8 10h8M4 4v12' : 'M8 6l4 4-4 4M12 10H4M16 4v12'}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              )}
              {!isNew && (
                <button
                  type="button"
                  aria-label={`Remove ${row.text.trim() || name.toLowerCase()}`}
                  onClick={() => remove(index)}
                  className={ROW_BUTTON_CLASS}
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

const ROW_BUTTON_CLASS =
  'grid size-9 shrink-0 place-items-center rounded-full text-ink/55 opacity-0 outline-offset-[-2px] group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-white hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-teal';
