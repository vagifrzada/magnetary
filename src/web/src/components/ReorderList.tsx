import { AnimatePresence, LayoutGroup, Reorder, useDragControls, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useT } from '../lib/i18n';
import { messages } from './messages';

/** How long a finger has to rest on a row before it lifts; moving sooner is a scroll. */
const HOLD_MS = 250;
/** How far a mouse moves with its button down before it drags. */
const MOUSE_SLOP_PX = 5;
/** How far a finger, which is never quite still, may wander during the hold. */
const HOLD_SLOP_PX = 10;
/** Every trailing button of a row is this wide. */
const BUTTON_PX = 44;

export type ReorderListProps<T> = {
  items: readonly T[];
  idOf(item: T): string;
  /** Names the row's Move up / Move down group. */
  labelOf(item: T): string;
  /** Saves a new order. The list shows it at once and until this and every other save has settled; the caller reports a failure. */
  onReorder(ids: string[]): Promise<unknown>;
  /** The row's content. A press held on it lifts the row to drag; its trailing buttons must be 44 px wide each. */
  renderRow(item: T): ReactNode;
  /** How many 44 px buttons end each row, so the Move buttons sit left of them. Default 1. */
  trailingButtons?: number;
  /** Names the list for a screen reader. */
  label?: string;
  /** Added to the list's own `ul`. */
  className?: string;
};

/** A list whose rows are dragged after a press held on them, or moved with the Move up and Move down buttons. */
export function ReorderList<T>({
  items,
  idOf,
  labelOf,
  onReorder,
  renderRow,
  trailingButtons = 1,
  label,
  className,
}: ReorderListProps<T>) {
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
      <ul aria-label={label} className={className}>
        <li>{renderRow(shown[0])}</li>
      </ul>
    );
  }

  // One layout group for a list and the lists inside its rows (a nested group joins its parent's): when a row inside
  // finishes leaving, every row is measured again. Without it the rows after a to-do whose sub-items changed kept the
  // offset they were measured with while the leaving sub-item still took up room, and overlapped what came after.
  return (
    <LayoutGroup>
      <Reorder.Group as="ul" axis="y" values={ids} onReorder={setPending} aria-label={label} className={className}>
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
              trailingButtons={trailingButtons}
            >
              {renderRow(item)}
            </ReorderRow>
          ))}
        </AnimatePresence>
      </Reorder.Group>
    </LayoutGroup>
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
  trailingButtons: number;
  children: ReactNode;
};

function ReorderRow({
  id,
  label,
  canMoveUp,
  canMoveDown,
  onMove,
  onDrop,
  reduceMotion,
  trailingButtons,
  children,
}: ReorderRowProps) {
  const t = useT(messages);
  const controls = useDragControls();
  const press = useRef<{ event: PointerEvent<HTMLLIElement>; timer: number | null } | null>(null);
  // Set once the row has lifted, so the click that ends the press does not also tick or open what is under it.
  const lifted = useRef(false);
  const [dragging, setDragging] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  // True from the moment the row lifts until the finger or the mouse lets go.
  const held = useRef(false);

  // A browser scrolls the page with a finger that moves, and cancels the drag for it. Only a listener that is not
  // passive may refuse that (React's own are), and it must be there before the touch starts.
  useEffect(() => {
    const element = row.current;
    const keepPageStill = (event: TouchEvent) => {
      if (held.current && event.cancelable) event.preventDefault();
    };
    element?.addEventListener('touchmove', keepPageStill, { passive: false });
    return () => element?.removeEventListener('touchmove', keepPageStill);
  }, []);

  const endPress = () => {
    if (press.current?.timer != null) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => endPress, []);

  function lift(event: PointerEvent<HTMLLIElement>) {
    endPress();
    lifted.current = true;
    held.current = true;
    setDragging(true);
    controls.start(event);
  }

  function letGo() {
    held.current = false;
    setDragging(false);
  }

  /**
   * A mouse drags as soon as it moves a few pixels with its button down, and a click that stays put stays a click. A
   * finger has to rest on the row first, so a swipe still scrolls the page.
   */
  function pointerDown(event: PointerEvent<HTMLLIElement>) {
    const target = event.target as HTMLElement;
    if (event.button !== 0 || target.closest('input, textarea, [data-no-drag]')) return;
    // A list can sit inside a row (a to-do's sub-items): a press on an inner row lifts that row only.
    if (target.closest('[data-reorder-row]') !== event.currentTarget) return;
    endPress();
    lifted.current = false;
    const touch = event.pointerType === 'touch';
    press.current = { event, timer: touch ? window.setTimeout(() => lift(event), HOLD_MS) : null };
  }

  function pointerMove(event: PointerEvent<HTMLLIElement>) {
    const start = press.current;
    if (!start) return;
    const moved = Math.hypot(event.clientX - start.event.clientX, event.clientY - start.event.clientY);
    if (moved <= (start.timer === null ? MOUSE_SLOP_PX : HOLD_SLOP_PX)) return;
    if (start.timer === null) lift(start.event);
    else endPress();
  }

  return (
    <Reorder.Item
      ref={row}
      as="li"
      value={id}
      data-reorder-row=""
      dragListener={false}
      dragControls={controls}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={endPress}
      onPointerCancel={() => {
        endPress();
        letGo();
      }}
      onClickCapture={(event) => {
        if (!lifted.current) return;
        lifted.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
      onContextMenu={(event) => dragging && event.preventDefault()}
      onDragEnd={() => {
        letGo();
        onDrop();
      }}
      onPointerUpCapture={letGo}
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      whileDrag={reduceMotion ? undefined : { scale: 1.02, backgroundColor: 'var(--color-white)' }}
      transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
      className={`relative rounded-xl select-none [-webkit-touch-callout:none] ${
        dragging ? 'z-10 cursor-grabbing shadow-[0_8px_24px_rgba(20,30,40,0.14)]' : ''
      }`}
    >
      {children}
      {/*
        The Move buttons are for the keyboard and screen readers; a finger or a mouse holds the row and drags it.
        Until focus reaches them they are visually hidden but still read, and nothing invisible sits
        over the row, so a VoiceOver double tap on them cannot land on the checkbox underneath. Shown,
        they sit left of the row's own 44 px buttons, not over them, level with the
        row's first 44 px line so a tall row's second line (a goal's progress) is not covered.
      */}
      <div
        role="group"
        aria-label={label}
        style={{ right: trailingButtons * BUTTON_PX + 4 }}
        className="absolute top-5.5 flex -translate-y-1/2 gap-1 rounded-full bg-white p-0.5 ring-1 ring-ink/10 not-focus-within:sr-only"
      >
        <MoveButton label={t.moveUp} direction="up" disabled={!canMoveUp} onClick={() => onMove(-1)} />
        <MoveButton label={t.moveDown} direction="down" disabled={!canMoveDown} onClick={() => onMove(1)} />
      </div>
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
