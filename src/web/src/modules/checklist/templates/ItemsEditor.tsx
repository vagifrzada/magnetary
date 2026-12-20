import { MAX_SUB_DEPTH, type TemplateItemInput } from '@magnetary/shared';
import { useId, useRef, useState, type ClipboardEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { useT } from '../../../lib/i18n';
import { branchesOf, moveRow, nodesOfRows, reorderSiblings, settleLevels, shiftRow, type OutlineRow } from '../outline';
import {
  IndentIcon,
  MoveButtons,
  OutlineTree,
  ROW_BUTTON_CLASS,
  RowGrip,
  useOutlineFocus,
  withTrailingRow,
} from '../outlineParts';
import { messages } from './messages';

const MAX_ITEM_LENGTH = 200;

type ItemsEditorProps = {
  /** Called with the typed items after every change: trimmed, without blanks, sub-items under their item. */
  onChange: (items: TemplateItemInput[]) => void;
  error?: string | null;
};

/**
 * The items a row list stands for. Spaces around each go and blank rows are no item. A row indented under the row
 * above it is its sub-item, down to MAX_SUB_DEPTH levels under an item. An item without sub-items is sent as its text
 * alone.
 */
export function itemsOf(rows: readonly OutlineRow[]): TemplateItemInput[] {
  return nodesOfRows(rows).map((node) =>
    node.subItems?.length ? { text: node.text, subItems: node.subItems } : node.text,
  );
}

/** How far a pasted line is indented: by its leading spaces (two a level, a tab two spaces), a bullet one more. */
function pastedLevel(line: string): number {
  const lead = /^[ \t]*/.exec(line)![0].replace(/\t/g, '  ').length;
  const bullet = /^\s*[-*•]\s/.test(line);
  if (bullet) return 1 + Math.floor(lead / 2);
  return lead === 0 ? 0 : Math.max(1, Math.floor(lead / 2));
}

/**
 * A template's first items as a list of rows, one box each. The last row is always empty and adds the next item as
 * soon as something is typed in it. Enter moves to the next row, Tab moves a row under the row above it (a sub-item,
 * then a sub-item of a sub-item) and Shift+Tab moves it back out, taking its own sub-items along. Backspace in an
 * empty row moves it out, then removes it, and pasting several lines adds a row per line, indented lines as sub-items.
 * A row is reordered among its siblings, its own sub-items going along, by dragging its grip, with Alt+Up and
 * Alt+Down, or with its Move up and Move down buttons; the empty row stays last.
 */
export function ItemsEditor({ onChange, error }: ItemsEditorProps) {
  const t = useT(messages);
  const labelId = useId();
  const hintId = useId();
  const errorId = useId();
  const nextKey = useRef(1);
  const [rows, setRows] = useState<OutlineRow[]>([{ key: 0, text: '', level: 0 }]);
  const { field, focusRow, inputRef } = useOutlineFocus();

  const newRow = (text = '', level = 0): OutlineRow => ({ key: nextKey.current++, text, level });

  /** Keeps one empty row at the end, keeps every row at most one level under the row above it, and reports the items. */
  function update(next: OutlineRow[]) {
    const settled = settleLevels(
      next.length > 0 && next.at(-1)!.text === '' ? next : [...next, newRow('', next.at(-1)?.level ?? 0)],
    );
    setRows(settled);
    onChange(itemsOf(settled));
  }

  const change = (index: number, patch: Partial<OutlineRow>) =>
    update(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  function remove(index: number) {
    const next = rows.filter((_, i) => i !== index);
    update(next);
    focusRow(next[Math.max(0, index - 1)]?.key);
  }

  function shift(index: number, delta: number): boolean {
    const next = shiftRow(rows, index, delta, MAX_SUB_DEPTH);
    if (next) {
      update(next);
      // A row that moves to another list is a new element, so it gets focus back.
      focusRow(rows[index]!.key);
    }
    return next !== null;
  }

  /** The rows with the row at `index` swapped with its sibling before or after it; null when it has none there. */
  const moved = (index: number, by: -1 | 1) => (index < rows.length - 1 ? moveRow(rows.slice(0, -1), index, by) : null);

  function move(index: number, by: -1 | 1, focus?: -1 | 1) {
    const next = moved(index, by);
    if (!next) return false;
    update(withTrailingRow(rows, next));
    focusRow(rows[index]!.key, focus);
    return true;
  }

  /** A drag passed a sibling: the siblings of the dragged row in their new order, the empty row left out. */
  function reorder(keys: number[]) {
    const trailing = rows.at(-1)!.key;
    const order = keys.filter((key) => key !== trailing);
    if (order.length === 0) return;
    const next = withTrailingRow(rows, reorderSiblings(rows.slice(0, -1), order[0]!, order));
    if (next.map((row) => row.key).join() !== rows.map((row) => row.key).join()) update(next);
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>, index: number) {
    const row = rows[index]!;
    const last = index === rows.length - 1;
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      if (move(index, event.key === 'ArrowUp' ? -1 : 1)) event.preventDefault();
    } else if (event.key === 'Tab') {
      // Tab leaves the list as usual when the row can't move.
      if (shift(index, event.shiftKey ? -1 : 1)) event.preventDefault();
    } else if (event.key === 'Enter') {
      // Enter never sends the form from here: it moves on to the next row, at the same level.
      event.preventDefault();
      if (row.text.trim() === '') {
        // An empty sub-item row moves out a level, as in a notes app.
        if (row.level > 0) shift(index, -1);
        return;
      }
      const following = rows[index + 1];
      if (following && following.text === '') {
        if (following.level !== row.level) change(index + 1, { level: row.level });
        focusRow(following.key);
      } else {
        const added = newRow('', row.level);
        update([...rows.slice(0, index + 1), added, ...rows.slice(index + 1)]);
        focusRow(added.key);
      }
    } else if (event.key === 'Backspace' && row.text === '' && index > 0) {
      event.preventDefault();
      if (row.level > 0) shift(index, -1);
      else if (last) focusRow(rows[index - 1]!.key);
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
    const pasted = lines.map((line) => {
      const text = line
        .trim()
        .replace(/^[-*•]\s*/, '')
        .slice(0, MAX_ITEM_LENGTH);
      return newRow(text, Math.min(MAX_SUB_DEPTH, pastedLevel(line)));
    });
    const kept = current.text.trim() === '' ? [] : [current];
    update([...rows.slice(0, index), ...kept, ...pasted, ...rows.slice(index + 1)]);
    focusRow(pasted.at(-1)!.key);
  }

  // Names that say where each row is: "Item 2", "Sub-item 1 of item 2", "Sub-item 3 of sub-item 1 of item 2".
  const counts: number[] = [];
  const names = rows.map((row, index) => {
    counts.length = row.level + 1;
    counts[row.level] = (counts[row.level] ?? 0) + 1;
    if (index === rows.length - 1 && row.text === '') {
      return row.level === 0 ? t.newItem : row.level === 1 ? t.newSubItem : t.newNestedSubItem;
    }
    return t.rowName(counts.slice(0, row.level + 1));
  });

  const indexOf = new Map(rows.map((row, index) => [row.key, index]));

  function renderRow(row: OutlineRow, startDrag: (event: PointerEvent) => void) {
    const index = indexOf.get(row.key)!;
    const isNew = index === rows.length - 1 && row.text === '';
    const name = names[index]!;
    const label = row.text.trim() || t.thisRow;
    const canIndent = shiftRow(rows, index, 1, MAX_SUB_DEPTH) !== null;
    return (
      <div
        data-row={row.key}
        className={`group flex items-center gap-3 pr-1.5 focus-within:bg-mist/60 ${
          index === 0 ? 'rounded-t-[14px]' : 'border-t border-ink/10'
        } ${index === rows.length - 1 ? 'rounded-b-[14px]' : ''} ${
          row.level === 0 ? 'pl-3.5' : row.level === 1 ? 'pl-10' : 'pl-16'
        }`}
      >
        {isNew ? (
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5 shrink-0 text-teal">
            <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        ) : (
          <RowGrip startDrag={startDrag} />
        )}
        <input
          ref={inputRef(row.key)}
          type="text"
          value={row.text}
          maxLength={MAX_ITEM_LENGTH}
          aria-label={name}
          aria-invalid={error ? true : undefined}
          placeholder={
            isNew ? (index === 0 ? t.addFirstItem : row.level > 0 ? t.addSubItem : t.addAnotherItem) : undefined
          }
          onChange={(event) => change(index, { text: event.target.value })}
          onKeyDown={(event) => keyDown(event, index)}
          onPaste={(event) => paste(event, index)}
          className="h-12 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink/72"
        />
        {canIndent && (
          <button
            type="button"
            aria-label={t.indent(label)}
            title={t.indentTitle}
            onClick={() => shift(index, 1)}
            className={ROW_BUTTON_CLASS}
          >
            <IndentIcon out={false} />
          </button>
        )}
        {row.level > 0 && (
          <button
            type="button"
            aria-label={t.outdent(label)}
            title={t.outdentTitle}
            onClick={() => shift(index, -1)}
            className={ROW_BUTTON_CLASS}
          >
            <IndentIcon out />
          </button>
        )}
        {!isNew && (
          <button
            type="button"
            aria-label={t.remove(row.text.trim() || name.toLowerCase())}
            onClick={() => remove(index)}
            className={ROW_BUTTON_CLASS}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4">
              <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        )}
        {!isNew && (
          <MoveButtons
            label={label}
            canMoveUp={moved(index, -1) !== null}
            canMoveDown={moved(index, 1) !== null}
            onMove={(by) => move(index, by, by)}
          />
        )}
      </div>
    );
  }

  return (
    <div ref={field}>
      <div className="flex items-baseline justify-between gap-3">
        <p id={labelId} className="text-sm font-medium text-ink">
          {t.itemsLabel}
        </p>
        <span id={hintId} className="text-sm text-ink/72">
          {t.itemsHint}
        </span>
      </div>
      <OutlineTree
        branches={branchesOf(rows)}
        onReorder={reorder}
        renderRow={renderRow}
        rootProps={{
          'aria-labelledby': labelId,
          'aria-describedby': [hintId, error ? errorId : null].filter(Boolean).join(' '),
          className: `mt-1.5 rounded-[14px] border bg-white ${error ? 'border-pomegranate' : 'border-teal/55'}`,
        }}
      />
      {error && (
        <p id={errorId} className="mt-1.5 text-sm text-pomegranate">
          {error}
        </p>
      )}
    </div>
  );
}
