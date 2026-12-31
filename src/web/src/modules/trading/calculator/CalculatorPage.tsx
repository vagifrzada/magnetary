import { formatMoney, monthOf, type TradingMonthView } from '@magnetary/shared';
import { useRef, useState } from 'react';
import { PAGE_ACTION_CLASS } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { useCurrency } from '../../../lib/currency';
import { tr, useT } from '../../../lib/i18n';
import { newId } from '../../../lib/newId';
import { useToday } from '../../../lib/useToday';
import { usdInput } from '../format';
import { useSaveSetup, useTradingMonth } from '../hooks';
import { messages as tradingMessages } from '../messages';
import { TradingHeader } from '../TradingHeader';
import { CostsSheet } from './CostsSheet';
import { messages } from './messages';
import { OrderTile } from './OrderTile';
import { ReadChartButton, useReadChart } from './ReadChart';
import { Setups } from './Setups';
import { TradeForm } from './TradeForm';
import { useCalculator } from './useCalculator';

/**
 * How big a futures position to open, from the amount at risk and the stop, with what it makes at the target: what is
 * typed on the left, the order on the right. It works from the trading balance as it is now, and the plan's daily loss
 * limit is the amount at risk until another is typed, and warns here too.
 */
export function CalculatorPage() {
  const t = useT(messages);
  const toast = useToast();
  const { currency } = useCurrency();
  const today = useToday().date;
  const month = useTradingMonth(monthOf(today), currency).data;
  const balance = month?.balance.usdMinor ?? 0;
  const tradingBalance = balance > 0 ? usdInput(balance) : '';
  const dayLimit = month?.plan.dayLossLimitMinor ?? 0;
  const calculator = useCalculator(tradingBalance, dayLimit > 0 ? usdInput(dayLimit) : '');
  const chart = useReadChart(calculator);
  const coins = month?.coins ?? [];
  const [costsOpen, setCostsOpen] = useState(false);
  const save = useSaveSetup();
  // Kept until a save works, so trying again can't keep the setup twice.
  const setupId = useRef(newId());

  function saveSetup() {
    save.mutate(
      { id: setupId.current, inputs: calculator.inputs, costs: calculator.costs },
      {
        onSuccess: () => {
          setupId.current = newId();
          toast(t.saved);
        },
        onError: (error: unknown) => {
          if (error instanceof ApiError && error.code === 'id_conflict') setupId.current = newId();
          toast(t.saveFailed, 'error');
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <TradingHeader title={tr(tradingMessages).calculator}>
        <ReadChartButton chart={chart} />
        <button
          type="button"
          aria-label={t.settings}
          title={t.settings}
          onClick={() => setCostsOpen(true)}
          className={`${PAGE_ACTION_CLASS} w-10 !px-0`}
        >
          <SlidersIcon />
        </button>
      </TradingHeader>
      <div className="@container/page flex flex-col gap-2.5">
        <div className="grid gap-2.5 @min-[58rem]/page:grid-cols-[minmax(0,1fr)_17.5rem] @min-[66rem]/page:grid-cols-[minmax(0,1fr)_19.5rem]">
          <TradeForm
            calculator={calculator}
            chart={chart}
            dayLimit={dayLimitWarning(month, today, calculator.calculation.risk ?? 0)}
          />
          <OrderTile calculator={calculator} saving={save.isPending} onSave={saveSetup} />
        </div>
        <Setups
          coins={coins}
          today={today}
          onLoad={(inputs) => {
            calculator.replace(inputs);
            window.scrollTo({ top: 0 });
            toast(t.loaded);
          }}
        />
      </div>
      <CostsSheet
        open={costsOpen}
        calculator={calculator}
        tradingBalance={tradingBalance}
        onClose={() => setCostsOpen(false)}
      />
    </div>
  );
}

/** A settings glyph: two sliders. */
function SlidersIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5" fill="none" stroke="currentColor">
      <g strokeWidth={1.75} strokeLinecap="round">
        <path d="M3 6h7M14 6h3M3 14h3M10 14h7" />
        <circle cx="12" cy="6" r="2" />
        <circle cx="8" cy="14" r="2" />
      </g>
    </svg>
  );
}

/**
 * Whether today's results leave room for this amount at risk under the plan's daily limit; all in USD. Fees that come on
 * top are left out, or the plan's own amount would always be past it.
 */
function dayLimitWarning(month: TradingMonthView | undefined, today: string, risk: number): string | null {
  const limit = month?.plan.dayLossLimitMinor ?? null;
  if (month === undefined || limit === null) return null;
  const net = month.trades.reduce((sum, trade) => (trade.date === today ? sum + trade.netMinor : sum), 0);
  const left = limit + net;
  const shownLimit = formatMoney(limit, 'USD');
  if (left <= 0) return tr(tradingMessages).stopToday(shownLimit);
  if (Math.round(risk * 100) <= left) return null;
  return tr(messages).pastDayLimit(formatMoney(left, 'USD'), shownLimit);
}
