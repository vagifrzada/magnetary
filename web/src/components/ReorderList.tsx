import { AnimatePresence, Reorder, useDragControls, useReducedMotion } from 'motion/react';
import { useRef, useState, type ReactNode } from 'react';

export type ReorderListProps<T> = {
  items: readonly T[];
  idOf(item: T): string;
  /** Names the row's Move up / Move down group. */
  labelOf(item: T): string;
  /** Saves a new order. The list shows it at once and until this and every other save has settled; the caller reports a failure. */
  onReorder(ids: string[]): Promise<unknown>;
  /** The row's content; the drag handle sits after it, and the row's own trailing button must be 44 px wide. */
  renderRow(item: T): ReactNode;
};

/** A list whose rows can be dragged by their handle or moved with the Move up and Move down buttons. */
export function ReorderList<T>({ items, idOf, labelOf, onReorder, renderRow }: ReorderListProps<T>) {
  const reduceMotion = useReducedMotion();
  // The order while it is being changed, until the save has settled.
  const [pending, setPending] = useState<string[] | null>(null);
  // Saves that have not settled. The order stays shown until the last one has, so an earlier answer cannot undo a later move.
  const saving = useRef(0);

  const byId = new Map(items.map((item) => [idOf(item), item]));
  const shown = pending
    ? [...pending.flatMap((id) => byId.get(id) ?? []), ...items.filter((item) => !pending.includes(idOf(item)))]
    : [...items];
  const ids = shown.map(idOf);

  function save(next: string[]) {
    if (next.join() === items.map(idOf).join()) {
      setPending(null);
      return;
    }
    setPending(next);
    saving.current += 1;
    // A failure is the caller's to report. The list goes back to what `items` says once the last save has settled; the caller puts `items` right.
    void onReorder(next)
      .catch(() => undefined)
      .finally(() => {
        saving.current -= 1;
        if (saving.current === 0) setPending(null);
      });
  }

  function move(index: number, by: -1 | 1) {
    const next = [...ids];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    save(next);
  }

  if (shown.length === 0) return null;
  if (shown.length === 1) {
    return (
      <ul>
        <li>{renderRow(shown[0])}</li>
      </ul>
    );
  }

  return (
    <Reorder.Group as="ul" axis="y" values={ids} onReorder={setPending}>
      <AnimatePresence initial={false}>
        {shown.map((item, index) => (
          <ReorderRow
            key={idOf(item)}
            id={idOf(item)}
            label={labelOf(item)}
            canMoveUp={index > 0}
            canMoveDown={index < shown.length - 1}
            onMove={(by) => move(index, by)}
            onDrop={() => pending && save(pending)}
            reduceMotion={reduceMotion ?? false}
          >
            {renderRow(item)}
          </ReorderRow>
        ))}
      </AnimatePresence>
    </Reorder.Group>
  );
}

type ReorderRowProps = {
  id: string;
  label: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMove: (by: -1 | 1) => void;
  onDrop: () => void;
  reduceMotion: boolean;
  children: ReactNode;
};

function ReorderRow({ id, label, canMoveUp, canMoveDown, onMove, onDrop, reduceMotion, children }: ReorderRowProps) {
  const controls = useDragControls();

  return (
    <Reorder.Item
      as="li"
      value={id}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDrop}
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      whileDrag={reduceMotion ? undefined : { scale: 1.02, backgroundColor: '#FFFFFF' }}
      transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
      className="relative flex items-center rounded-xl"
    >
      <div className="min-w-0 flex-1">{children}</div>
      {/*
        The Move buttons are for the keyboard and screen readers; a finger or a mouse drags the handle.
        Until focus reaches them they are visually hidden but still read, and nothing invisible sits
        over the row, so a VoiceOver double tap on them cannot land on the checkbox underneath. Shown,
        they sit left of the row's own 44 px button and the drag handle (44 px), not over them, level with the
        row's first 44 px line so a tall row's second line (a goal's progress) is not covered.
      */}
      <div
        role="group"
        aria-label={label}
        className="absolute top-5.5 right-[5.75rem] flex -translate-y-1/2 gap-1 rounded-full bg-white p-0.5 ring-1 ring-ink/10 not-focus-within:sr-only"
      >
        <MoveButton label="Move up" direction="up" disabled={!canMoveUp} onClick={() => onMove(-1)} />
        <MoveButton label="Move down" direction="down" disabled={!canMoveDown} onClick={() => onMove(1)} />
      </div>
      <span
        aria-hidden="true"
        onPointerDown={(event) => controls.start(event)}
        className="grid size-11 shrink-0 cursor-grab touch-none place-items-center text-teal/60 active:cursor-grabbing"
      >
        <svg viewBox="0 0 20 20" className="size-5" fill="currentColor">
          {[5, 10, 15].map((y) => (
            <g key={y}>
              <circle cx={7.5} cy={y} r={1.4} />
              <circle cx={12.5} cy={y} r={1.4} />
            </g>
          ))}
        </svg>
      </span>
    </Reorder.Item>
  );
}

function MoveButton({
  label,
  direction,
  disabled,
  onClick,
}: {
  label: string;
  direction: 'up' | 'down';
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-full text-teal outline-offset-1 focus-visible:outline-2 focus-visible:outline-teal enabled:active:bg-teal/10 disabled:text-teal/30"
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
