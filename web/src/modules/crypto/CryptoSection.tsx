import { FAMILY_NAMES, type DisplayCurrency, type WalletView } from '@board/shared';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { ArchivedGroup } from '../../components/ArchivedGroup';
import { SECONDARY_BUTTON_CLASS } from '../../components/formControls';
import { RollingNumber } from '../../components/RollingNumber';
import { ApiError } from '../../lib/api';
import { RATES_MISSING_ERROR } from '../../lib/sheetErrors';
import { LoadError, SkeletonRows } from '../../components/parts';
import { AddWalletSheet } from './AddWalletSheet';
import { formatRoi, walletStatusLine } from './format';
import { useWallets } from './hooks';

const TILE_LIST = 'flex flex-col gap-2.5';

/** The wallets under the manual accounts, each a tile linking to its page, and the way to add one. */
export function CryptoSection() {
  const list = useWallets();
  const [addOpen, setAddOpen] = useState(false);
  const titleId = useId();

  const wallets = list.data?.wallets;
  const currency = list.data?.currency;
  const active = wallets?.filter((wallet) => !wallet.archived) ?? [];
  const archived = wallets?.filter((wallet) => wallet.archived) ?? [];

  const row = (wallet: WalletView) => <WalletRow key={wallet.id} wallet={wallet} currency={currency ?? 'USD'} />;

  return (
    <section aria-labelledby={titleId} aria-busy={list.isPending || undefined} className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h2 id={titleId} className="text-xl font-extrabold tracking-[-0.01em] text-ink">
          Crypto
        </h2>
        {currency !== undefined && active.length > 0 && (
          <RollingNumber
            minor={active.reduce((sum, wallet) => sum + wallet.valueMinor, 0)}
            currency={currency}
            className="min-w-0 truncate text-base font-bold text-ink"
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
          <div>
            <button type="button" onClick={() => setAddOpen(true)} className={SECONDARY_BUTTON_CLASS}>
              Add wallet
            </button>
          </div>
          {wallets.length === 0 && (
            <p className="rounded-[26px] bg-white p-3.5 text-base text-ink">
              No wallets yet. Add a public address to follow its balance.
            </p>
          )}
          {active.length > 0 && <ul className={TILE_LIST}>{active.map(row)}</ul>}
          {archived.length > 0 && (
            <ArchivedGroup count={archived.length} listClassName={TILE_LIST}>
              {archived.map(row)}
            </ArchivedGroup>
          )}
        </>
      )}
      <AddWalletSheet open={addOpen} onClose={() => setAddOpen(false)} />
    </section>
  );
}

function WalletRow({ wallet, currency }: { wallet: WalletView; currency: DisplayCurrency }) {
  const roi = formatRoi(wallet.roi, currency);
  return (
    <li aria-label={wallet.label}>
      <Link
        to={`/accounts/wallets/${wallet.id}`}
        className="block min-h-14 rounded-[26px] bg-white p-3.5 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-white/70"
      >
        <p className="truncate text-base font-semibold text-ink">{wallet.label}</p>
        <p className="text-xs font-semibold text-ink/72">{FAMILY_NAMES[wallet.family]}</p>
        <RollingNumber
          minor={wallet.valueMinor}
          currency={currency}
          className="mt-2 block text-[26px] leading-none font-extrabold wrap-anywhere text-ink"
        />
        <p
          className={`num mt-1 text-xs font-semibold wrap-anywhere ${roi.negative ? 'text-pomegranate' : 'text-ink/72'}`}
        >
          {roi.text}
        </p>
        <p className="mt-1 text-xs font-semibold text-ink/72">{walletStatusLine(wallet.chains, Date.now())}</p>
      </Link>
    </li>
  );
}
