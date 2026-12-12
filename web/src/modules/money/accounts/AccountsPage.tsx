import { formatMoney, type AccountView, type DisplayCurrency } from '@magnetary/shared';
import { useState } from 'react';
import { ArchivedGroup } from '../../../components/ArchivedGroup';
import { SECONDARY_BUTTON_CLASS, TILE_PILL_CLASS } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { useCurrency } from '../../../lib/currency';
import { OFFLINE_ERROR } from '../../../lib/sheetErrors';
import { AddCard, CARD_GRID, LoadError, SkeletonRows } from '../../../components/parts';
import { CryptoSection } from '../../crypto/public';
import { AccountSheet } from './AccountSheet';
import { useAccountsList, useArchiveAccount } from './hooks';
import { MoveMoneySheet } from './MoveMoneySheet';
import { SetBalanceSheet } from './SetBalanceSheet';

const TYPE_LABEL: Record<AccountView['type'], string> = { bank: 'Bank account', cash: 'Cash', wallet: 'Crypto wallet' };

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
    <div aria-busy={list.isPending || undefined} className="flex flex-col gap-7">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <h1 className="text-[32px] leading-none font-extrabold tracking-[-0.02em] text-ink">Accounts</h1>
        {active.length > 0 && (
          <button type="button" onClick={() => setMoveOpen(true)} className={SECONDARY_BUTTON_CLASS}>
            Move money
          </button>
        )}
      </div>

      <section aria-labelledby="accounts-banks" className="flex flex-col gap-3">
        <h2 id="accounts-banks" className="px-1 text-xl font-extrabold tracking-[-0.01em] text-ink">
          Bank and cash
        </h2>
        {accounts === undefined ? (
          list.isError ? (
            <LoadError
              message="Couldn’t load your accounts."
              onRetry={() => void list.refetch()}
              retrying={list.isFetching}
            />
          ) : (
            <SkeletonRows count={3} />
          )
        ) : (
          <>
            {active.length === 0 && (
              <p className="px-1 text-base text-ink">No accounts yet. Add your first bank account or cash.</p>
            )}
            <ul className={CARD_GRID}>
              {active.map(row)}
              <li>
                <AddCard onClick={() => setNewOpen(true)}>New account</AddCard>
              </li>
            </ul>
            {archived.length > 0 && (
              <ArchivedGroup count={archived.length} listClassName={CARD_GRID}>
                {archived.map(row)}
              </ArchivedGroup>
            )}
          </>
        )}
      </section>

      <CryptoSection />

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
  return `Couldn’t ${verb}. Try again.`;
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
    <li
      aria-label={account.name}
      className={`flex min-h-[196px] flex-col justify-between gap-4 rounded-[20px] p-[18px] text-ink ${account.archived ? 'bg-track' : 'bg-white'}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-lg leading-tight font-bold">{account.name}</p>
          <p className="mt-0.5 text-xs font-semibold text-ink/72">{TYPE_LABEL[account.type]}</p>
        </div>
        <span className="shrink-0 rounded-full bg-mist px-2.5 py-1 text-xs font-bold">{account.currency}</span>
      </div>
      <div>
        <p
          className={`num text-[28px] leading-none font-extrabold tracking-[-0.02em] wrap-anywhere ${
            account.balanceMinor < 0 ? 'text-pomegranate' : 'text-ink'
          }`}
        >
          {formatMoney(account.balanceMinor, account.currency)}
        </p>
        {converted && <p className="num mt-1 text-xs font-semibold text-ink/72">{converted}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {account.archived ? (
            <button
              type="button"
              aria-label={`Unarchive ${account.name}`}
              disabled={busy}
              onClick={onUnarchive}
              className={TILE_PILL_CLASS}
            >
              Unarchive
            </button>
          ) : (
            <>
              <button
                type="button"
                aria-label={`Set balance for ${account.name}`}
                onClick={onSetBalance}
                className={TILE_PILL_CLASS}
              >
                Set balance
              </button>
              {account.balanceMinor === 0 && (
                <button
                  type="button"
                  aria-label={`Archive ${account.name}`}
                  disabled={busy}
                  onClick={onArchive}
                  className={TILE_PILL_CLASS}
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
      </div>
    </li>
  );
}
