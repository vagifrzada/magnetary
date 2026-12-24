import {
  baseCoin,
  MAX_LEVERAGE,
  MAX_TRADE_IMAGES,
  toMinor,
  TRADE_NOTE_MAX,
  type TradeSide,
  type TradeView,
} from '@magnetary/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { DatePicker } from '../../components/DatePicker';
import {
  AmountInput,
  Field,
  SaveAlert,
  SECONDARY_BUTTON_CLASS,
  Segmented,
  SubmitButton,
  TextArea,
  TextInput,
} from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { formatSignedMoney, formatSignedPercent } from '../../lib/format';
import { useT } from '../../lib/i18n';
import { amountMessage } from '../../lib/moneyInput';
import { newId } from '../../lib/newId';
import { describeDeleteError } from '../../lib/sheetErrors';
import { useAsked } from '../../lib/useAsked';
import { useFormErrors } from '../../lib/useFormErrors';
import { amountTone, readUsd, usdInput } from './format';
import { useDeleteTrade, useSaveTrade, type Picture } from './hooks';
import { ImagesField } from './images';
import { messages } from './messages';

type TradeSheetProps = {
  open: boolean;
  /** The day a new result goes on. */
  date: string;
  /** The result to edit, or null to add one. */
  trade: TradeView | null;
  /** The coins traded most, offered as shortcuts. */
  coins: string[];
  today: string;
  onClose: () => void;
};

/** Adds or edits a result: one trade, or one number for a whole day. */
export function TradeSheet({ open, trade, onClose, ...form }: TradeSheetProps) {
  const t = useT(messages);
  return (
    <BottomSheet open={open} onClose={onClose} title={trade === null ? t.addTrade : t.editTrade}>
      <TradeForms key={trade?.id ?? form.date} trade={trade} onDone={onClose} {...form} />
    </BottomSheet>
  );
}

/**
 * Save and add another starts an empty form, on the same day and with the same choice of what to log. This lives inside
 * the sheet, so the next opening starts over.
 */
function TradeForms(form: Omit<TradeSheetProps, 'open' | 'onClose'> & { onDone: () => void }) {
  const [round, setRound] = useState({ at: 0, date: form.date, whole: false });
  return (
    <TradeForm
      key={round.at}
      {...form}
      date={round.date}
      startWhole={round.whole}
      again={round.at > 0}
      onAnother={(date, whole) => setRound(({ at }) => ({ at: at + 1, date, whole }))}
    />
  );
}

const FIELDS = ['symbol', 'side', 'pnl', 'date', 'fee', 'margin', 'leverage', 'note', 'images'];

type TradeFormProps = Omit<TradeSheetProps, 'open' | 'onClose'> & {
  startWhole: boolean;
  /** This form took the place of one just saved, so it takes the focus itself (the sheet only does on opening). */
  again: boolean;
  onDone: () => void;
  onAnother: (date: string, whole: boolean) => void;
};

function TradeForm({ date: startDate, trade, coins, today, startWhole, again, onDone, onAnother }: TradeFormProps) {
  const t = useT(messages);
  const toast = useToast();
  const [whole, setWhole] = useState(trade === null ? startWhole : trade.symbol === null);
  const [symbol, setSymbol] = useState(trade?.symbol ?? '');
  const [side, setSide] = useState<TradeSide>(trade?.side ?? 'long');
  const [lost, setLost] = useState(trade !== null && trade.pnlMinor < 0);
  const [amount, setAmount] = useState(trade === null ? '' : usdInput(Math.abs(trade.pnlMinor)));
  const [date, setDate] = useState(trade?.date ?? startDate);
  const [fee, setFee] = useState(trade?.feeMinor ? usdInput(trade.feeMinor) : '');
  const [margin, setMargin] = useState(trade?.marginMinor ? usdInput(trade.marginMinor) : '');
  const [leverage, setLeverage] = useState(trade?.leverage ? String(trade.leverage) : '');
  const [note, setNote] = useState(trade?.note ?? '');
  const [pictures, setPictures] = useState<Picture[]>(() => (trade?.imageIds ?? []).map((id) => ({ id })));
  // The id belongs to this opening of the form, not to one request, so a retry cannot add the result twice.
  const [id, setId] = useState(() => trade?.id ?? newId());
  const save = useSaveTrade(trade);
  const remove = useDeleteTrade();
  const errors = useFormErrors(save, FIELDS, {
    future_date: { message: t.futureDate, field: 'date' },
    id_conflict: { message: t.earlierTry },
    not_found: { message: t.gone },
    image_type: { message: t.imageUnusable, field: 'images' },
    image_too_large: { message: t.imageUnusable, field: 'images' },
    too_many_images: { message: t.tooManyImages(MAX_TRADE_IMAGES), field: 'images' },
    storage_unavailable: { message: t.imagesNotSaved, field: 'images' },
  });
  const [asked, setAsked] = useAsked();
  // Refs, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  const another = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const busy = save.isPending || remove.isPending;

  useEffect(() => {
    if (again) form.current?.querySelector<HTMLElement>('[data-autofocus], [inputmode="decimal"]')?.focus();
  }, [again]);

  /** What the fields hold, each null when it is no amount; an empty optional field is none. */
  const size = readUsd(amount);
  const fees = fee.trim() === '' ? '0.00' : readUsd(fee);
  const put = margin.trim() === '' ? null : readUsd(margin);
  const net = size === null || fees === null ? null : (lost ? -toMinor(size) : toMinor(size)) - toMinor(fees);

  function change(field: string, set: (value: string) => void) {
    return (value: string) => {
      set(value);
      errors.changed(field);
    };
  }

  /** A typed minus sign means a loss. */
  function changeAmount(value: string) {
    const minus = /^\s*[-−]/.test(value);
    if (minus) setLost(true);
    change('pnl', setAmount)(minus ? value.replace(/^\s*[-−]/, '') : value);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const more = another.current;
    another.current = false;
    if (sending.current || busy) return;
    const found: Record<string, string> = {};
    const times = leverage.trim() === '' ? null : Number(leverage.trim().replace(/[x×]$/i, ''));
    if (size === null) found.pnl = amountMessage();
    if (fees === null) found.fee = amountMessage();
    if (!whole) {
      if (baseCoin(symbol) === '') found.symbol = t.coinMissing;
      if (margin.trim() !== '' && (put === null || toMinor(put) === 0)) found.margin = t.positiveAmount;
      if (times !== null && !(Number.isInteger(times) && times >= 1 && times <= MAX_LEVERAGE))
        found.leverage = t.leverageInvalid;
    }
    if (!errors.check(found) || size === null || fees === null) return;

    const body = {
      date,
      symbol: whole ? null : symbol,
      side: whole ? null : side,
      pnl: lost && toMinor(size) !== 0 ? `-${size}` : size,
      fee: fees,
      margin: whole ? null : put,
      leverage: whole ? null : times,
      note: note.trim(),
    };
    sending.current = true;
    save.mutate(
      { id, body, pictures },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast(t.saved);
          if (more) onAnother(date, whole);
          else onDone();
        },
        onError: (error: unknown) => {
          // The server knows this id with other contents: the next save is a new result.
          if (error instanceof ApiError && error.code === 'id_conflict') setId(newId());
        },
      },
    );
  }

  /** Deleting takes two taps: the first asks, and the question lapses after 3 seconds. */
  function pressDelete(shown: TradeView) {
    if (busy) return;
    setAsked(!asked);
    if (!asked) {
      remove.reset();
      return;
    }
    remove.mutate(shown.id, {
      onSuccess: () => {
        toast(t.removed);
        onDone();
      },
    });
  }

  return (
    <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Segmented
        legend={t.whatToLog}
        value={whole ? 'day' : 'trade'}
        onChange={(value) => setWhole(value === 'day')}
        options={[
          { value: 'trade', label: t.oneTrade },
          { value: 'day', label: t.wholeDay },
        ]}
      />
      {!whole && (
        <>
          <Field label={t.coin} hint={t.coinHint} error={errors.fieldError('symbol')}>
            {(control) => (
              <TextInput
                {...control}
                {...(trade === null && { 'data-autofocus': '' })}
                type="text"
                value={symbol}
                onChange={(event) => change('symbol', setSymbol)(event.target.value)}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={40}
              />
            )}
          </Field>
          {coins.length > 0 && (
            <div role="group" aria-label={t.usualCoins} className="-mt-2 flex flex-wrap gap-1.5">
              {coins.map((coin) => {
                const picked = baseCoin(symbol) === coin;
                return (
                  <button
                    key={coin}
                    type="button"
                    aria-pressed={picked}
                    onClick={() => change('symbol', setSymbol)(coin)}
                    className={`min-h-11 rounded-full px-3.5 text-sm font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal ${
                      picked ? 'bg-ink text-white' : 'bg-mist text-ink'
                    }`}
                  >
                    {coin}
                  </button>
                );
              })}
            </div>
          )}
          <Segmented
            legend={t.direction}
            value={side}
            onChange={(value) => setSide(value === 'short' ? 'short' : 'long')}
            options={[
              { value: 'long', label: t.side.long, emoji: '📈' },
              { value: 'short', label: t.side.short, emoji: '📉' },
            ]}
          />
        </>
      )}
      <Segmented
        legend={t.outcome}
        value={lost ? 'loss' : 'profit'}
        onChange={(value) => setLost(value === 'loss')}
        options={[
          { value: 'profit', label: t.profit, emoji: '💰' },
          { value: 'loss', label: t.loss, emoji: '💸' },
        ]}
      />
      <Field label={lost ? t.lossAmount : t.profitAmount} error={errors.fieldError('pnl')}>
        {(control) => <AmountInput {...control} value={amount} onChange={changeAmount} currency="USD" />}
      </Field>
      <Field label={t.date} error={errors.fieldError('date')}>
        {(control) => <DatePicker {...control} value={date} onChange={change('date', setDate)} max={today} />}
      </Field>
      <Field label={t.fees} hint={t.feesHint} error={errors.fieldError('fee')}>
        {(control) => <AmountInput {...control} value={fee} onChange={change('fee', setFee)} currency="USD" />}
      </Field>
      {!whole && (
        <div className="grid grid-cols-2 gap-3">
          <Field label={t.margin} error={errors.fieldError('margin')}>
            {(control) => (
              <AmountInput {...control} value={margin} onChange={change('margin', setMargin)} currency="USD" />
            )}
          </Field>
          <Field label={t.leverage} hint="×" error={errors.fieldError('leverage')}>
            {(control) => (
              <TextInput
                {...control}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={leverage}
                onChange={(event) => change('leverage', setLeverage)(event.target.value)}
                className="num"
              />
            )}
          </Field>
        </div>
      )}
      <Field label={t.tradeNote} hint={t.tradeNoteHint} error={errors.fieldError('note')}>
        {(control) => (
          <TextArea
            {...control}
            value={note}
            onChange={(event) => change('note', setNote)(event.target.value)}
            maxLength={TRADE_NOTE_MAX}
          />
        )}
      </Field>
      <ImagesField
        pictures={pictures}
        onChange={(change) => {
          setPictures(change);
          errors.changed('images');
        }}
        error={errors.fieldError('images')}
        disabled={busy}
      />
      {net !== null && (
        <p className="flex flex-wrap items-baseline gap-x-2 rounded-2xl bg-mist px-4 py-3 text-sm text-ink">
          {t.afterFees}
          <span className={`num text-lg font-extrabold ${amountTone(net)}`}>{formatSignedMoney(net, 'USD')}</span>
          {!whole && put !== null && toMinor(put) > 0 && (
            <span className="num text-ink/72">{t.onMargin(formatSignedPercent(net / toMinor(put)))}</span>
          )}
        </p>
      )}
      <SubmitButton pending={save.isPending} label={t.save} pendingLabel={t.saving} disabled={busy} />
      <SaveAlert message={errors.general} />
      {trade === null ? (
        <button
          type="submit"
          disabled={busy}
          onClick={() => {
            another.current = true;
          }}
          className={SECONDARY_BUTTON_CLASS}
        >
          {t.saveAndAnother}
        </button>
      ) : (
        <>
          <button
            type="button"
            onClick={() => pressDelete(trade)}
            disabled={busy}
            className={`h-12 w-full rounded-full border text-base font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-pomegranate disabled:opacity-60 ${
              asked
                ? 'border-pomegranate bg-pomegranate text-white'
                : 'border-pomegranate/60 text-pomegranate active:bg-pomegranate/10'
            }`}
          >
            {remove.isPending ? t.removing : asked ? t.tapAgain : t.remove}
          </button>
          <SaveAlert message={remove.isError ? describeDeleteError(remove.error) : null} />
        </>
      )}
    </form>
  );
}
