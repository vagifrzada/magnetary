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
import { CalculatorForm } from './CalculatorForm';
import { CostsSheet } from './CostsSheet';
import { messages } from './messages';
import { Alerts, LadderTile, SizeTile, TradeTile } from './Results';
import { Setups } from './Setups';
import { useCalculator } from './useCalculator';

/**
 * How big a futures position to open, from the money you can lose and the stop, with what it makes at the target. It
 * works from the trading balance as it is now, and the plan's daily loss limit warns here too.
 */
export function CalculatorPage() {
  const t = useT(messages);
  const toast = useToast();
  const { currency } = useCurrency();
  const today = useToday().date;
  const month = useTradingMonth(monthOf(today), currency).data;
  const balance = month?.balance.usdMinor ?? 0;
  const tradingBalance = balance > 0 ? usdInput(balance) : '';
  const calculator = useCalculator(tradingBalance);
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
        <button type="button" onClick={() => setCostsOpen(true)} className={PAGE_ACTION_CLASS}>
          {t.settings}
        </button>
      </TradingHeader>
      <div className="flex flex-col gap-2.5">
        <div className="grid items-start gap-2.5 lg:grid-cols-[21rem_minmax(0,1fr)] xl:grid-cols-[23rem_minmax(0,1fr)]">
          <CalculatorForm calculator={calculator} coins={coins} />
          <div className="flex min-w-0 flex-col gap-2.5">
            <SizeTile calculator={calculator} saving={save.isPending} onSave={saveSetup} />
            <Alerts
              calculator={calculator}
              dayLimit={dayLimitAlert(month, today, calculator.calculation.position?.stop.net ?? 0)}
            />
            <TradeTile calculator={calculator} />
            <LadderTile calculator={calculator} />
          </div>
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

/** Whether today's results leave room for this loss under the plan's daily limit; all in USD, as they were typed. */
function dayLimitAlert(month: TradingMonthView | undefined, today: string, loss: number) {
  const limit = month?.plan.dayLossLimitMinor ?? null;
  if (month === undefined || limit === null) return null;
  const net = month.trades.reduce((sum, trade) => (trade.date === today ? sum + trade.netMinor : sum), 0);
  const left = limit + net;
  const shownLimit = formatMoney(limit, 'USD');
  if (left <= 0) return { tone: 'danger' as const, text: tr(tradingMessages).stopToday(shownLimit) };
  if (Math.round(loss * 100) <= left) return null;
  return { tone: 'caution' as const, text: tr(messages).pastDayLimit(formatMoney(left, 'USD'), shownLimit) };
}
