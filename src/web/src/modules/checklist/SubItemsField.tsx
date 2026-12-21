import { MAX_SUB_DEPTH, type SubItemNode } from '@magnetary/shared';
import { useLocale, useT } from '../../lib/i18n';
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  branchesOf,
  moveRow,
  nodesOfRows,
  reorderSiblings,
  rowsOfNodes,
  settleLevels,
  shiftRow,
  type OutlineRow,
} from './outline';
import {
  IndentIcon,
  MoveButtons,
  OutlineTree,
  ROW_BUTTON_CLASS,
  RowGrip,
  useOutlineFocus,
  withTrailingRow,
} from './outlineParts';
import { messages } from './messages';

/** How far in a sub-item can go here: a sub-item, then its own sub-items. */
const MAX_LEVEL = MAX_SUB_DEPTH - 1;

/**
 * An item's sub-items, one box each, with an empty box at the end that adds the next one. A sub-item can have
 * sub-items of its own: Tab (or the indent button) moves a box under the one above it and Shift+Tab (or the outdent
 * button) moves it back out, taking its own sub-items along. Enter moves to the next box and Backspace in an empty one
 * moves it out, then removes it. A box is reordered among its siblings, its own sub-items going along, by dragging its
 * grip, with Alt+Up and Alt+Down, or with its Move up and Move down buttons; the empty box stays last.
 */
export function SubItemsField({
  initial,
  onChange,
  hint,
  error,
  maxLevel = MAX_LEVEL,
}: {
  initial: readonly SubItemNode[];
  onChange: (subItems: SubItemNode[]) => void;
  hint?: string;
  error?: string | null;
  /** How far in a box can go: 0 keeps every box at the outermost level (a sub-item's own sub-items). */
  maxLevel?: number;
}) {
  const t = useT(messages);
  const locale = useLocale();
  const labelId = useId();
  const hintId = useId();
  const errorId = useId();
  const nextKey = useRef(0);
  const newKey = () => nextKey.current++;
  const [rows, setRows] = useState<OutlineRow[]>(() => {
    const start = rowsOfNodes(initial, newKey);
    return [...start, { key: newKey(), text: '', level: 0 }];
  });
  const { field, focusRow, inputRef } = useOutlineFocus();

  /** Keeps one empty box at the end, at the level of the box above it, and reports the sub-items. */
  function update(next: OutlineRow[]) {
    const last = next.at(-1);
    const settled = settleLevels(
      last?.text === '' ? next : [...next, { key: newKey(), text: '', level: last?.level ?? 0 }],
    );
    setRows(settled);
    onChange(nodesOfRows(settled));
  }

  function remove(index: number) {
    const next = rows.filter((_, i) => i !== index);
    update(next);
    focusRow(next[Math.max(0, index - 1)]?.key);
  }

  function shift(index: number, delta: number) {
    const next = shiftRow(rows, index, delta, maxLevel);
    if (next) {
      update(next);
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

  /** A drag passed a sibling: the siblings of the dragged row in their new order, the empty box left out. */
  function reorder(keys: number[]) {
    const trailing = rows.at(-1)!.key;
    const order = keys.filter((key) => key !== trailing);
    if (order.length === 0) return;
    const next = withTrailingRow(rows, reorderSiblings(rows.slice(0, -1), order[0]!, order));
    if (next.map((row) => row.key).join() !== rows.map((row) => row.key).join()) update(next);
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>, index: number) {
    const row = rows[index]!;
    if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      if (move(index, event.key === 'ArrowUp' ? -1 : 1)) event.preventDefault();
    } else if (event.key === 'Tab') {
      // Tab leaves the list as usual when the box can't move.
      if (shift(index, event.shiftKey ? -1 : 1)) event.preventDefault();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (row.text.trim() !== '') focusRow(rows[index + 1]?.key);
      else if (row.level > 0) shift(index, -1);
    } else if (event.key === 'Backspace' && row.text === '' && index > 0) {
      event.preventDefault();
      if (row.level > 0) shift(index, -1);
      else if (index === rows.length - 1) focusRow(rows[index - 1]!.key);
      else remove(index);
    }
  }

  // Names that say where each box is: "Sub-item 2", "Sub-item 1 of sub-item 2".
  const counts: number[] = [];
  const names = rows.map((row, index) => {
    counts.length = row.level + 1;
    counts[row.level] = (counts[row.level] ?? 0) + 1;
    if (index === rows.length - 1 && row.text === '') return row.level > 0 ? t.newNestedSubItem : t.newSubItem;
    return t.subItemName(counts.slice(0, row.level + 1));
  });
  const indexOf = new Map(rows.map((row, index) => [row.key, index]));

  function renderRow(row: OutlineRow, startDrag: (event: PointerEvent) => void) {
    const index = indexOf.get(row.key)!;
    const isNew = index === rows.length - 1 && row.text === '';
    const label = row.text.trim() || names[index]!.toLocaleLowerCase(locale);
    const canIndent = shiftRow(rows, index, 1, maxLevel) !== null;
    const canMoveUp = moved(index, -1) !== null;
    const canMoveDown = moved(index, 1) !== null;
    return (
      <div
        data-row={row.key}
        className={`group flex items-center gap-3 pr-1.5 focus-within:bg-mist/60 ${
          index === 0 ? 'rounded-t-[14px]' : 'border-t border-ink/10'
        } ${index === rows.length - 1 ? 'rounded-b-[14px]' : ''} ${row.level > 0 ? 'pl-9' : 'pl-3.5'}`}
      >
        {isNew ? (
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0 text-teal">
            <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        ) : (
          <RowGrip startDrag={startDrag} />
        )}
        <input
          ref={inputRef(row.key)}
          type="text"
          value={row.text}
          maxLength={200}
          aria-label={names[index]}
          placeholder={isNew ? (row.level > 0 ? t.addNestedSubItem : t.addSubItem) : undefined}
          onChange={(event) => update(rows.map((r, i) => (i === index ? { ...r, text: event.target.value } : r)))}
          onKeyDown={(event) => keyDown(event, index)}
          className="h-11 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink/72"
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
          <button type="button" aria-label={t.remove(label)} onClick={() => remove(index)} className={ROW_BUTTON_CLASS}>
            <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4">
              <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        )}
        {!isNew && (
          <MoveButtons
            label={label}
            canMoveUp={canMoveUp}
            canMoveDown={canMoveDown}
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
          {t.subItems}
        </p>
        {hint && (
          <span id={hintId} className="text-sm text-ink/72">
            {hint}
          </span>
        )}
      </div>
      <OutlineTree
        branches={branchesOf(rows)}
        onReorder={reorder}
        renderRow={renderRow}
        rootProps={{
          'aria-labelledby': labelId,
          'aria-describedby': [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined,
          className: 'mt-1.5 rounded-[14px] border border-teal/55 bg-white',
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
