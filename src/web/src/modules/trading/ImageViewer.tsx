import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CardIconButton } from '../../components/CardActions';
import { useT } from '../../lib/i18n';
import { messages } from './messages';

type ImageViewerProps = {
  /** "Screenshot 2 of 3". */
  name: string;
  /** Null when there is none that way. */
  onPrevious: (() => void) | null;
  onNext: (() => void) | null;
  onClose: () => void;
  /** Draws the image with these classes. */
  children: (className: string) => ReactNode;
};

/**
 * An image over the whole window, above an open sheet too. A click on it switches between fitting the window and its full
 * size, the arrow keys move to the next one, and Escape or a click beside it closes.
 */
export function ImageViewer({ name, onPrevious, onNext, onClose, children }: ImageViewerProps) {
  const t = useT(messages);
  const dialog = useRef<HTMLDialogElement>(null);
  const [full, setFull] = useState(false);

  // A layout effect closes it while it is still on the page, so the browser gives focus back to what opened it.
  useLayoutEffect(() => {
    const box = dialog.current;
    box?.showModal();
    return () => box?.close();
  }, []);

  function move(to: (() => void) | null) {
    setFull(false);
    to?.();
  }

  function onKeyDown(event: KeyboardEvent) {
    // The sheet under it closes on Escape as well: this one is not for it.
    event.stopPropagation();
    if (event.key === 'ArrowLeft') move(onPrevious);
    if (event.key === 'ArrowRight') move(onNext);
  }

  return (
    <dialog
      ref={dialog}
      aria-label={name}
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="tile-dark fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-night p-0 text-white"
    >
      <div className="flex h-full flex-col">
        <div className="flex shrink-0 items-center justify-end gap-1 px-3 py-2">
          <p className="mr-auto pl-2 text-sm font-semibold mac:pl-20">{name}</p>
          {onPrevious !== null || onNext !== null ? (
            <>
              <CardIconButton
                tone="dark"
                label={t.previousImage}
                disabled={onPrevious === null}
                onClick={() => move(onPrevious)}
              >
                <Glyph d="M12 4.5 6.5 10l5.5 5.5" />
              </CardIconButton>
              <CardIconButton tone="dark" label={t.nextImage} disabled={onNext === null} onClick={() => move(onNext)}>
                <Glyph d="M8 4.5l5.5 5.5L8 15.5" />
              </CardIconButton>
            </>
          ) : null}
          <CardIconButton tone="dark" label={full ? t.fitToWindow : t.fullSize} onClick={() => setFull(!full)}>
            <Glyph
              d={full ? 'M8 3.5V8H3.5M12 16.5V12h4.5' : 'M11.5 3.5h5v5M8.5 16.5h-5v-5M16 4l-4.5 4.5M4 16l4.5-4.5'}
            />
          </CardIconButton>
          <CardIconButton tone="dark" label={t.closeImage} onClick={onClose}>
            <Glyph d="M5 5l10 10M15 5 5 15" />
          </CardIconButton>
        </div>
        <div
          className={`flex min-h-0 flex-1 overflow-auto overscroll-contain px-4 pb-4 ${full ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
          onClick={(event) => (event.target instanceof HTMLImageElement ? setFull(!full) : onClose())}
        >
          {children(`m-auto rounded-lg ${full ? 'max-w-none' : 'max-h-full max-w-full object-contain'}`)}
        </div>
      </div>
    </dialog>
  );
}

function Glyph({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
