import type { AccountView, CryptoMoveCreate } from '@board/shared';
import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { BottomSheet } from '../../components/BottomSheet';
import { SaveAlert, SelectField, SubmitButton, TextField } from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { parseAmountInput } from '../../lib/moneyInput';
import { bakuDate } from '../../lib/today';
import { useFormErrors } from '../../lib/useFormErrors';
import { accountLabel } from '../board/PayBillSheet';
import { useCryptoMove, useTransfer } from './hooks';

type MoveMoneySheetProps = {
  open: boolean;
  onClose: () => void;
  /** The accounts that can take part; archived ones are left out by the caller. */
  accounts: AccountView[];
};

/** Money moving between two accounts, or between an account and a crypto wallet held elsewhere. */
export function MoveMoneySheet({ open, onClose, accounts }: MoveMoneySheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title="Move money">
      <MoveMoneyTabs accounts={accounts} onSaved={onClose} />
    </BottomSheet>
  );
}

const TABS = [
  { id: 'between', label: 'Between accounts' },
  { id: 'from-crypto', label: 'From crypto' },
  { id: 'to-crypto', label: 'To crypto' },
] as const;

type TabId = (typeof TABS)[number]['id'];

const KNOWN = {
  account_archived: { message: 'This account is archived.' },
  not_found: { message: 'That account no longer exists.' },
};
const AMOUNT_ERROR = 'Enter an amount like 12.50.';

function MoveMoneyTabs({ accounts, onSaved }: { accounts: AccountView[]; onSaved: () => void }) {
  const [selected, setSelected] = useState<TabId>('between');
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const baseId = useId();
  const panelId = `${baseId}-panel`;

  function select(index: number) {
    setSelected(TABS[index]!.id);
    tabRefs.current[index]?.focus();
  }

  // Arrow keys, Home and End move between the tabs; only the selected one is in the tab order.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = TABS.findIndex((tab) => tab.id === selected);
    const last = TABS.length - 1;
    const target = {
      ArrowRight: current === last ? 0 : current + 1,
      ArrowLeft: current === 0 ? last : current - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    select(target);
  }

  return (
    <>
      <div
        role="tablist"
        aria-label="Kind of move"
        onKeyDown={onKeyDown}
        className="flex h-12 gap-1 rounded-full border border-caspian/55 bg-surface p-1"
      >
        {TABS.map((tab, index) => {
          const active = tab.id === selected;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`${baseId}-${tab.id}`}
              aria-selected={active}
              aria-controls={active ? panelId : undefined}
              tabIndex={active ? 0 : -1}
              onClick={() => setSelected(tab.id)}
              className={`-my-1 flex-auto whitespace-nowrap rounded-full border-y-4 border-transparent bg-clip-padding px-1.5 text-[13px] font-medium outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian ${
                active ? 'bg-caspian text-surface' : 'text-ink'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={panelId} aria-labelledby={`${baseId}-${selected}`} className="mt-5">
        {selected === 'between' && <TransferTab accounts={accounts} onSaved={onSaved} />}
        {selected === 'from-crypto' && (
          <CryptoTab direction="from_crypto" accounts={accounts} onSaved={onSaved} />
        )}
        {selected === 'to-crypto' && (
          <CryptoTab direction="to_crypto" accounts={accounts} onSaved={onSaved} />
        )}
      </div>
    </>
  );
}

type TabProps = { accounts: AccountView[]; onSaved: () => void };

function TransferTab({ accounts, onSaved }: TabProps) {
  if (accounts.length < 2) {
    return (
      <p className="text-base text-ink">Add a second account to move money between accounts.</p>
    );
  }
  return <TransferForm accounts={accounts} onSaved={onSaved} />;
}

const TRANSFER_FIELDS = ['fromAccountId', 'toAccountId', 'amountOut', 'amountIn'];

function TransferForm({ accounts, onSaved }: TabProps) {
  const [fromId, setFromId] = useState(accounts[0]!.id);
  const [toId, setToId] = useState(accounts[1]!.id);
  const [sent, setSent] = useState('');
  const [received, setReceived] = useState('');
  const transfer = useTransfer();
  const errors = useFormErrors(transfer, TRANSFER_FIELDS, KNOWN);
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

  const from = accounts.find((account) => account.id === fromId) ?? accounts[0]!;
  // The account money leaves is never offered as the one it arrives in.
  const targets = accounts.filter((account) => account.id !== from.id);
  const to = targets.find((account) => account.id === toId) ?? targets[0]!;
  const sameCurrency = from.currency === to.currency;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const amountOut = parseAmountInput(sent);
    const amountIn = sameCurrency ? amountOut : parseAmountInput(received);
    const found: Record<string, string> = {};
    if (amountOut === null) found.amountOut = AMOUNT_ERROR;
    if (amountIn === null) found.amountIn = AMOUNT_ERROR;
    errors.check(found);
    if (amountOut === null || amountIn === null) return;

    sending.current = true;
    transfer.mutate(
      { fromAccountId: from.id, toAccountId: to.id, amountOut, amountIn, date: bakuDate() },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast('Transfer saved');
          onSaved();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <SelectField
        label="From"
        value={from.id}
        onChange={(value) => {
          setFromId(value);
          errors.changed('fromAccountId');
        }}
        options={accounts.map((account) => ({ value: account.id, label: accountLabel(account) }))}
        error={errors.fieldError('fromAccountId')}
      />
      <SelectField
        label="To"
        value={to.id}
        onChange={(value) => {
          setToId(value);
          errors.changed('toAccountId');
        }}
        options={targets.map((account) => ({ value: account.id, label: accountLabel(account) }))}
        error={errors.fieldError('toAccountId')}
      />
      <TextField
        label={sameCurrency ? 'Amount' : 'Sent'}
        value={sent}
        onChange={(value) => {
          setSent(value);
          errors.changed('amountOut');
          if (sameCurrency) errors.changed('amountIn');
        }}
        hint={from.currency}
        error={
          errors.fieldError('amountOut') ?? (sameCurrency ? errors.fieldError('amountIn') : null)
        }
        inputMode="decimal"
        numeric
      />
      {!sameCurrency && (
        <TextField
          label="Received"
          value={received}
          onChange={(value) => {
            setReceived(value);
            errors.changed('amountIn');
          }}
          hint={to.currency}
          error={errors.fieldError('amountIn')}
          inputMode="decimal"
          numeric
        />
      )}
      <SubmitButton pending={transfer.isPending} label="Save" pendingLabel="Saving…" />
      <SaveAlert message={errors.general} />
    </form>
  );
}

const CRYPTO_FIELDS = ['accountId', 'amount'];

function CryptoTab({
  direction,
  accounts,
  onSaved,
}: TabProps & { direction: CryptoMoveCreate['direction'] }) {
  const [accountId, setAccountId] = useState(accounts[0]!.id);
  const [typed, setTyped] = useState('');
  const move = useCryptoMove();
  const errors = useFormErrors(move, CRYPTO_FIELDS, KNOWN);
  const toast = useToast();
  const sending = useRef(false);
  const account = accounts.find((candidate) => candidate.id === accountId) ?? accounts[0]!;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const amount = parseAmountInput(typed);
    errors.check(amount === null ? { amount: AMOUNT_ERROR } : {});
    if (amount === null) return;

    sending.current = true;
    move.mutate(
      { accountId: account.id, direction, amount, date: bakuDate() },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast('Saved');
          onSaved();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <SelectField
        label={direction === 'from_crypto' ? 'To account' : 'From account'}
        value={account.id}
        onChange={(value) => {
          setAccountId(value);
          errors.changed('accountId');
        }}
        options={accounts.map((option) => ({ value: option.id, label: accountLabel(option) }))}
        error={errors.fieldError('accountId')}
      />
      <TextField
        label="Amount"
        value={typed}
        onChange={(value) => {
          setTyped(value);
          errors.changed('amount');
        }}
        hint={account.currency}
        error={errors.fieldError('amount')}
        inputMode="decimal"
        numeric
      />
      <SubmitButton pending={move.isPending} label="Save" pendingLabel="Saving…" />
      <SaveAlert message={errors.general} />
    </form>
  );
}
