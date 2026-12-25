import { formatMoney, type TradeView, type TradingMonthView } from '@magnetary/shared';
import type { ReactNode } from 'react';
import { Markdown } from '../../components/Markdown';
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

/** The chosen day beside the calendar: its results with their images, and the day's note to write. */
export function DayPanel({ data, date, today, onAdd, onEdit }: DayPanelProps) {
  const t = useT(messages);
  const saveNote = useSaveTradingNote();

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <section aria-labelledby="trading-day" className="rounded-[26px] bg-white p-4">
        <DayResults
          data={data}
          date={date}
          today={today}
          heading={
            <h2 id="trading-day" className="text-sm font-semibold text-ink/72">
              {formatDayHeading(date)}
            </h2>
          }
          onAdd={onAdd}
          onEdit={onEdit}
        />
      </section>
      <section aria-label={t.note} className="rounded-[26px] bg-white p-4">
        <NoteEditor
          key={date}
          saved={noteOf(data, date)}
          label={t.note}
          placeholder={t.notePlaceholder}
          heading={<h2 className="text-base font-extrabold text-ink">{t.note}</h2>}
          onSave={(body, options) => saveNote.mutate({ date, body, keepalive: options?.keepalive })}
        />
      </section>
    </div>
  );
}

/**
 * The day under the sheet's form: its total and results, to open another one or a new one in the form, and its note.
 * The note is only shown, as its editor is on the page behind: two of them would save over each other.
 */
export function DayInfo({ editing, ...day }: DayPanelProps & { editing: TradeView | null }) {
  const t = useT(messages);
  const note = noteOf(day.data, day.date);

  return (
    <div className="mt-6 grid gap-5 border-t border-ink/10 pt-5 md:grid-cols-2 md:gap-x-10">
      <section aria-label={t.dayTotal} className="min-w-0">
        <DayResults
          {...day}
          editing={editing}
          heading={<h3 className="text-sm font-semibold text-ink/72">{t.dayTotal}</h3>}
        />
      </section>
      {note !== '' && (
        <section aria-label={t.note} className="min-w-0">
          <h3 className="mb-2 text-sm font-semibold text-ink/72">{t.note}</h3>
          <Markdown source={note} />
        </section>
      )}
    </div>
  );
}

function noteOf(data: TradingMonthView, date: string): string {
  return data.notes.find((note) => note.date === date)?.body ?? '';
}

type DayResultsProps = DayPanelProps & {
  heading: ReactNode;
  /** In the sheet: the result its form has, or null while it adds one. The form shows its images. */
  editing?: TradeView | null;
};

/** What a day came to, the loss limit's warning and its results (a tap edits one). */
function DayResults({ data, date, today, heading, editing, onAdd, onEdit }: DayResultsProps) {
  const t = useT(messages);
  const day = data.days.find((one) => one.date === date);
  const trades = data.trades.filter((trade) => trade.date === date);
  const limit = data.plan.dayLossLimitMinor;

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {heading}
          <p className={`num text-[26px] leading-tight font-extrabold ${amountTone(day?.netMinor ?? 0)}`}>
            {formatSignedMoney(day?.netMinor ?? 0, data.currency)}
          </p>
        </div>
        {editing !== null && (
          <button type="button" onClick={onAdd} className={TILE_PILL_CLASS}>
            <PlusIcon />
            {t.addTrade}
          </button>
        )}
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
              <TradeRow trade={trade} current={trade.id === editing?.id} onEdit={onEdit} />
              {editing === undefined && trade.imageIds.length > 0 && (
                <div className="px-2 pb-2">
                  <Thumbnails pictures={trade.imageIds.map((id) => ({ id }))} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

type TradeRowProps = {
  trade: TradeView;
  /** The form above has it open. */
  current: boolean;
  onEdit: (trade: TradeView) => void;
};

/** One result in USD, as it was typed. */
function TradeRow({ trade, current, onEdit }: TradeRowProps) {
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
      aria-current={current || undefined}
      onClick={() => onEdit(trade)}
      className={`flex min-h-12 w-full items-center gap-3 rounded-2xl px-2 py-2 text-left outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal ${current ? 'bg-mist' : ''}`}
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
