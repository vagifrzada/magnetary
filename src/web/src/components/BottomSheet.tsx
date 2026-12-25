import { AnimatePresence, motion, useDragControls, useReducedMotion, type PanInfo } from 'motion/react';
import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../lib/i18n';
import { useMediaQuery } from '../lib/useMediaQuery';
import { messages } from './messages';

/** Wider than a sheet (max-w-lg plus room around it): from here on a sheet opens as a centered dialog. */
const SHEET_AS_DIALOG = '(min-width: 640px)';

type BottomSheetProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** A roomier dialog on a desktop (Add expense, Add income), `extra` for a still wider one (a trade); a phone gets the same sheet either way. */
  wide?: boolean | 'extra';
};

const FIRST_INPUT = 'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])';
const FOCUSABLE = ['a[href]', 'button:not([disabled])', FIRST_INPUT, '[tabindex]:not([tabindex="-1"])'].join(', ');

/* Pulling the sheet down this far, or flicking it this fast, closes it. */
const DISMISS_OFFSET = 96;
const DISMISS_VELOCITY = 500;

const INSTANT = { duration: 0 };

/**
 * A modal sheet that slides up from the bottom of the screen. It closes on Escape, a tap on the
 * backdrop, the Close button or a pull down on its top bar (where the handle sits), and gives focus
 * back to whatever opened it.
 */
export function BottomSheet({ open, onClose, title, children, wide = false }: BottomSheetProps) {
  const opener = useRef<Element | null>(null);

  /*
   * A layout effect reads the opener before the sheet's own effect moves focus inside. Focus goes
   * back in the effect body, not a cleanup: React refocuses the element that had focus before the
   * commit (an input in the still-exiting sheet) after cleanups run, but before effect bodies.
   */
  useLayoutEffect(() => {
    if (open) {
      opener.current = document.activeElement;
    } else if (opener.current instanceof HTMLElement) {
      opener.current.focus();
      opener.current = null;
    }
  }, [open]);

  // Keep the page from scrolling behind the sheet, and give back whatever overflow it had.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <Sheet onClose={onClose} title={title} wide={wide}>
          {children}
        </Sheet>
      )}
    </AnimatePresence>,
    document.body,
  );
}

function Sheet({ onClose, title, children, wide }: Omit<BottomSheetProps, 'open'>) {
  const t = useT(messages);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const dragControls = useDragControls();
  const reduceMotion = useReducedMotion();
  // On any screen wider than the sheet (a tablet, a narrow desktop window) it is a dialog in the middle of the screen,
  // rounded all round, with no pull to close; only a phone gets the sheet pinned to the bottom.
  const desktop = useMediaQuery(SHEET_AS_DIALOG);

  useEffect(() => {
    const sheet = panel.current;
    // A field marked data-autofocus wins (the quick add amount, even with the assistant's Describe box above it).
    (sheet?.querySelector<HTMLElement>('[data-autofocus]') ?? sheet?.querySelector<HTMLElement>(FIRST_INPUT) ?? sheet)?.focus();
  }, []);

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  function keepTabInside(event: KeyboardEvent) {
    if (event.key !== 'Tab' || !panel.current) return;
    const focusable = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (!first || !last) {
      event.preventDefault();
    } else if (event.shiftKey && (active === first || active === panel.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function closeOnPull(_event: unknown, info: PanInfo) {
    if (info.offset.y > DISMISS_OFFSET || info.velocity.y > DISMISS_VELOCITY) onClose();
  }

  return (
    <div className={`fixed inset-0 z-50 ${desktop ? 'flex items-center justify-center p-8' : ''}`}>
      <motion.div
        data-testid="sheet-backdrop"
        aria-hidden="true"
        className="absolute inset-0 bg-scrim/40 backdrop-blur-sm"
        onClick={onClose}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={reduceMotion ? INSTANT : { duration: 0.2 }}
      />
      <motion.div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={keepTabInside}
        className={
          desktop
            ? `relative flex w-full flex-col rounded-[26px] bg-white text-ink focus:outline-none ${wide ? `max-h-[90dvh] ${wide === 'extra' ? 'max-w-5xl' : 'max-w-4xl'}` : 'max-h-[85dvh] max-w-lg'}`
            : 'absolute inset-x-0 bottom-0 mx-auto flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-[26px] bg-white text-ink focus:outline-none'
        }
        initial={desktop ? { opacity: 0, scale: 0.97 } : { y: '100%' }}
        animate={desktop ? { opacity: 1, scale: 1 } : { y: 0 }}
        exit={
          desktop
            ? { opacity: 0, scale: 0.97, transition: reduceMotion ? INSTANT : { duration: 0.15 } }
            : { y: '100%', transition: reduceMotion ? INSTANT : { duration: 0.22, ease: [0.4, 0, 1, 1] } }
        }
        transition={
          reduceMotion ? INSTANT : desktop ? { duration: 0.18 } : { type: 'spring', stiffness: 420, damping: 38 }
        }
        drag={desktop ? false : 'y'}
        dragControls={dragControls}
        dragListener={false}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.6 }}
        onDragEnd={closeOnPull}
      >
        <div
          className={`relative flex shrink-0 items-center gap-3 pt-6 pb-2 ${wide && desktop ? 'px-7' : 'px-5'} ${desktop ? '' : 'cursor-grab touch-none'}`}
          onPointerDown={desktop ? undefined : (event) => dragControls.start(event)}
        >
          {!desktop && (
            <span
              aria-hidden="true"
              className="absolute top-2 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-ink/20"
            />
          )}
          <h2
            id={titleId}
            className={`flex-1 font-semibold ${wide && desktop ? 'text-[22px] tracking-[-0.01em]' : 'text-lg'}`}
          >
            {title}
          </h2>
          <button
            type="button"
            aria-label={t.close}
            onClick={onClose}
            className="-mr-2 grid size-11 place-items-center rounded-full text-ink/72 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal hover:bg-mist active:bg-teal/10"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5">
              <path d="M5 5l10 10M15 5 5 15" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div
          className={`overflow-y-auto overscroll-contain pt-2 ${wide && desktop ? 'px-7' : 'px-5'} ${desktop ? 'pb-6' : 'pb-[calc(1.5rem+env(safe-area-inset-bottom))]'}`}
        >
          {children}
        </div>
      </motion.div>
    </div>
  );
}
