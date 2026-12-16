import { formatMoney, type AccountView, type DisplayCurrency } from '@magnetary/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { ArchivedGroup } from '../../../components/ArchivedGroup';
import { SECONDARY_BUTTON_CLASS, TILE_PILL_CLASS } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { useCurrency } from '../../../lib/currency';
import { useT } from '../../../lib/i18n';
import { RollingNumber } from '../../../components/RollingNumber';
import { AddCard, CARD_GRID, LoadError, SkeletonRows } from '../../../components/parts';
import { CryptoSection } from '../../crypto/public';
import { AccountSheet } from './AccountSheet';
import { archiveError, typeLabel } from './describe';
import { DeleteAccountDialog } from './DeleteAccountDialog';
import { EditAccountSheet } from './EditAccountSheet';
import { useAccountsList, useArchiveAccount } from './hooks';
import { messages } from './messages';
import { MoveMoneySheet } from './MoveMoneySheet';
import { CARD_ICON_BUTTON_CLASS, PencilIcon, TrashIcon } from '../../../components/CardActions';

/**
 * The active accounts' balances added up in the display currency: each one converted by the server (`displayMinor`),
 * the same way net worth does, so the two agree to the cent. Null when a rate is missing.
 */
function banksTotal(active: AccountView[], displayCurrency: DisplayCurrency): number | null {
  let total = 0;
  for (const account of active) {
    const minor = account.currency === displayCurrency ? account.balanceMinor : account.displayMinor;
    if (minor === undefined) return null;
    total += minor;
  }
  return total;
}

export function AccountsPage() {
  const t = useT(messages);
  const { currency } = useCurrency();
  const list = useAccountsList(currency);
  const archive = useArchiveAccount();
  const toast = useToast();
  const [newOpen, setNewOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  // An id, not the account, so the sheet shows the latest balance.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AccountView | null>(null);

  const accounts = list.data?.accounts;
  const active = accounts?.filter((account) => !account.archived) ?? [];
  const archived = accounts?.filter((account) => account.archived) ?? [];
  const editing = active.find((account) => account.id === editingId) ?? null;
  const total = list.data === undefined ? null : banksTotal(active, list.data.currency);

  function changeArchived(account: AccountView, archivedNow: boolean) {
    archive.mutate(
      { id: account.id, archived: archivedNow },
      { onSuccess: () => toast(archivedNow ? t.accountArchived : t.accountUnarchived) },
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
      onEdit={() => setEditingId(account.id)}
      onDelete={() => setDeleting(account)}
      onArchive={() => changeArchived(account, true)}
      onUnarchive={() => changeArchived(account, false)}
    />
  );

  return (
    <div aria-busy={list.isPending || undefined} className="flex flex-col gap-7">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <h1 className="text-[32px] leading-none font-extrabold tracking-[-0.02em] text-ink">{t.accounts}</h1>
        {active.length > 0 && (
          <button type="button" onClick={() => setMoveOpen(true)} className={SECONDARY_BUTTON_CLASS}>
            {t.moveMoney}
          </button>
        )}
      </div>

      <section aria-labelledby="accounts-banks" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3 px-1">
          <h2 id="accounts-banks" className="text-xl font-extrabold tracking-[-0.01em] text-ink">
            {t.bankAndCash}
          </h2>
          {list.data !== undefined &&
            active.length > 0 &&
            (total !== null ? (
              <RollingNumber
                minor={total}
                currency={list.data.currency}
                className="min-w-0 truncate text-xl font-extrabold tracking-[-0.01em] text-ink"
              />
            ) : (
              <p className="text-sm font-semibold text-ink/72">{t.totalUnavailable}</p>
            ))}
        </div>
        {accounts === undefined ? (
          list.isError ? (
            <LoadError message={t.loadAccountsFailed} onRetry={() => void list.refetch()} retrying={list.isFetching} />
          ) : (
            <SkeletonRows count={3} />
          )
        ) : (
          <>
            {active.length === 0 && <p className="px-1 text-base text-ink">{t.noAccounts}</p>}
            <ul className={CARD_GRID}>
              {active.map(row)}
              <li>
                <AddCard onClick={() => setNewOpen(true)}>{t.newAccount}</AddCard>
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
      <EditAccountSheet account={editing} onClose={() => setEditingId(null)} />
      <DeleteAccountDialog account={deleting} onClose={() => setDeleting(null)} />
      <MoveMoneySheet open={moveOpen} onClose={() => setMoveOpen(false)} accounts={active} />
    </div>
  );
}

type AccountRowProps = {
  account: AccountView;
  /** The currency `displayMinor` is in. */
  displayCurrency: DisplayCurrency;
  busy: boolean;
  failure: string | null;
  onEdit: () => void;
  onDelete: () => void;
  onArchive: () => void;
  onUnarchive: () => void;
};

const ICON_BUTTON_CLASS = CARD_ICON_BUTTON_CLASS;

function AccountRow({
  account,
  displayCurrency,
  busy,
  failure,
  onEdit,
  onDelete,
  onArchive,
  onUnarchive,
}: AccountRowProps) {
  const t = useT(messages);
  const converted =
    account.currency !== displayCurrency && account.displayMinor !== undefined
      ? formatMoney(account.displayMinor, displayCurrency)
      : null;

  return (
    <li
      aria-label={account.name}
      className={`card-link relative flex min-h-[196px] flex-col justify-between gap-4 rounded-[20px] p-[18px] text-ink ${account.archived ? 'bg-track' : 'bg-white'}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-lg leading-tight font-bold">
            <Link
              to={`/accounts/${account.id}`}
              className="card-link-target outline-offset-4 after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-2 focus-visible:outline-teal"
            >
              {account.name}
            </Link>
          </p>
          <p className="mt-1 flex items-center gap-2 text-xs font-semibold text-ink/72">
            {typeLabel(account.type)}
            <span className="rounded-full bg-mist px-2 py-0.5 font-bold text-ink">{account.currency}</span>
          </p>
        </div>
        <div className="-mt-2.5 -mr-2.5 flex shrink-0">
          {!account.archived && (
            <button type="button" aria-label={t.edit(account.name)} onClick={onEdit} className={ICON_BUTTON_CLASS}>
              <PencilIcon />
            </button>
          )}
          <button
            type="button"
            aria-label={t.remove(account.name)}
            disabled={busy}
            onClick={onDelete}
            className={ICON_BUTTON_CLASS}
          >
            <TrashIcon />
          </button>
        </div>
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
        {(account.archived || account.balanceMinor === 0) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {account.archived ? (
              <button
                type="button"
                aria-label={t.unarchiveNamed(account.name)}
                disabled={busy}
                onClick={onUnarchive}
                className={`relative z-10 ${TILE_PILL_CLASS}`}
              >
                {t.unarchive}
              </button>
            ) : (
              <button
                type="button"
                aria-label={t.archiveNamed(account.name)}
                disabled={busy}
                onClick={onArchive}
                className={`relative z-10 ${TILE_PILL_CLASS}`}
              >
                {t.archive}
              </button>
            )}
          </div>
        )}
        {failure && (
          <p role="alert" className="mt-2 text-sm text-pomegranate">
            {failure}
          </p>
        )}
      </div>
    </li>
  );
}
