import { formatMoney, type AccountView, type DisplayCurrency } from '@board/shared';
import { useState } from 'react';
import { ArchivedGroup } from '../../components/ArchivedGroup';
import { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { useCurrency } from '../../lib/currency';
import { OFFLINE_ERROR, RATES_MISSING_ERROR } from '../../lib/sheetErrors';
import { LoadError, SkeletonRows } from '../board/parts';
import { AccountSheet } from './AccountSheet';
import { useAccountsList, useArchiveAccount } from './hooks';
import { MoveMoneySheet } from './MoveMoneySheet';
import { SetBalanceSheet } from './SetBalanceSheet';

const TYPE_LABEL: Record<AccountView['type'], string> = { bank: 'Bank account', cash: 'Cash' };

export function AccountsPage() {
  const { currency } = useCurrency();
  const list = useAccountsList(currency);
  const archive = useArchiveAccount();
  const toast = useToast();
  const [newOpen, setNewOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [balanceFor, setBalanceFor] = useState<string | null>(null);

  const accounts = list.data?.accounts;
  const active = accounts?.filter((account) => !account.archived) ?? [];
  const archived = accounts?.filter((account) => account.archived) ?? [];
  const settingBalance = active.find((account) => account.id === balanceFor) ?? null;

  function changeArchived(account: AccountView, archivedNow: boolean) {
    archive.mutate(
      { id: account.id, archived: archivedNow },
      { onSuccess: () => toast(archivedNow ? 'Account archived' : 'Account unarchived') },
    );
  }

  /** The reason the last archive or unarchive of this account failed, shown on its row. */
  function failureOf(account: AccountView): string | null {
    if (!archive.isError || archive.variables?.id !== account.id) return null;
    return archiveError(archive.error, archive.variables.archived ? 'archive' : 'unarchive');
  }

  const row = (account: AccountView) => (
    <AccountRow
      key={account.id}
      account={account}
      displayCurrency={list.data?.currency ?? currency}
      busy={archive.isPending && archive.variables?.id === account.id}
      failure={failureOf(account)}
      onSetBalance={() => setBalanceFor(account.id)}
      onArchive={() => changeArchived(account, true)}
      onUnarchive={() => changeArchived(account, false)}
    />
  );

  return (
    <div aria-busy={list.isPending || undefined} className="flex flex-col gap-6">
      <h1 className="px-2 text-2xl font-semibold text-ink">Accounts</h1>

      {accounts === undefined ? (
        list.isError ? (
          <LoadError
            message={
              list.error instanceof ApiError && list.error.code === 'rates_missing'
                ? RATES_MISSING_ERROR
                : "Couldn't load your accounts."
            }
            onRetry={() => void list.refetch()}
            retrying={list.isFetching}
          />
        ) : (
          <SkeletonRows count={3} />
        )
      ) : (
        <>
          <div className="flex flex-wrap gap-3 px-2">
            <button type="button" onClick={() => setNewOpen(true)} className={PRIMARY_BUTTON_CLASS}>
              New account
            </button>
            {active.length > 0 && (
              <button
                type="button"
                onClick={() => setMoveOpen(true)}
                className={SECONDARY_BUTTON_CLASS}
              >
                Move money
              </button>
            )}
          </div>

          {active.length > 0 ? (
            <ul>{active.map(row)}</ul>
          ) : (
            <p className="px-2 text-base text-ink">
              No accounts yet. Add your first bank account or cash.
            </p>
          )}

          {accounts.length === 0 && (
            <p className="px-2 text-base text-ink/65">Crypto wallets arrive in the next update.</p>
          )}

          {archived.length > 0 && (
            <ArchivedGroup count={archived.length}>{archived.map(row)}</ArchivedGroup>
          )}
        </>
      )}

      <AccountSheet open={newOpen} onClose={() => setNewOpen(false)} />
      <SetBalanceSheet account={settingBalance} onClose={() => setBalanceFor(null)} />
      <MoveMoneySheet open={moveOpen} onClose={() => setMoveOpen(false)} accounts={active} />
    </div>
  );
}

function archiveError(error: unknown, verb: 'archive' | 'unarchive'): string {
  if (error instanceof ApiError) {
    if (error.code === 'balance_not_zero') return 'Set the balance to 0 before archiving.';
    if (error.status === 0) return OFFLINE_ERROR;
  }
  return `Couldn't ${verb}. Try again.`;
}

type AccountRowProps = {
  account: AccountView;
  /** The currency `displayMinor` is in. */
  displayCurrency: DisplayCurrency;
  busy: boolean;
  failure: string | null;
  onSetBalance: () => void;
  onArchive: () => void;
  onUnarchive: () => void;
};

const ROW_BUTTON =
  'min-h-11 rounded-full px-3 text-sm font-semibold text-caspian outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian active:bg-caspian/10 disabled:opacity-60';

function AccountRow({
  account,
  displayCurrency,
  busy,
  failure,
  onSetBalance,
  onArchive,
  onUnarchive,
}: AccountRowProps) {
  const converted =
    account.currency !== displayCurrency && account.displayMinor !== undefined
      ? formatMoney(account.displayMinor, displayCurrency)
      : null;

  return (
    <li aria-label={account.name} className="border-b border-ink/10 px-2 py-3 last:border-b-0">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate text-base font-medium text-ink">{account.name}</p>
          <p className="text-sm text-ink/65">{TYPE_LABEL[account.type]}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="num text-base font-semibold text-ink">
            {formatMoney(account.balanceMinor, account.currency)}
          </p>
          {converted && <p className="num text-sm text-ink/65">{converted}</p>}
        </div>
      </div>
      <div className="-mx-3 mt-1 flex gap-1">
        {account.archived ? (
          <button
            type="button"
            aria-label={`Unarchive ${account.name}`}
            disabled={busy}
            onClick={onUnarchive}
            className={ROW_BUTTON}
          >
            Unarchive
          </button>
        ) : (
          <>
            <button
              type="button"
              aria-label={`Set balance for ${account.name}`}
              onClick={onSetBalance}
              className={ROW_BUTTON}
            >
              Set balance
            </button>
            {account.balanceMinor === 0 && (
              <button
                type="button"
                aria-label={`Archive ${account.name}`}
                disabled={busy}
                onClick={onArchive}
                className={ROW_BUTTON}
              >
                Archive
              </button>
            )}
          </>
        )}
      </div>
      {failure && (
        <p role="alert" className="mt-2 text-sm text-pomegranate">
          {failure}
        </p>
      )}
    </li>
  );
}
