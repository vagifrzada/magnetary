import { formatMoney, type TradeView, type TradingMonthView } from '@magnetary/shared';
import { NoteChip } from '../../components/NoteChip';
import { NoteEditor } from '../../components/NoteEditor';
import { PlusIcon, TILE_PILL_CLASS } from '../../components/formControls';
import { formatDayHeading, formatSignedMoney, formatSignedPercent } from '../../lib/format';
import { useT } from '../../lib/i18n';
import { amountTone } from './format';
import { useSaveTradingNote } from './hooks';
import { Thumbnails } from './images';
import { messages } from './messages';

type DayPanelProps = {
  data: TradingMonthView;
  date: string;
  today: string;
  onAdd: () => void;
  onEdit: (trade: TradeView) => void;
};

/** The chosen day: what it came to, its results (a tap edits one), the loss limit's warning and the day's note. */
export function DayPanel({ data, date, today, onAdd, onEdit }: DayPanelProps) {
  const t = useT(messages);
  const saveNote = useSaveTradingNote();
  const day = data.days.find((one) => one.date === date);
  const trades = data.trades.filter((trade) => trade.date === date);
  const limit = data.plan.dayLossLimitMinor;

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <section aria-labelledby="trading-day" className="rounded-[26px] bg-white p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="trading-day" className="text-sm font-semibold text-ink/72">
              {formatDayHeading(date)}
            </h2>
            <p className={`num text-[26px] leading-tight font-extrabold ${amountTone(day?.netMinor ?? 0)}`}>
              {formatSignedMoney(day?.netMinor ?? 0, data.currency)}
            </p>
          </div>
          <button type="button" onClick={onAdd} className={TILE_PILL_CLASS}>
            <PlusIcon />
            {t.addTrade}
          </button>
        </div>
        {day?.overLimit && limit !== null && (
          <p className="num mt-3 rounded-2xl bg-blush px-3.5 py-2.5 text-sm font-semibold text-ink">
            {(date === today ? t.stopToday : t.stopThatDay)(formatMoney(limit, 'USD'))}
          </p>
        )}
        {trades.length === 0 ? (
          <p className="mt-3 text-sm text-ink">{date === today ? t.nothingToday : t.nothingThatDay}</p>
        ) : (
          <ul className="-mx-2 mt-2">
            {trades.map((trade) => (
              <li key={trade.id}>
                <TradeRow trade={trade} onEdit={onEdit} />
                {trade.imageIds.length > 0 && (
                  <div className="px-2 pb-2">
                    <Thumbnails pictures={trade.imageIds.map((id) => ({ id }))} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label={t.note} className="rounded-[26px] bg-white p-4">
        <NoteEditor
          key={date}
          saved={data.notes.find((note) => note.date === date)?.body ?? ''}
          label={t.note}
          placeholder={t.notePlaceholder}
          heading={<h2 className="text-base font-extrabold text-ink">{t.note}</h2>}
          onSave={(body, options) => saveNote.mutate({ date, body, keepalive: options?.keepalive })}
        />
      </section>
    </div>
  );
}

/** One result in USD, as it was typed. */
function TradeRow({ trade, onEdit }: { trade: TradeView; onEdit: (trade: TradeView) => void }) {
  const t = useT(messages);
  const name = trade.symbol ?? t.wholeDay;
  const amount = formatSignedMoney(trade.netMinor, 'USD');
  const details = [
    ...(trade.side === null ? [] : [t.side[trade.side]]),
    ...(trade.leverage === null ? [] : [t.leverageShort(trade.leverage)]),
    ...(trade.marginMinor === null ? [] : [t.onMargin(formatSignedPercent(trade.netMinor / trade.marginMinor))]),
  ].join(' · ');

  return (
    <button
      type="button"
      aria-label={t.editResult(name, amount)}
      onClick={() => onEdit(trade)}
      className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-2 py-2 text-left outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-semibold text-ink">{name}</span>
        {details !== '' && <span className="num num-public block truncate text-xs text-ink/72">{details}</span>}
        {trade.note !== '' && (
          <span className="mt-1 flex">
            <NoteChip>{trade.note}</NoteChip>
          </span>
        )}
      </span>
      <span className={`num shrink-0 text-base font-bold ${amountTone(trade.netMinor)}`}>{amount}</span>
    </button>
  );
}
