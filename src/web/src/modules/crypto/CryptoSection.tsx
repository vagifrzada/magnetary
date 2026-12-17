import { FAMILY_NAMES, type DisplayCurrency, type WalletView } from '@magnetary/shared';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { ArchivedGroup } from '../../components/ArchivedGroup';
import { RollingNumber } from '../../components/RollingNumber';
import { ApiError } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { ratesMissingError } from '../../lib/sheetErrors';
import { AddCard, CARD_GRID, LoadError, SkeletonRows } from '../../components/parts';
import { PAGE_ACTION_CLASS } from '../../components/formControls';
import {
  CARD_ACTIONS_CLASS,
  CARD_ICON_BUTTON_CLASS,
  CARD_ICON_BUTTON_DARK_CLASS,
  PencilIcon,
  TrashIcon,
} from '../../components/CardActions';
import { useToast } from '../../components/Toast';
import { AddWalletSheet } from './AddWalletSheet';
import { formatRoi, walletStatusLine } from './format';
import { DeleteWalletDialog, RenameSheet } from './WalletActions';
import { anySyncing, useRefreshAllWallets, useWallets } from './hooks';
import { messages } from './messages';

/** The wallets under the manual accounts, each a tile linking to its page, and the way to add one. */
export function CryptoSection() {
  const t = useT(messages);
  const list = useWallets();
  const [addOpen, setAddOpen] = useState(false);
  const titleId = useId();

  const wallets = list.data?.wallets;
  const currency = list.data?.currency;
  const active = wallets?.filter((wallet) => !wallet.archived) ?? [];
  const archived = wallets?.filter((wallet) => wallet.archived) ?? [];

  const card = (wallet: WalletView) => <WalletCard key={wallet.id} wallet={wallet} currency={currency ?? 'USD'} />;

  return (
    <section aria-labelledby={titleId} aria-busy={list.isPending || undefined} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-3">
          <h2 id={titleId} className="text-xl font-extrabold tracking-[-0.01em] text-ink">
            {t.crypto}
          </h2>
          {active.length > 0 && <RefreshAll syncing={anySyncing(wallets)} count={active.length} />}
        </div>
        {list.data !== undefined && active.length > 0 && (
          <RollingNumber
            minor={list.data.totalMinor}
            currency={list.data.currency}
            className="min-w-0 truncate text-xl font-extrabold tracking-[-0.01em] text-ink"
          />
        )}
      </div>
      {wallets === undefined || currency === undefined ? (
        list.isError ? (
          <LoadError
            message={
              list.error instanceof ApiError && list.error.code === 'rates_missing'
                ? ratesMissingError()
                : t.loadWalletsFailed
            }
            onRetry={() => void list.refetch()}
            retrying={list.isFetching}
          />
        ) : (
          <SkeletonRows count={2} />
        )
      ) : (
        <>
          {wallets.length === 0 && <p className="px-1 text-base text-ink">{t.noWallets}</p>}
          <ul className={CARD_GRID}>
            {active.map(card)}
            <li>
              <AddCard onClick={() => setAddOpen(true)}>{t.addWallet}</AddCard>
            </li>
          </ul>
          {archived.length > 0 && (
            <ArchivedGroup count={archived.length} listClassName={CARD_GRID}>
              {archived.map(card)}
            </ArchivedGroup>
          )}
        </>
      )}
      <AddWalletSheet open={addOpen} onClose={() => setAddOpen(false)} />
    </section>
  );
}

/** Refreshes every active wallet at once; while any of them syncs it says so and waits. */
function RefreshAll({ syncing, count }: { syncing: boolean; count: number }) {
  const t = useT(messages);
  const refresh = useRefreshAllWallets();
  const toast = useToast();
  const busy = syncing || refresh.isPending;
  return (
    <button
      type="button"
      disabled={busy}
      aria-label={busy ? t.refreshingAll : t.refreshAllLabel(count)}
      onClick={() => refresh.mutate(undefined, { onError: () => toast(t.refreshFailed, 'error') })}
      className={`${PAGE_ACTION_CLASS} disabled:opacity-60`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        className={`size-4 text-teal ${busy ? 'motion-safe:animate-spin' : ''}`}
      >
        <path
          d="M16 10a6 6 0 1 1-1.76-4.24M16 4v3.5h-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {busy ? t.refreshing : t.refreshAll}
    </button>
  );
}

/** Each network's card: its surface, the color of its mark and its mark, drawn small in the top corner. */
const NETWORK = {
  solana: {
    surface: 'bg-night tile-dark',
    mark: 'text-lilac',
    glyph: <path d="M6 5h13l-3 3H3zm-3 5.5h13l3 3H6zM6 16h13l-3 3H3z" fill="currentColor" />,
  },
  evm: {
    surface: 'bg-teal tile-dark',
    mark: 'text-mint',
    glyph: <path d="M11 2 5 12l6 3.5 6-3.5zm0 14.8L5 13.3l6 8.7 6-8.7z" fill="currentColor" />,
  },
} as const;

/** The address as a card number: its first and last four characters, the middle masked. */
export function cardNumber(address: string): string {
  return `${address.slice(0, 4)} •••• •••• ${address.slice(-4)}`;
}

/**
 * A wallet as a payment card: label (the link to its page, stretched over the card) and network on top with Rename and
 * Delete at the right, the address as its number, its value and return below.
 */
function WalletCard({ wallet, currency }: { wallet: WalletView; currency: DisplayCurrency }) {
  const t = useT(messages);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const roi = formatRoi(wallet.roi, currency);
  const network = NETWORK[wallet.family];
  const failing = wallet.chains.some((chain) => chain.status === 'error');
  const surface = wallet.archived ? 'bg-track text-ink' : `${network.surface} text-white`;
  const quiet = wallet.archived ? 'text-ink/72' : 'text-white/70';
  const gained = wallet.roi.roiPct !== null && wallet.roi.roiMinor > 0;
  const roiTone = roi.negative
    ? wallet.archived
      ? 'text-pomegranate'
      : 'text-loss'
    : gained && !wallet.archived
      ? 'text-gain'
      : quiet;
  const iconButton = wallet.archived ? CARD_ICON_BUTTON_CLASS : CARD_ICON_BUTTON_DARK_CLASS;
  return (
    <li
      aria-label={wallet.label}
      className={`card-link relative flex min-h-[196px] flex-col justify-between gap-4 rounded-[20px] p-[18px] ${surface}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-lg leading-tight font-bold">
            <Link
              to={`/accounts/wallets/${wallet.id}`}
              className="card-link-target outline-offset-4 after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-2 focus-visible:outline-current"
            >
              {wallet.label}
            </Link>
          </p>
          <p className={`mt-1 flex items-center gap-1.5 text-xs font-semibold ${quiet}`}>
            <svg aria-hidden="true" viewBox="0 0 22 22" className={`size-5 ${wallet.archived ? '' : network.mark}`}>
              {network.glyph}
            </svg>
            {FAMILY_NAMES[wallet.family]}
          </p>
        </div>
        <div className={CARD_ACTIONS_CLASS}>
          <button
            type="button"
            aria-label={t.renameNamed(wallet.label)}
            title={t.renameNamed(wallet.label)}
            onClick={() => setRenameOpen(true)}
            className={iconButton}
          >
            <PencilIcon />
          </button>
          <button
            type="button"
            aria-label={t.deleteNamed(wallet.label)}
            title={t.deleteNamed(wallet.label)}
            onClick={() => setDeleteOpen(true)}
            className={iconButton}
          >
            <TrashIcon />
          </button>
        </div>
      </div>
      <p aria-hidden="true" className={`num text-sm tracking-[0.14em] ${quiet}`}>
        {cardNumber(wallet.address)}
      </p>
      <div>
        <RollingNumber
          minor={wallet.valueMinor}
          currency={currency}
          className="block text-[28px] leading-none font-extrabold tracking-[-0.02em] wrap-anywhere"
        />
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs font-semibold">
          <span className={`num wrap-anywhere ${roiTone}`}>{roi.text}</span>
          <span className={failing ? (wallet.archived ? 'text-pomegranate' : 'text-loss') : quiet}>
            {walletStatusLine(wallet.chains, Date.now())}
          </span>
        </div>
      </div>
      <RenameSheet wallet={wallet} open={renameOpen} onClose={() => setRenameOpen(false)} />
      <DeleteWalletDialog wallet={wallet} open={deleteOpen} onClose={() => setDeleteOpen(false)} />
    </li>
  );
}
