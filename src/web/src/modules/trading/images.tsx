import { MAX_TRADE_IMAGES } from '@magnetary/shared';
import { useEffect, useEffectEvent, useState } from 'react';
import { Field } from '../../components/formControls';
import { useT } from '../../lib/i18n';
import { useObjectUrl } from '../../lib/images';
import { useTradeImage, type Picture } from './hooks';
import { ImageViewer } from './ImageViewer';
import { messages } from './messages';

/** One image, filling the box `className` gives it. */
export function TradeImage({ picture, alt, className }: { picture: Picture; alt: string; className: string }) {
  const t = useT(messages);
  const stored = useTradeImage(picture);
  const url = useObjectUrl(picture.file ?? stored.data);
  if (url !== null) return <img src={url} alt={alt} draggable={false} className={`private-image ${className}`} />;
  return (
    <span className="grid size-full min-h-11 place-items-center bg-track p-1 text-center text-xs text-ink/72">
      {stored.isError && t.imageFailed}
    </span>
  );
}

type ThumbnailsProps = {
  pictures: Picture[];
  onRemove?: (id: string) => void;
};

/** Images as small ones, as many to a row as fit; a tap opens one over the whole window. */
export function Thumbnails({ pictures, onRemove }: ThumbnailsProps) {
  const t = useT(messages);
  const [opened, setOpened] = useState<number | null>(null);
  const name = (index: number) => t.imageOf(index + 1, pictures.length);

  return (
    <>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-2">
        {pictures.map((picture, index) => (
          <li key={picture.id} className="relative aspect-[4/3] overflow-hidden rounded-2xl">
            <button
              type="button"
              aria-label={t.openImage(name(index))}
              onClick={() => setOpened(index)}
              className="size-full rounded-2xl outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal"
            >
              <TradeImage picture={picture} alt="" className="size-full object-cover" />
            </button>
            {picture.upload && (
              <span
                role="status"
                className={`pointer-events-none absolute inset-x-0 bottom-0 bg-white px-1.5 py-0.5 text-center text-xs font-semibold ${
                  picture.upload === 'failed' ? 'text-pomegranate' : 'text-ink'
                }`}
              >
                {picture.upload === 'failed' ? t.imageNotSent : t.imageSending}
              </span>
            )}
            {onRemove && (
              <button
                type="button"
                aria-label={t.removeImage(name(index))}
                onClick={() => onRemove(picture.id)}
                className="tile-dark absolute top-0 right-0 grid size-11 place-items-start justify-end rounded-2xl p-1.5 outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal"
              >
                <span className="grid size-6 place-items-center rounded-full bg-night text-white">
                  <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor">
                    <path d="M3 3l10 10M13 3 3 13" strokeWidth={2.5} strokeLinecap="round" />
                  </svg>
                </span>
              </button>
            )}
          </li>
        ))}
      </ul>
      {opened !== null && opened < pictures.length && (
        <ImageViewer
          name={name(opened)}
          onPrevious={opened > 0 ? () => setOpened(opened - 1) : null}
          onNext={opened < pictures.length - 1 ? () => setOpened(opened + 1) : null}
          onClose={() => setOpened(null)}
        >
          {(className) => (
            <TradeImage
              key={pictures[opened]!.id}
              picture={pictures[opened]!}
              alt={name(opened)}
              className={className}
            />
          )}
        </ImageViewer>
      )}
    </>
  );
}

type ImagesFieldProps = {
  pictures: Picture[];
  onAdd: (files: File[]) => Promise<'unusable' | 'too_many' | null>;
  onRemove: (id: string) => void;
  error: string | null;
  disabled: boolean;
};

/** The screenshots of the form: chosen, pasted anywhere in it (⌘V) or dropped anywhere on the window. */
export function ImagesField({ pictures, onAdd, onRemove, error, disabled }: ImagesFieldProps) {
  const t = useT(messages);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  async function add(files: File[]) {
    if (files.length === 0 || disabled) return;
    const wrong = await onAdd(files);
    if (wrong === 'unusable') setProblem(t.imageUnusable);
    else setProblem(wrong === 'too_many' ? t.tooManyImages(MAX_TRADE_IMAGES) : null);
  }

  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    const files = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith('image/'));
    // Text copied from a document can carry a picture of itself: in a field it is the text that is meant.
    const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
    if (files.length === 0 || (typing && event.clipboardData?.types.includes('text/plain'))) return;
    event.preventDefault();
    void add(files);
  });
  const onDrag = useEffectEvent((event: DragEvent) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setOver(event.type === 'dragover');
    if (event.type === 'drop') void add([...event.dataTransfer.files]);
  });

  useEffect(() => {
    const paste = (event: ClipboardEvent) => onPaste(event);
    const drag = (event: DragEvent) => onDrag(event);
    // Leaving the window names nothing it goes to.
    const leave = (event: DragEvent) => event.relatedTarget === null && setOver(false);
    document.addEventListener('paste', paste);
    document.addEventListener('dragover', drag);
    document.addEventListener('drop', drag);
    document.addEventListener('dragleave', leave);
    return () => {
      document.removeEventListener('paste', paste);
      document.removeEventListener('dragover', drag);
      document.removeEventListener('drop', drag);
      document.removeEventListener('dragleave', leave);
    };
  }, []);

  return (
    <Field label={t.images} error={problem ?? error}>
      {(control) => (
        <div className="flex flex-col gap-2">
          {pictures.length > 0 && (
            <Thumbnails
              pictures={pictures}
              onRemove={(id) => {
                if (disabled) return;
                setProblem(null);
                onRemove(id);
              }}
            />
          )}
          {pictures.length < MAX_TRADE_IMAGES && (
            <label
              className={`flex h-40 w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed p-3 text-center text-base font-semibold text-teal has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-teal ${
                over ? 'border-teal bg-teal/10' : 'border-ink/20 hover:bg-teal/[0.07]'
              }`}
            >
              <PictureIcon />
              {t.addImage}
              <span className="text-sm font-normal text-ink/72">{t.imagesHint}</span>
              <input
                {...control}
                type="file"
                accept="image/*"
                multiple
                disabled={disabled}
                className="sr-only"
                onChange={(event) => {
                  const files = [...(event.target.files ?? [])];
                  // So the same file can be chosen again.
                  event.target.value = '';
                  void add(files);
                }}
              />
            </label>
          )}
        </div>
      )}
    </Field>
  );
}

function PictureIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-8 shrink-0" fill="none" stroke="currentColor">
      <g strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4.5" width="18" height="15" rx="3" />
        <circle cx="8.5" cy="9.5" r="1.5" />
        <path d="M3.5 17l5-4.5 3.5 3 4-4 4.5 4" />
      </g>
    </svg>
  );
}
