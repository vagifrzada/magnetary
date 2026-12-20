import { Reorder, useDragControls, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useT } from '../../lib/i18n';
import { messages } from './messages';
import type { OutlineBranch, OutlineRow } from './outline';

/** Where focus goes after a change: a row's box, or one of its Move buttons. */
type FocusTarget = { key: number; move?: -1 | 1 };

/**
 * Focus for an outline editor's rows. A row that moved to another list is a new element, so focus is put back on it
 * after the render, at the end of its text, or on the Move button that goes the same way. Put `field` on the editor's
 * root and `inputRef(row.key)` on each row's input.
 */
export function useOutlineFocus() {
  const [target, setTarget] = useState<FocusTarget | null>(null);
  const inputs = useRef(new Map<number, HTMLInputElement>());
  const field = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (target === null) return;
    setTarget(null);
    const { key, move } = target;
    if (move !== undefined) {
      const buttons = [
        ...(field.current?.querySelectorAll<HTMLButtonElement>(`[data-row="${key}"] [data-move]`) ?? []),
      ];
      const [up, down] = buttons;
      const button = [move === -1 ? up : down, move === -1 ? down : up].find(
        (candidate) => candidate && !candidate.disabled,
      );
      if (button) {
        button.focus();
        return;
      }
    }
    const input = inputs.current.get(key);
    if (!input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, [target]);

  return {
    field,
    focusRow: (key: number | undefined, move?: -1 | 1) => {
      if (key !== undefined) setTarget({ key, move });
    },
    inputRef: (key: number) => (element: HTMLInputElement | null) => {
      if (element) inputs.current.set(key, element);
      else inputs.current.delete(key);
    },
  };
}

/**
 * The rows put back after a move: the empty row at the end of `rows` goes after `moved`, no deeper than the row now
 * above it.
 */
export function withTrailingRow(rows: readonly OutlineRow[], moved: OutlineRow[]): OutlineRow[] {
  const trailing = rows.at(-1)!;
  return [...moved, { ...trailing, level: Math.min(trailing.level, moved.at(-1)?.level ?? 0) }];
}

/** What the outermost list of an `OutlineTree` carries. */
type RootProps = { 'aria-labelledby'?: string; 'aria-describedby'?: string; className?: string };

/**
 * The branches as nested lists, each row with the rows under it, dragged among its siblings by its grip. `renderRow`
 * draws a row and gets the function that starts its drag; `onReorder` gets the siblings of the dragged row in their
 * new order. `rootProps` go on the outermost list.
 */
export function OutlineTree({
  branches,
  onReorder,
  renderRow,
  rootProps,
}: {
  branches: OutlineBranch[];
  onReorder: (keys: number[]) => void;
  renderRow: (row: OutlineRow, startDrag: (event: PointerEvent) => void) => ReactNode;
  rootProps?: RootProps;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  function list(level: OutlineBranch[], props?: RootProps): ReactNode {
    return (
      <Reorder.Group as="ul" axis="y" values={level.map((branch) => branch.row.key)} onReorder={onReorder} {...props}>
        {level.map((branch) => (
          <SortableRow key={branch.row.key} value={branch.row.key} reduceMotion={reduceMotion}>
            {(startDrag) => (
              <>
                {renderRow(branch.row, startDrag)}
                {branch.children.length > 0 && list(branch.children)}
              </>
            )}
          </SortableRow>
        ))}
      </Reorder.Group>
    );
  }
  return list(branches, rootProps);
}

/** One row with the rows under it, dragged by its grip. */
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

/** The grip a mouse or a finger drags the row by; the keyboard uses Alt+Up and Alt+Down or the Move buttons. */
export function RowGrip({ startDrag }: { startDrag: (event: PointerEvent) => void }) {
  const t = useT(messages);
  return (
    <span
      aria-hidden="true"
      title={t.dragToReorder}
      data-grip=""
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        startDrag(event);
      }}
      className="-my-1 grid h-11 w-4 shrink-0 cursor-grab touch-none place-items-center text-ink/72 hover:text-ink active:cursor-grabbing"
    >
      <svg viewBox="0 0 8 14" className="h-3.5 w-2" fill="currentColor">
        {[1.5, 7, 12.5].flatMap((y) => [1.5, 6.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r={1.25} />))}
      </svg>
    </span>
  );
}

/** A row's Move up and Move down buttons, for the keyboard and screen readers: hidden until focus reaches them. */
export function MoveButtons({
  label,
  canMoveUp,
  canMoveDown,
  onMove,
}: {
  label: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** `by` is the way the row moves. */
  onMove: (by: -1 | 1) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 gap-0.5 not-focus-within:sr-only">
      <MoveButton direction="up" disabled={!canMoveUp} onClick={() => onMove(-1)} />
      <MoveButton direction="down" disabled={!canMoveDown} onClick={() => onMove(1)} />
    </div>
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
  'grid size-9 shrink-0 place-items-center rounded-full text-ink/72 opacity-0 outline-offset-[-2px] group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-white hover:text-ink focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-teal';
