import { baseCoin, type CalculatorInputs, type SetupView } from '@magnetary/shared';
import { useId, useState } from 'react';
import { CardIconButton, TrashIcon } from '../../../components/CardActions';
import { LoadError, SkeletonRows } from '../../../components/parts';
import { useToast } from '../../../components/Toast';
import { formatDay } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { zoneDate } from '../../../lib/today';
import { useAsked } from '../../../lib/useAsked';
import { useDeleteSetup, useSetups } from '../hooks';
import { TradeSheet, type TradeStart } from '../TradeSheet';
import { compute } from './compute';
import { forExchange, signedFigure } from './format';
import { messages } from './messages';
import { SideArrow } from './SideArrow';

type SetupsProps = { coins: string[]; today: string; onLoad: (inputs: CalculatorInputs) => void };

/** The positions kept, newest first: put one back in the calculator, or log what it came to once it closes. */
export function Setups({ coins, today, onLoad }: SetupsProps) {
  const t = useT(messages);
  const toast = useToast();
  const setups = useSetups();
  const remove = useDeleteSetup();
  const [asked, setAsked] = useAsked();
  const titleId = useId();
  const [logging, setLogging] = useState<TradeStart | null>(null);
  // The sheet keeps what it was open for while it slides away.
  const [sheetOpen, setSheetOpen] = useState(false);

  function clear(id: string | null) {
    remove.mutate(id, {
      onSuccess: () => toast(id === null ? t.cleared : t.removed),
      onError: () => toast(t.removeFailed, 'error'),
    });
  }

  function log(start: TradeStart) {
    setLogging(start);
    setSheetOpen(true);
  }

  return (
    <section
      aria-labelledby={titleId}
      aria-busy={setups.isPending}
      className="rounded-[26px] bg-white px-4 py-3 text-ink @xl/page:px-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 id={titleId} className="flex min-h-11 items-center text-[15px] text-ink/72">
          {t.setups}
        </h2>
        {setups.data !== undefined && setups.data.length > 1 && (
          <button
            type="button"
            disabled={remove.isPending}
            onClick={() => {
              setAsked(!asked);
              if (asked) clear(null);
            }}
            className={`-mr-3 min-h-11 rounded-full px-3 text-sm font-semibold outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-pomegranate disabled:opacity-60 ${asked ? 'text-pomegranate' : 'text-ink/72'}`}
          >
            {asked ? t.clearAsked : t.clear}
          </button>
        )}
      </div>
      {setups.data !== undefined ? (
        <ul>
          {setups.data.length === 0 && (
            <li className="border-t border-ink/10 py-3 text-sm text-ink/72">{t.setupsLine}</li>
          )}
          {setups.data.map((setup) => (
            <SetupRow
              key={setup.id}
              setup={setup}
              deleting={remove.isPending}
              onLoad={() => onLoad(setup.inputs)}
              onLog={log}
              onDelete={() => clear(setup.id)}
            />
          ))}
        </ul>
      ) : setups.isError ? (
        <LoadError message={t.setupsError} onRetry={() => void setups.refetch()} retrying={setups.isFetching} />
      ) : (
        <SkeletonRows count={2} />
      )}
      {logging !== null && (
        <TradeSheet
          open={sheetOpen}
          date={today}
          trade={null}
          start={logging}
          coins={coins}
          today={today}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </section>
  );
}

type SetupRowProps = {
  setup: SetupView;
  deleting: boolean;
  onLoad: () => void;
  onLog: (start: TradeStart) => void;
  onDelete: () => void;
};

/** The name puts it back in the calculator; its trash shows under the pointer, or always on a touch screen. */
function SetupRow({ setup: { inputs, costs, createdAt }, deleting, onLoad, onLog, onDelete }: SetupRowProps) {
  const t = useT(messages);
  // With the costs it was kept with, so its figures never move.
  const { position, leverage } = compute(inputs, costs);
  const coin = baseCoin(inputs.symbol);
  const name = `${coin || t.noCoin} ${t.side[inputs.side]}`;
  const start: TradeStart = {
    symbol: coin,
    side: inputs.side,
    margin: position?.margin ? forExchange(position.margin) : '',
    // A result takes whole leverage only.
    leverage: leverage !== null && Number.isInteger(leverage) ? String(leverage) : '',
  };

  return (
    <li className="group flex min-h-13 items-center gap-x-4 border-t border-ink/10">
      <button
        type="button"
        title={t.load(name)}
        onClick={onLoad}
        className="-ml-3 flex min-h-11 min-w-0 items-center gap-2 rounded-xl px-3 text-left outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal"
      >
        <span
          className={`grid size-7 shrink-0 place-items-center rounded-full ${inputs.side === 'long' ? 'bg-mint' : 'bg-blush'}`}
        >
          <SideArrow side={inputs.side} />
        </span>
        <span className="truncate text-[15px] font-bold">{name}</span>
        <span className="num num-public shrink-0 text-[13px] text-ink/72">
          {formatDay(zoneDate(new Date(createdAt)))}
        </span>
      </button>
      <span className="num ml-auto hidden w-24 text-right text-[15px] @xl/page:block">
        <span className="sr-only">{t.lossShort} </span>
        {position && signedFigure(-position.stop.net)}
      </span>
      <span className="num hidden w-24 text-right text-[15px] @xl/page:block">
        <span className="sr-only">{t.profitShort} </span>
        {position?.target && signedFigure(position.target.net)}
      </span>
      <div className="flex shrink-0 items-center max-@xl/page:ml-auto">
        <span className="pointer-fine:opacity-0 pointer-fine:group-focus-within:opacity-100 pointer-fine:group-hover:opacity-100">
          <CardIconButton label={t.remove(name)} disabled={deleting} onClick={onDelete}>
            <TrashIcon />
          </CardIconButton>
        </span>
        <button
          type="button"
          onClick={() => onLog(start)}
          className="-mr-3 min-h-11 rounded-full px-3 text-sm font-semibold whitespace-nowrap text-teal outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal"
        >
          {t.logResult}
        </button>
      </div>
    </li>
  );
}
