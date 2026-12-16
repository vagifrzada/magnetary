import { MAX_SUB_DEPTH, type SubItemNode } from '@magnetary/shared';
import { Reorder, useDragControls, useReducedMotion } from 'motion/react';
import { useLocale, useT } from '../../lib/i18n';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import {
  branchesOf,
  moveRow,
  nodesOfRows,
  reorderSiblings,
  rowsOfNodes,
  settleLevels,
  shiftRow,
  type OutlineBranch,
  type OutlineRow,
} from './outline';
import { messages } from './messages';

/** How far in a sub-item can go here: a sub-item, then its own sub-items. */
const MAX_LEVEL = MAX_SUB_DEPTH - 1;

/** Where focus goes after a change: a row's box, or one of its Move buttons. */
type FocusTarget = { key: number; move?: -1 | 1 };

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
}: {
  initial: readonly SubItemNode[];
  onChange: (subItems: SubItemNode[]) => void;
  hint?: string;
  error?: string | null;
}) {
  const t = useT(messages);
  const locale = useLocale();
  const labelId = useId();
  const hintId = useId();
  const errorId = useId();
  const reduceMotion = useReducedMotion() ?? false;
  const nextKey = useRef(0);
  const newKey = () => nextKey.current++;
  const [rows, setRows] = useState<OutlineRow[]>(() => {
    const start = rowsOfNodes(initial, newKey);
    return [...start, { key: newKey(), text: '', level: 0 }];
  });
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const inputs = useRef(new Map<number, HTMLInputElement>());
  const field = useRef<HTMLDivElement>(null);

  // A box that moved to another list is a new element, so focus is put back on it here, at the end of its text.
  useEffect(() => {
    if (focusTarget === null) return;
    setFocusTarget(null);
    const { key, move } = focusTarget;
    if (move !== undefined) {
      const buttons = [
        ...(field.current?.querySelectorAll<HTMLButtonElement>(`[data-row="${key}"] [data-move]`) ?? []),
      ];
      const [up, down] = buttons;
      const target = [move === -1 ? up : down, move === -1 ? down : up].find((button) => button && !button.disabled);
      if (target) {
        target.focus();
        return;
      }
    }
    const input = inputs.current.get(key);
    if (!input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, [focusTarget]);

  const focusRow = (key: number | undefined, move?: -1 | 1) => {
    if (key !== undefined) setFocusTarget({ key, move });
  };

  /** Keeps one empty box at the end, at the level of the box above it, and reports the sub-items. */
  function update(next: OutlineRow[]) {
    const last = next.at(-1);
    const settled = settleLevels(
      last?.text === '' ? next : [...next, { key: newKey(), text: '', level: last?.level ?? 0 }],
    );
    setRows(settled);
    onChange(nodesOfRows(settled));
  }

  /** The rows with the empty box at the end put back after `moved`, no deeper than the row now above it. */
  function withTrailing(moved: OutlineRow[]): OutlineRow[] {
    const trailing = rows.at(-1)!;
    const level = Math.min(trailing.level, moved.at(-1)?.level ?? 0);
    return [...moved, { ...trailing, level }];
  }

  function remove(index: number) {
    const next = rows.filter((_, i) => i !== index);
    update(next);
    focusRow(next[Math.max(0, index - 1)]?.key);
  }

  function shift(index: number, delta: number) {
    const next = shiftRow(rows, index, delta, MAX_LEVEL);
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
    update(withTrailing(next));
    focusRow(rows[index]!.key, focus);
    return true;
  }

  /** A drag passed a sibling: the siblings of the dragged row in their new order, the empty box left out. */
  function reorder(keys: number[]) {
    const trailing = rows.at(-1)!.key;
    const order = keys.filter((key) => key !== trailing);
    if (order.length === 0) return;
    const next = withTrailing(reorderSiblings(rows.slice(0, -1), order[0]!, order));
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
    const canIndent = shiftRow(rows, index, 1, MAX_LEVEL) !== null;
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
          // The grip a mouse or a finger drags the row by; the keyboard uses Alt+Up and Alt+Down or the Move buttons.
          <span
            aria-hidden="true"
            title={t.dragToReorder}
            data-grip=""
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              startDrag(event);
            }}
            className="-my-1 grid h-11 w-4 shrink-0 cursor-grab touch-none place-items-center text-ink/40 hover:text-ink/72 active:cursor-grabbing"
          >
            <GripIcon />
          </span>
        )}
        <input
          ref={(element) => {
            if (element) inputs.current.set(row.key, element);
            else inputs.current.delete(row.key);
          }}
          type="text"
          value={row.text}
          maxLength={200}
          aria-label={names[index]}
          placeholder={isNew ? (row.level > 0 ? t.addNestedSubItem : t.addSubItem) : undefined}
          onChange={(event) => update(rows.map((r, i) => (i === index ? { ...r, text: event.target.value } : r)))}
          onKeyDown={(event) => keyDown(event, index)}
          className="h-11 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink/55"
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
          // For the keyboard and screen readers; hidden until focus reaches them, as in every reorderable list.
          <div role="group" aria-label={label} className="flex shrink-0 gap-0.5 not-focus-within:sr-only">
            <MoveButton direction="up" disabled={!canMoveUp} onClick={() => move(index, -1, -1)} />
            <MoveButton direction="down" disabled={!canMoveDown} onClick={() => move(index, 1, 1)} />
          </div>
        )}
      </div>
    );
  }

  function renderList(branches: OutlineBranch[], top: boolean): ReactNode {
    return (
      <Reorder.Group
        as="ul"
        axis="y"
        values={branches.map((branch) => branch.row.key)}
        onReorder={reorder}
        {...(top
          ? {
              'aria-labelledby': labelId,
              'aria-describedby': [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined,
              className: 'mt-1.5 rounded-[14px] border border-teal/55 bg-white',
            }
          : {})}
      >
        {branches.map((branch) => (
          <SortableRow key={branch.row.key} value={branch.row.key} reduceMotion={reduceMotion}>
            {(startDrag) => (
              <>
                {renderRow(branch.row, startDrag)}
                {branch.children.length > 0 && renderList(branch.children, false)}
              </>
            )}
          </SortableRow>
        ))}
      </Reorder.Group>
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
      {renderList(branchesOf(rows), true)}
      {error && (
        <p id={errorId} className="mt-1.5 text-sm text-pomegranate">
          {error}
        </p>
      )}
    </div>
  );
}

/** One row of the field with the rows under it, dragged by its grip. */
function SortableRow({
  value,
  reduceMotion,
  children,
}: {
  value: number;
  reduceMotion: boolean;
  children: (startDrag: (event: PointerEvent) => void) => ReactNode;
}) {
  const controls = useDragControls();
  const [dragging, setDragging] = useState(false);
  return (
    <Reorder.Item
      as="li"
      value={value}
      dragListener={false}
      dragControls={controls}
      onDragStart={() => setDragging(true)}
      onDragEnd={() => setDragging(false)}
      whileDrag={reduceMotion ? undefined : { scale: 1.02, backgroundColor: 'var(--color-white)' }}
      transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
      className={`relative ${dragging ? 'z-10 rounded-[14px] shadow-[0_8px_24px_rgba(20,30,40,0.14)]' : ''}`}
    >
      {children((event) => controls.start(event))}
    </Reorder.Item>
  );
}

function MoveButton({
  direction,
  disabled,
  onClick,
}: {
  direction: 'up' | 'down';
  disabled: boolean;
  onClick: () => void;
}) {
  const t = useT(messages);
  return (
    <button
      type="button"
      aria-label={direction === 'up' ? t.moveUp : t.moveDown}
      data-move={direction}
      disabled={disabled}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-full text-teal outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal enabled:hover:bg-white disabled:text-teal/30"
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4">
        <path
          d={direction === 'up' ? 'M5 12.5l5-5 5 5' : 'M5 7.5l5 5 5-5'}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.25}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/** Six dots: the row can be picked up. */
function GripIcon() {
  return (
    <svg viewBox="0 0 8 14" className="h-3.5 w-2" fill="currentColor">
      {[1.5, 7, 12.5].flatMap((y) => [1.5, 6.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r={1.25} />))}
    </svg>
  );
}

/** An arrow into a margin line, or out of it. */
export function IndentIcon({ out }: { out: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4">
      <path
        d={out ? 'M12 6l-4 4 4 4M8 10h8M4 4v12' : 'M8 6l4 4-4 4M12 10H4M16 4v12'}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export const ROW_BUTTON_CLASS =
  'grid size-9 shrink-0 place-items-center rounded-full text-ink/55 opacity-0 outline-offset-[-2px] group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-white hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-teal';
