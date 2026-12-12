import { FAMILY_NAMES, type DisplayCurrency, type WalletView } from '@magnetary/shared';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { ArchivedGroup } from '../../components/ArchivedGroup';
import { RollingNumber } from '../../components/RollingNumber';
import { ApiError } from '../../lib/api';
import { RATES_MISSING_ERROR } from '../../lib/sheetErrors';
import { AddCard, CARD_GRID, LoadError, SkeletonRows } from '../../components/parts';
import { AddWalletSheet } from './AddWalletSheet';
import { formatRoi, walletStatusLine } from './format';
import { useWallets } from './hooks';

/** The wallets under the manual accounts, each a tile linking to its page, and the way to add one. */
export function CryptoSection() {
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
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h2 id={titleId} className="text-xl font-extrabold tracking-[-0.01em] text-ink">
          Crypto
        </h2>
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
                ? RATES_MISSING_ERROR
                : 'Couldn’t load your wallets.'
            }
            onRetry={() => void list.refetch()}
            retrying={list.isFetching}
          />
        ) : (
          <SkeletonRows count={2} />
        )
      ) : (
        <>
          {wallets.length === 0 && (
            <p className="px-1 text-base text-ink">No wallets yet. Add a public address to follow its balance.</p>
          )}
          <ul className={CARD_GRID}>
            {active.map(card)}
            <li>
              <AddCard onClick={() => setAddOpen(true)}>Add wallet</AddCard>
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

/** Each network's card: its surface, the colour of its mark and its mark, drawn small in the top corner. */
const NETWORK = {
  solana: {
    surface: 'bg-ink',
    mark: 'text-lilac',
    glyph: <path d="M6 5h13l-3 3H3zm-3 5.5h13l3 3H6zM6 16h13l-3 3H3z" fill="currentColor" />,
  },
  evm: {
    surface: 'bg-teal',
    mark: 'text-mint',
    glyph: <path d="M11 2 5 12l6 3.5 6-3.5zm0 14.8L5 13.3l6 8.7 6-8.7z" fill="currentColor" />,
  },
} as const;

/** The address as a card number: its first and last four characters, the middle masked. */
export function cardNumber(address: string): string {
  return `${address.slice(0, 4)} •••• •••• ${address.slice(-4)}`;
}

/** A wallet as a payment card: label and network on top, the address as its number, its value and return below. */
function WalletCard({ wallet, currency }: { wallet: WalletView; currency: DisplayCurrency }) {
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
  return (
    <li aria-label={wallet.label}>
      <Link
        to={`/accounts/wallets/${wallet.id}`}
        className={`flex h-full min-h-[196px] flex-col justify-between gap-4 rounded-[20px] p-[18px] outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal ${surface}`}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 truncate text-lg leading-tight font-bold">{wallet.label}</p>
          <p className={`flex shrink-0 items-center gap-1.5 text-xs font-semibold ${quiet}`}>
            <svg aria-hidden="true" viewBox="0 0 22 22" className={`size-5 ${wallet.archived ? '' : network.mark}`}>
              {network.glyph}
            </svg>
            {FAMILY_NAMES[wallet.family]}
          </p>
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
      </Link>
    </li>
  );
}
