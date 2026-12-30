import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

/** A confirmation ("Expense added") is a success; a message about something that failed is an error. */
export type ToastTone = 'success' | 'error';
type ShowToast = (message: string, tone?: ToastTone) => void;

const ToastContext = createContext<ShowToast | null>(null);

const SHOW_FOR_MS = 2500;

/** Holds the one toast on screen. A new toast replaces the current one and gets the full time. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(null);
  const nextId = useRef(0);
  const reduceMotion = useReducedMotion();

  const show = useCallback<ShowToast>((message, tone = 'success') => {
    nextId.current += 1;
    setToast({ id: nextId.current, message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), SHOW_FOR_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext value={show}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(9.375rem+env(safe-area-inset-bottom))] z-[45] grid justify-items-center"
      >
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id}
              className="col-start-1 row-start-1 flex max-w-full items-center gap-2.5 rounded-full bg-night tile-dark py-2.5 pr-5 pl-4 text-sm font-medium text-white"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
            >
              <ToneMark tone={toast.tone} />
              {toast.message}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </ToastContext>
  );
}

/** A green check for a success, a rose exclamation mark for an error. */
function ToneMark({ tone }: { tone: ToastTone }) {
  return (
    <span
      aria-hidden="true"
      data-tone={tone}
      className={`grid size-5 shrink-0 place-items-center rounded-full text-ink ${tone === 'success' ? 'bg-gain' : 'bg-loss'}`}
    >
      <svg viewBox="0 0 20 20" className="size-3.5">
        <path
          d={tone === 'success' ? 'M5.5 10.5l3 3 6-7' : 'M10 5.5v5.5M10 14.5v.01'}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/** Shows a short confirmation such as "Expense added" for 2.5 seconds; pass `'error'` for a failure. */
export function useToast(): ShowToast {
  const show = useContext(ToastContext);
  if (show === null) throw new Error('useToast must be used inside ToastProvider');
  return show;
}
