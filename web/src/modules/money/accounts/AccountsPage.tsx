import { formatMoney, type AccountView, type DisplayCurrency } from '@board/shared';
import { useState } from 'react';
import { ArchivedGroup } from '../../../components/ArchivedGroup';
import { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS, TILE_PILL_CLASS } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { useCurrency } from '../../../lib/currency';
import { OFFLINE_ERROR } from '../../../lib/sheetErrors';
import { LoadError, SkeletonRows } from '../../../components/parts';
import { CryptoSection } from '../../crypto/public';
import { AccountSheet } from './AccountSheet';
import { useAccountsList, useArchiveAccount } from './hooks';
import { MoveMoneySheet } from './MoveMoneySheet';
import { SetBalanceSheet } from './SetBalanceSheet';

const TILE_LIST = 'flex flex-col gap-2.5';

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
    <div aria-busy={list.isPending || undefined} className="flex flex-col gap-5">
      <h1 className="px-1 text-[32px] leading-none font-extrabold tracking-[-0.02em] text-ink">Accounts</h1>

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
          <div className="flex flex-wrap gap-2.5">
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
            <ul className={TILE_LIST}>{active.map(row)}</ul>
          ) : (
            <p className="rounded-[26px] bg-white p-3.5 text-base text-ink">
              No accounts yet. Add your first bank account or cash.
            </p>
          )}

          {archived.length > 0 && (
            <ArchivedGroup count={archived.length} listClassName={TILE_LIST}>
              {archived.map(row)}
            </ArchivedGroup>
          )}
        </>
      )}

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
    <li aria-label={account.name} className="rounded-[26px] bg-white p-3.5">
      <p className="truncate text-base font-semibold text-ink">{account.name}</p>
      <p className="text-xs font-semibold text-ink/72">
        <span>{TYPE_LABEL[account.type]}</span> · <span>{account.currency}</span>
      </p>
      <p
        className={`num mt-2 text-[26px] leading-none font-extrabold wrap-anywhere ${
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
    </li>
  );
}
