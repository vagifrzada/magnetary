import { formatMoney, monthOf, type TradingBalanceView } from '@magnetary/shared';
import { useState, type FormEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { CARD_ACTIONS_CLASS, CardIconButton, PencilIcon } from '../../components/CardActions';
import { AmountInput, Field, SaveAlert, SubmitButton } from '../../components/formControls';
import { TileFrame } from '../../components/Tile';
import { useToast } from '../../components/Toast';
import { useCurrency } from '../../lib/currency';
import { formatMonthName, formatSignedMoney } from '../../lib/format';
import { useT } from '../../lib/i18n';
import { useFormErrors } from '../../lib/useFormErrors';
import { useToday } from '../../lib/useToday';
import { readUsd, usdInput } from './format';
import { useSetBalance, useTradingMonth } from './hooks';
import { messages } from './messages';

const darkTone = (minor: number) => (minor < 0 ? 'text-loss' : minor > 0 ? 'text-gain' : 'text-white');

/**
 * What the trading account holds now, with the profit of this week, this month and this year. It is always as of today,
 * so it stays put while the calendar goes through other months.
 */
export function BalanceCard() {
  const t = useT(messages);
  const { currency } = useCurrency();
  const month = monthOf(useToday().date);
  const view = useTradingMonth(month, currency).data;
  const [open, setOpen] = useState(false);
  if (view === undefined) return null;

  const { balance } = view;
  const shown = balance.minor === null ? null : formatMoney(balance.minor, view.currency);
  const profits = [
    { label: t.thisWeek, minor: balance.weekMinor },
    { label: formatMonthName(month), minor: balance.monthMinor },
    { label: month.slice(0, 4), minor: balance.yearMinor },
  ];

  return (
    <>
      <TileFrame title={t.balance} tone="teal">
        <div className={`absolute top-3.5 right-3.5 ${CARD_ACTIONS_CLASS}`}>
          <CardIconButton label={t.setBalance} tone="dark" onClick={() => setOpen(true)}>
            <PencilIcon />
          </CardIconButton>
        </div>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-x-10 gap-y-3 lg:pr-12">
          {shown === null ? (
            <p className="max-w-sm text-sm">{t.noBalance}</p>
          ) : (
            <p
              className={`num leading-tight font-extrabold tracking-[-0.02em] ${shown.length > 12 ? 'text-[30px]' : 'text-[38px]'}`}
            >
              {shown}
            </p>
          )}
          <dl className="flex flex-wrap gap-x-8 gap-y-2">
            {profits.map(({ label, minor }) => (
              <div key={label}>
                <dt className="text-xs font-semibold text-white/75">{label}</dt>
                <dd className={`num text-lg leading-tight font-extrabold ${darkTone(minor)}`}>
                  {formatSignedMoney(minor, view.currency)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </TileFrame>
      <BottomSheet open={open} onClose={() => setOpen(false)} title={t.setBalance}>
        <BalanceForm balance={balance} onDone={() => setOpen(false)} />
      </BottomSheet>
    </>
  );
}

/** What the exchange shows, in USD. The difference moves the balance only, never the profit. */
function BalanceForm({ balance, onDone }: { balance: TradingBalanceView; onDone: () => void }) {
  const t = useT(messages);
  const toast = useToast();
  const save = useSetBalance();
  const errors = useFormErrors(save, ['balance']);
  const [value, setValue] = useState(() =>
    balance.usdMinor === null || balance.usdMinor < 0 ? '' : usdInput(balance.usdMinor),
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const amount = readUsd(value);
    if (!errors.check(amount === null ? { balance: t.balanceInvalid } : {}) || amount === null) return;
    save.mutate(
      { balance: amount },
      {
        onSuccess: () => {
          toast(t.balanceSaved);
          onDone();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <p className="text-sm text-ink/72">{t.setBalanceLine}</p>
      <Field label={t.balance} error={errors.fieldError('balance')}>
        {(control) => (
          <AmountInput
            {...control}
            value={value}
            onChange={(next) => {
              setValue(next);
              errors.changed('balance');
            }}
            currency="USD"
          />
        )}
      </Field>
      <SubmitButton pending={save.isPending} label={t.save} pendingLabel={t.saving} />
      <SaveAlert message={errors.general} />
    </form>
  );
}
