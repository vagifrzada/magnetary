import type { ScreenshotView } from '@magnetary/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { api, ApiError } from '../../../lib/api';
import { useT } from '../../../lib/i18n';
import { usableImage } from '../../../lib/images';
import { useMeLlm, useSettings } from '../../../lib/me';
import { PictureIcon, Thumbnails } from '../images';
import { useDroppedImages } from '../useDroppedImages';
import { Chip } from './Chip';
import { messages } from './messages';
import { filled } from './screenshot';
import type { Calculator } from './useCalculator';

/** Reads the position on a chart's screenshot and puts it in the calculator. The picture is not kept anywhere. */
export function useReadScreenshot(calculator: Calculator) {
  // The fields may change while the picture is read.
  const latest = useRef(calculator);
  useEffect(() => {
    latest.current = calculator;
  });
  return useMutation({
    mutationFn: async (picked: File) => {
      const file = await usableImage(picked);
      if (file === null) throw new ApiError(415, 'image_type');
      const read = await api<ScreenshotView>('/api/trading/screenshots', { method: 'POST', body: file });
      return { file, read };
    },
    onSuccess: ({ read }) => {
      const inputs = filled(latest.current.inputs, read);
      if (inputs !== null) latest.current.replace(inputs);
    },
  });
}

type ScreenshotRowProps = { calculator: Calculator; screenshot: ReturnType<typeof useReadScreenshot> };

/** A sheet over the page (Log result) takes the pictures itself. */
const noSheetOpen = () => document.querySelector('[role="dialog"], dialog[open]') === null;

/** Where a chart's screenshot goes, and what came out of the last one. Hidden while the server has no model or the person
 * turned this off. */
export function ScreenshotRow({ calculator, screenshot }: ScreenshotRowProps) {
  const t = useT(messages);
  const { available } = useMeLlm();
  const { enabled: on, screenshots } = useSettings().settings.llm;
  const { inputs, change } = calculator;
  const { data, error, isPending } = screenshot;

  function read(files: File[]) {
    if (files[0] !== undefined && !isPending) screenshot.mutate(files[0]);
  }
  const over = useDroppedImages(read, () => available && screenshots && on && noSheetOpen());

  if (!available || !screenshots) return null;
  if (!on)
    return (
      <p className="rounded-2xl bg-mist px-3.5 py-2.5 text-sm text-ink">
        {t.screenshotOff}{' '}
        <Link to="/settings/assistant" className="font-semibold text-teal underline-offset-2 hover:underline">
          {t.enable}
        </Link>
      </p>
    );

  // Until another trade is in the fields.
  const shown = data && (data.read.entry === null || data.read.entry === inputs.entry) ? data : null;
  const nothing = shown !== null && filled(inputs, shown.read) === null;
  const missing =
    shown === null || nothing
      ? []
      : [
          ...(shown.read.entry === null && inputs.entry === '' ? [t.missing.entry] : []),
          ...(shown.read.stop === null && inputs.sl === '' ? [t.missing.stop] : []),
          ...(shown.read.targets.length === 0 && inputs.tp === '' ? [t.missing.target] : []),
        ];

  return (
    <div className="flex flex-col gap-2.5">
      <label
        className={`flex min-h-12 cursor-pointer items-center gap-2.5 rounded-2xl border-2 border-dashed px-3.5 py-2 text-sm font-semibold text-teal has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-teal ${
          over ? 'border-teal bg-teal/10' : 'border-ink/20 hover:bg-teal/[0.07]'
        }`}
      >
        <PictureIcon className="size-6" />
        <span className="flex min-w-0 flex-col">
          <span role="status">{isPending ? t.readingScreenshot : t.fromScreenshot}</span>
          {!isPending && <span className="text-xs font-normal text-ink/72">{t.screenshotHint}</span>}
        </span>
        <input
          type="file"
          accept="image/*"
          disabled={isPending}
          className="sr-only"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            // So the same file can be chosen again.
            event.target.value = '';
            read(files);
          }}
        />
      </label>
      {error !== null && (
        <p role="alert" className="text-sm text-pomegranate">
          {reasonOf(error, t)}
        </p>
      )}
      {shown !== null && !isPending && (
        <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-3 text-sm text-ink">
          <Thumbnails pictures={[{ id: 'screenshot', file: shown.file }]} />
          <div role="status" className="flex flex-col gap-2">
            <p>{nothing ? t.noPrices : missing.length > 0 ? t.typeMissing(missing.join(', ')) : t.checkPrices}</p>
            {shown.read.targets.length > 1 && (
              <div role="group" aria-label={t.targetsOnChart} className="flex flex-wrap gap-x-1.5 gap-y-3">
                {shown.read.targets.map((target) => (
                  <Chip
                    key={target}
                    picked={inputs.tpMode === 'price' && inputs.tp === target}
                    onPick={() => change({ tpMode: 'price', tp: target })}
                  >
                    {target}
                  </Chip>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function reasonOf(error: Error, t: (typeof messages)['en']): string {
  const code = error instanceof ApiError ? error.code : null;
  if (code === 'image_type' || code === 'image_too_large') return t.screenshotUnusable;
  return code === 'llm_limit_reached' ? t.assistantLimit : t.screenshotFailed;
}
