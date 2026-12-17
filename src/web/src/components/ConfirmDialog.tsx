import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../lib/i18n';
import { messages } from './messages';

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  /** What will happen, in a sentence or two. */
  message: string;
  /** The destructive button, named for what it does: "Delete checklist". */
  confirmLabel: string;
  /** What the button says while the action runs. */
  pendingLabel?: string;
  pending?: boolean;
  /** Holds the action back, for when something in `children` still has to be chosen. */
  confirmDisabled?: boolean;
  /** Anything to fill in before confirming, under the message. */
  children?: ReactNode;
  /** Why the last try failed, shown above the buttons. */
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
};

const INSTANT = { duration: 0 };

/**
 * A confirmation box in the middle of the screen, for an action that can't be undone: a title, what will happen,
 * Cancel and a red button named for the action. Cancel has focus when it opens; Escape and a tap outside cancel too.
 * Focus goes back to whatever opened it.
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const opener = useRef<Element | null>(null);

  useLayoutEffect(() => {
    if (props.open) {
      opener.current = document.activeElement;
    } else if (opener.current instanceof HTMLElement) {
      if (opener.current.isConnected) opener.current.focus();
      opener.current = null;
    }
  }, [props.open]);

  return createPortal(<AnimatePresence>{props.open && <Box {...props} />}</AnimatePresence>, document.body);
}

function Box({
  title,
  message,
  confirmLabel,
  pendingLabel,
  pending,
  confirmDisabled,
  children,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const t = useT(messages);
  const panel = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const messageId = useId();
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    cancel.current?.focus();
  }, []);

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape' && !pending) onCancel();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onCancel, pending]);

  // Keep the page from scrolling behind the box.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  function keepTabInside(event: KeyboardEvent) {
    if (event.key !== 'Tab' || !panel.current) return;
    const buttons = [...panel.current.querySelectorAll<HTMLElement>('button:not([disabled]), select:not([disabled])')];
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (!first || !last) {
      event.preventDefault();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
      <motion.div
        aria-hidden="true"
        className="absolute inset-0 bg-scrim/40"
        onClick={pending ? undefined : onCancel}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={reduceMotion ? INSTANT : { duration: 0.15 }}
      />
      <motion.div
        ref={panel}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        onKeyDown={keepTabInside}
        className="relative w-full max-w-sm rounded-[26px] bg-white p-6 text-ink"
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.96, transition: reduceMotion ? INSTANT : { duration: 0.12 } }}
        transition={reduceMotion ? INSTANT : { duration: 0.16 }}
      >
        <h2 id={titleId} className="text-lg font-bold">
          {title}
        </h2>
        <p id={messageId} className="mt-2 text-base text-ink/80">
          {message}
        </p>
        {children && <div className="mt-4">{children}</div>}
        {error && (
          <p role="alert" className="mt-3 text-sm text-pomegranate">
            {error}
          </p>
        )}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancel}
            type="button"
            onClick={onCancel}
            disabled={pending}
            className="h-12 rounded-full bg-white px-6 text-base font-semibold text-ink ring-1 ring-ink/20 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-mist disabled:opacity-60"
          >
            {t.cancel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending || confirmDisabled}
            className="h-12 rounded-full bg-pomegranate px-6 text-base font-semibold text-white outline-offset-2 focus-visible:outline-2 focus-visible:outline-pomegranate active:bg-pomegranate/90 disabled:opacity-60"
          >
            {pending ? (pendingLabel ?? confirmLabel) : confirmLabel}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
