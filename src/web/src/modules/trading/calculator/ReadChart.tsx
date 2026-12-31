import type { ScreenshotView } from '@magnetary/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { PAGE_ACTION_CLASS, TILE_PILL_CLASS } from '../../../components/formControls';
import { api, ApiError } from '../../../lib/api';
import { useT } from '../../../lib/i18n';
import { usableImage } from '../../../lib/images';
import { useMeLlm, useSettings } from '../../../lib/me';
import { ImageViewer } from '../ImageViewer';
import { PictureIcon, TradeImage } from '../images';
import { messages as tradingMessages } from '../messages';
import { useDroppedImages } from '../useDroppedImages';
import { Chip } from './Chip';
import { messages } from './messages';
import { filled } from './screenshot';
import type { Calculator } from './useCalculator';

/** A sheet over the page (Log result) takes the pictures itself. */
const noSheetOpen = () => document.querySelector('[role="dialog"], dialog[open]') === null;

/**
 * Reads the position on a chart's screenshot (chosen, or pasted or dropped anywhere on the page) and puts it in the
 * calculator. The picture stays on the page only.
 */
export function useReadChart(calculator: Calculator) {
  const { available } = useMeLlm();
  const { enabled, screenshots } = useSettings().settings.llm;
  // The fields may change while the picture is read.
  const latest = useRef(calculator);
  useEffect(() => {
    latest.current = calculator;
  });
  const [picture, setPicture] = useState<Blob | null>(null);
  const { mutate, reset, data, error, isPending } = useMutation({
    onMutate: () => setPicture(null),
    mutationFn: async (picked: File) => {
      const file = await usableImage(picked);
      if (file === null) throw new ApiError(415, 'image_type');
      setPicture(file);
      const read = await api<ScreenshotView>('/api/trading/screenshots', { method: 'POST', body: file });
      return { read };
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
    /** The screenshot being read, or read last. */
    picture,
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
      className={`${PAGE_ACTION_CLASS} has-disabled:opacity-60 has-focus-visible:outline-2 has-focus-visible:outline-teal`}
    >
      <PictureIcon className="size-5" />
      {t.readChart}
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

/**
 * The screenshot beside the fields it fills in: swept from left to right while it is read, then kept there to check the
 * prices against, until another trade is in them.
 */
export function ChartPanel({ calculator, chart }: { calculator: Calculator; chart: ChartReader }) {
  const t = useT(messages);
  const { inputs, change } = calculator;
  const { data, error, reading, picture } = chart;
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // A chart can be pasted from anywhere on the page.
    if (reading) panel.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [reading]);

  const read = data?.read;
  const replaced = read === undefined || (read.entry !== null && read.entry !== inputs.entry);
  if (!reading && error === null && replaced) return null;

  let answer: ReactNode = null;
  if (reading) {
    answer = (
      <div role="status">
        <p className="text-2xl leading-tight font-extrabold tracking-[-0.02em]">{t.parsingChart}</p>
        <p className="mt-1.5 text-sm text-ink/72">{t.parsingChartLine}</p>
      </div>
    );
  } else if (error !== null) {
    answer = (
      <p role="alert" className="text-[15px] font-semibold text-pomegranate">
        {reasonOf(error, t)}
      </p>
    );
  } else if (read !== undefined) {
    const nothing = filled(inputs, read) === null;
    const missing = nothing
      ? []
      : [
          ...(read.entry === null && inputs.entry === '' ? [t.missing.entry] : []),
          ...(read.stop === null && inputs.sl === '' ? [t.missing.stop] : []),
          ...(read.targets.length === 0 && inputs.tp === '' ? [t.missing.target] : []),
        ];
    answer = (
      <>
        <p role="status" className="text-[15px] font-semibold">
          {nothing ? t.noPrices : missing.length > 0 ? t.typeMissing(missing.join(', ')) : t.checkPrices}
        </p>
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
      </>
    );
  }

  return (
    <div
      ref={panel}
      aria-busy={reading}
      className={`grid items-center gap-x-3 rounded-[26px] bg-white p-2.5 text-ink ${
        reading || picture !== null ? '@xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]' : ''
      }`}
    >
      {(reading || picture !== null) && <ChartPicture file={picture} reading={reading} />}
      <div className="flex flex-col items-start gap-3 px-3 py-3">
        {answer}
        {!reading && (
          <button type="button" onClick={chart.reset} className={TILE_PILL_CLASS}>
            {t.hide}
          </button>
        )}
      </div>
    </div>
  );
}

/** The chart itself, its price scale (at the right) kept in view; a tap opens all of it once it is read. */
function ChartPicture({ file, reading }: { file: Blob | null; reading: boolean }) {
  const t = useT(tradingMessages);
  const [open, setOpen] = useState(false);
  if (file === null) return <div className="h-52 rounded-[18px] bg-mist motion-safe:animate-pulse" />;
  const picture = { id: 'screenshot', file };
  const name = t.imageOf(1, 1);
  const fit = 'size-full object-cover object-right';

  if (reading)
    return (
      <div aria-hidden="true" className="relative h-52 overflow-hidden rounded-[18px] bg-mist">
        <TradeImage picture={picture} alt="" className={`${fit} opacity-35 grayscale`} />
        <div className="absolute inset-0 animate-chart-read">
          <TradeImage picture={picture} alt="" className={fit} />
        </div>
        <div className="absolute inset-0 animate-chart-beam border-r-[3px] border-mint-deep bg-linear-to-l from-mint-deep/45 to-transparent to-30% opacity-0" />
      </div>
    );
  return (
    <>
      <button
        type="button"
        aria-label={t.openImage(name)}
        onClick={() => setOpen(true)}
        className="h-52 overflow-hidden rounded-[18px] bg-mist outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
      >
        <TradeImage picture={picture} alt="" className={fit} />
      </button>
      {open && (
        <ImageViewer name={name} onPrevious={null} onNext={null} onClose={() => setOpen(false)}>
          {(className) => <TradeImage picture={picture} alt={name} className={className} />}
        </ImageViewer>
      )}
    </>
  );
}

function reasonOf(error: Error, t: (typeof messages)['en']): string {
  const code = error instanceof ApiError ? error.code : null;
  if (code === 'image_type' || code === 'image_too_large') return t.screenshotUnusable;
  return code === 'llm_limit_reached' ? t.assistantLimit : t.screenshotFailed;
}
