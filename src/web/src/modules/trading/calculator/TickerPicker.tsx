import { baseCoin } from '@magnetary/shared';
import { useId, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { TrashIcon } from '../../../components/CardActions';
import { useToast } from '../../../components/Toast';
import { useCurrency } from '../../../lib/currency';
import { useT } from '../../../lib/i18n';
import { useSaveSettings, useSettings } from '../../../lib/me';
import { useTradingStats } from '../hooks';
import { messages } from './messages';

/** As many as the settings keep. */
const MOST = 200;

type Ticker = { name: string; trades: number };

type TickerPickerProps = { value: string; onPick: (ticker: string) => void };

/**
 * The trade's ticker, large; a tap opens the person's own to search: the ones added here, then every coin they logged a
 * trade of, the most traded first. A name that is not there yet can be added; it is kept in their settings.
 */
export function TickerPicker({ value, onPick }: TickerPickerProps) {
  const t = useT(messages);
  const [open, setOpen] = useState(false);
  const ticker = baseCoin(value);

  return (
    <div
      className="relative min-w-0"
      onBlur={(event: FocusEvent<HTMLDivElement>) => {
        // While another window is in front, the field still counts as the active one, and the list waits for it.
        const { currentTarget, relatedTarget } = event;
        if (!currentTarget.contains(relatedTarget) && !currentTarget.contains(document.activeElement)) setOpen(false);
      }}
    >
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ticker === '' ? t.findTicker : `${t.ticker}: ${ticker}`}
        // The field keeps the focus, so this tap closes the list rather than opening it again.
        onMouseDown={(event) => open && event.preventDefault()}
        onClick={() => setOpen(!open)}
        className={`-ml-3 flex h-12 max-w-[calc(100%+0.75rem)] items-center gap-1.5 rounded-2xl px-3 text-ink outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal ${
          ticker === '' ? 'text-lg font-semibold' : 'text-[30px] font-extrabold tracking-[-0.02em]'
        }`}
      >
        <span className="truncate">{ticker || t.ticker}</span>
        <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5 shrink-0 text-ink/72">
          <path
            d="m5.5 8 4.5 4.5L14.5 8"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {open && (
        <TickerList
          onPick={(name) => {
            onPick(name);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function TickerList({ onPick, onClose }: { onPick: (ticker: string) => void; onClose: () => void }) {
  const t = useT(messages);
  const toast = useToast();
  const { currency } = useCurrency();
  const stats = useTradingStats('all', null, currency);
  const { tickers: added } = useSettings().settings;
  const save = useSaveSettings();
  const listId = useId();
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState(0);

  const traded: Ticker[] = (stats.data?.coins ?? [])
    .map(({ symbol, results }) => ({ name: symbol, trades: results }))
    .sort((a, b) => b.trades - a.trades);
  const own = added.filter((name) => !traded.some((coin) => coin.name === name)).map((name) => ({ name, trades: 0 }));
  const all = [...own, ...traded];
  const query = baseCoin(text).slice(0, 20);
  const matches = all.filter(({ name }) => name.includes(query));
  const isNew = query !== '' && !all.some(({ name }) => name === query);
  const count = matches.length + (isNew ? 1 : 0);

  function keep(tickers: string[]) {
    save({ tickers }).catch(() => toast(t.tickersFailed, 'error'));
  }

  function pick(at: number) {
    const match = matches[at];
    if (match !== undefined) return onPick(match.name);
    if (!isNew) return;
    keep([query, ...added].slice(0, MOST));
    onPick(query);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') pick(chosen);
    else if (event.key === 'Escape') onClose();
    else if (event.key === 'ArrowDown') setChosen(Math.min(chosen + 1, count - 1));
    else if (event.key === 'ArrowUp') setChosen(Math.max(chosen - 1, 0));
    else return;
    event.preventDefault();
  }

  const option = (at: number) => ({
    id: `${listId}-${at}`,
    role: 'option',
    'aria-selected': at === chosen,
    onClick: () => pick(at),
    onMouseMove: () => at !== chosen && setChosen(at),
    className: `flex min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 rounded-xl px-3 text-sm font-bold ${
      at === chosen ? 'bg-mist' : ''
    }`,
  });

  return (
    <div className="absolute top-14 -left-3 z-20 w-72 max-w-[calc(100vw-3rem)] rounded-[22px] bg-white p-2 text-ink shadow-[0_18px_48px_-18px_color-mix(in_oklab,var(--color-scrim)_45%,transparent)] ring-1 ring-ink/10">
      <input
        type="text"
        role="combobox"
        aria-label={t.findTicker}
        aria-expanded
        aria-controls={listId}
        aria-activedescendant={count > 0 ? `${listId}-${chosen}` : undefined}
        autoFocus
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setChosen(0);
        }}
        onKeyDown={onKeyDown}
        placeholder={t.findTicker}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={40}
        className="h-11 w-full rounded-xl bg-mist px-3 text-base text-ink placeholder:text-ink/72 focus:outline-2 focus:-outline-offset-2 focus:outline-teal"
      />
      {/* A press in the list leaves the focus in the field, so the list stays open for it. */}
      <ul
        id={listId}
        role="listbox"
        aria-label={t.ticker}
        onMouseDown={(event) => event.preventDefault()}
        className="mt-1.5 max-h-66 overflow-y-auto"
      >
        {matches.map(({ name, trades }, at) => (
          <li key={name} role="none" className="flex items-center">
            <div {...option(at)}>
              <span className="truncate">{name}</span>
              {trades > 0 && <span className="text-xs font-normal text-ink/72">{t.trades(trades)}</span>}
            </div>
            {trades === 0 && (
              <button
                type="button"
                tabIndex={-1}
                aria-label={t.removeTicker(name)}
                title={t.removeTicker(name)}
                onClick={() => keep(added.filter((other) => other !== name))}
                className="grid size-11 shrink-0 place-items-center rounded-full text-ink/72"
              >
                <TrashIcon />
              </button>
            )}
          </li>
        ))}
        {isNew && (
          <li role="none" className="flex text-teal">
            <div {...option(matches.length)}>{t.addTicker(query)}</div>
          </li>
        )}
        {count === 0 && <li className="px-3 py-2.5 text-sm text-ink/72">{t.noTickers}</li>}
      </ul>
    </div>
  );
}
