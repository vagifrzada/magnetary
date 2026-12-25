import { baseCoin, type CalculatorInputs, type SetupView } from '@magnetary/shared';
import { useId, useState } from 'react';
import { CardIconButton, TrashIcon } from '../../../components/CardActions';
import { DANGER_PILL_CLASS, TILE_PILL_CLASS } from '../../../components/formControls';
import { LoadError, SkeletonRows } from '../../../components/parts';
import { useToast } from '../../../components/Toast';
import { formatDay } from '../../../lib/format';
import { useT } from '../../../lib/i18n';
import { zoneTime, zoneDate } from '../../../lib/today';
import { useAsked } from '../../../lib/useAsked';
import { useDeleteSetup, useSetups } from '../hooks';
import { TradeSheet, type TradeStart } from '../TradeSheet';
import { compute } from './compute';
import { figure, forExchange, percent, signedFigure } from './format';
import { messages } from './messages';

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
    <section aria-labelledby={titleId} aria-busy={setups.isPending} className="rounded-[26px] bg-white p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 id={titleId} className="text-base font-extrabold text-ink">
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
            className={DANGER_PILL_CLASS}
          >
            {asked ? t.clearAsked : t.clear}
          </button>
        )}
      </div>
      {setups.data !== undefined ? (
        <ul className="divide-y divide-ink/8">
          {setups.data.length === 0 && <li className="mt-1 text-sm text-ink/72">{t.setupsLine}</li>}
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

function SetupRow({ setup: { inputs, costs, createdAt }, deleting, onLoad, onLog, onDelete }: SetupRowProps) {
  const t = useT(messages);
  // With the costs it was kept with, so its figures never move.
  const { position, leverage } = compute(inputs, costs);
  const coin = baseCoin(inputs.symbol);
  const name = `${coin || t.noCoin} ${t.side[inputs.side]}`;
  const saved = new Date(createdAt);
  const figures: [label: string, value: string][] =
    position === null
      ? []
      : [
          [t.sizeShort, figure(position.size)],
          [t.stopShort, percent(position.stop.move)],
          [t.lossShort, signedFigure(-position.stop.net)],
          ...(position.target === null ? [] : [[t.profitShort, signedFigure(position.target.net)] as [string, string]]),
        ];
  const start: TradeStart = {
    symbol: coin,
    side: inputs.side,
    margin: position?.margin ? forExchange(position.margin) : '',
    // A result takes whole leverage only.
    leverage: leverage !== null && Number.isInteger(leverage) ? String(leverage) : '',
  };

  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-1 py-1.5">
      <div className="min-w-36">
        <p className="text-sm font-semibold text-ink">{name}</p>
        <p className="num num-public text-xs text-ink/72">
          {formatDay(zoneDate(saved))}, {zoneTime(saved)}
          {leverage !== null && ` · ${figure(leverage, 0, 2)}x`}
        </p>
      </div>
      <dl className="flex min-w-0 flex-1 flex-wrap gap-x-6 gap-y-1">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-ink/72">{label}</dt>
            <dd className="num text-sm font-bold text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={onLoad} className={TILE_PILL_CLASS}>
          {t.load}
        </button>
        <button type="button" onClick={() => onLog(start)} className={TILE_PILL_CLASS}>
          {t.logResult}
        </button>
        <CardIconButton label={t.remove(name)} disabled={deleting} onClick={onDelete}>
          <TrashIcon />
        </CardIconButton>
      </div>
    </li>
  );
}
