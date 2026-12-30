import type { ScreenshotView } from '@magnetary/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { PAGE_ACTION_CLASS } from '../../../components/formControls';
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

/** A sheet over the page (Log result) takes the pictures itself. */
const noSheetOpen = () => document.querySelector('[role="dialog"], dialog[open]') === null;

/**
 * Reads the position on a chart's screenshot (chosen, or pasted or dropped anywhere on the page) and puts it in the
 * calculator. The picture is not kept anywhere.
 */
export function useReadChart(calculator: Calculator) {
  const { available } = useMeLlm();
  const { enabled, screenshots } = useSettings().settings.llm;
  // The fields may change while the picture is read.
  const latest = useRef(calculator);
  useEffect(() => {
    latest.current = calculator;
  });
  const { mutate, reset, data, error, isPending } = useMutation({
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

  function read(files: File[]) {
    if (files[0] !== undefined && !isPending) mutate(files[0]);
  }
  const over = useDroppedImages(read, () => available && screenshots && enabled && noSheetOpen());

  return {
    /** Hidden while the server has no model or the person turned this off; `off` while the whole assistant is. */
    state: !available || !screenshots ? ('hidden' as const) : enabled ? ('on' as const) : ('off' as const),
    read,
    reset,
    data,
    error,
    reading: isPending,
    /** A picture is being dragged over the window. */
    over,
  };
}

export type ChartReader = ReturnType<typeof useReadChart>;

/** Chooses a screenshot; beside the page's title. */
export function ReadChartButton({ chart }: { chart: ChartReader }) {
  const t = useT(messages);
  if (chart.state === 'hidden') return null;
  if (chart.state === 'off')
    return (
      <Link to="/settings/assistant" title={t.readChartOff} className={PAGE_ACTION_CLASS}>
        <PictureIcon className="size-5" />
        {t.readChart}
      </Link>
    );
  return (
    <label
      title={t.readChartHint}
      className={`${PAGE_ACTION_CLASS} has-focus-visible:outline-2 has-focus-visible:outline-teal`}
    >
      <PictureIcon className="size-5" />
      <span role="status">{chart.reading ? t.readingScreenshot : t.readChart}</span>
      <input
        type="file"
        accept="image/*"
        disabled={chart.reading}
        className="sr-only"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // So the same file can be chosen again.
          event.target.value = '';
          chart.read(files);
        }}
      />
    </label>
  );
}

/** What came out of the last screenshot, above the fields it filled in, until another trade is in them. */
export function ChartAnswer({ calculator, chart }: { calculator: Calculator; chart: ChartReader }) {
  const t = useT(messages);
  const { inputs, change } = calculator;
  const { data, error, reading } = chart;
  if (reading) return null;
  if (error !== null)
    return (
      <p role="alert" className="border-t border-ink/10 py-3 text-sm text-pomegranate">
        {reasonOf(error, t)}
      </p>
    );
  if (data === undefined || (data.read.entry !== null && data.read.entry !== inputs.entry)) return null;

  const { file, read } = data;
  const nothing = filled(inputs, read) === null;
  const missing = nothing
    ? []
    : [
        ...(read.entry === null && inputs.entry === '' ? [t.missing.entry] : []),
        ...(read.stop === null && inputs.sl === '' ? [t.missing.stop] : []),
        ...(read.targets.length === 0 && inputs.tp === '' ? [t.missing.target] : []),
      ];

  return (
    <div className="grid grid-cols-[6rem_minmax(0,1fr)_auto] items-center gap-3 border-t border-ink/10 py-3 text-sm">
      <Thumbnails pictures={[{ id: 'screenshot', file }]} />
      <div role="status" className="flex flex-col gap-2">
        <p>{nothing ? t.noPrices : missing.length > 0 ? t.typeMissing(missing.join(', ')) : t.checkPrices}</p>
        {read.targets.length > 1 && (
          <div role="group" aria-label={t.targetsOnChart} className="flex flex-wrap gap-x-1.5 gap-y-3">
            {read.targets.map((target) => (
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
      <button
        type="button"
        onClick={() => chart.reset()}
        className="-mr-3 min-h-11 rounded-full px-3 font-semibold text-teal outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal"
      >
        {t.hide}
      </button>
    </div>
  );
}

function reasonOf(error: Error, t: (typeof messages)['en']): string {
  const code = error instanceof ApiError ? error.code : null;
  if (code === 'image_type' || code === 'image_too_large') return t.screenshotUnusable;
  return code === 'llm_limit_reached' ? t.assistantLimit : t.screenshotFailed;
}
