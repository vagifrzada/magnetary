import { FAMILY_NAMES, type DisplayCurrency, type WalletView } from '@board/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { ArchivedGroup } from '../../components/ArchivedGroup';
import { SECONDARY_BUTTON_CLASS } from '../../components/formControls';
import { RollingNumber } from '../../components/RollingNumber';
import { ApiError } from '../../lib/api';
import { RATES_MISSING_ERROR } from '../../lib/sheetErrors';
import { LoadError, Section, SkeletonRows } from '../../components/parts';
import { AddWalletSheet } from './AddWalletSheet';
import { formatRoi, walletStatusLine } from './format';
import { useWallets } from './hooks';

/** The wallets under the manual accounts, each a link to its page, and the way to add one. */
export function CryptoSection() {
  const list = useWallets();
  const [addOpen, setAddOpen] = useState(false);

  const wallets = list.data?.wallets;
  const currency = list.data?.currency;
  const active = wallets?.filter((wallet) => !wallet.archived) ?? [];
  const archived = wallets?.filter((wallet) => wallet.archived) ?? [];

  const row = (wallet: WalletView) => <WalletRow key={wallet.id} wallet={wallet} currency={currency ?? 'USD'} />;

  return (
    <Section title="Crypto" busy={list.isPending}>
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
          <div className="px-2 py-2">
            <button type="button" onClick={() => setAddOpen(true)} className={SECONDARY_BUTTON_CLASS}>
              Add wallet
            </button>
          </div>
          {wallets.length === 0 && (
            <p className="px-2 py-3 text-base text-ink">No wallets yet. Add a public address to follow its balance.</p>
          )}
          {active.length > 0 && <ul>{active.map(row)}</ul>}
          {archived.length > 0 && <ArchivedGroup count={archived.length}>{archived.map(row)}</ArchivedGroup>}
        </>
      )}
      <AddWalletSheet open={addOpen} onClose={() => setAddOpen(false)} />
    </Section>
  );
}

function WalletRow({ wallet, currency }: { wallet: WalletView; currency: DisplayCurrency }) {
  const roi = formatRoi(wallet.roi, currency);
  return (
    <li aria-label={wallet.label} className="border-b border-ink/10 last:border-b-0">
      <Link
        to={`/accounts/wallets/${wallet.id}`}
        className="block min-h-14 px-2 py-3 outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="truncate text-base font-medium text-ink">{wallet.label}</p>
            <p className="text-sm text-ink/72">{FAMILY_NAMES[wallet.family]}</p>
          </div>
          <div className="max-w-[55%] shrink-0 text-right">
            <RollingNumber
              minor={wallet.valueMinor}
              currency={currency}
              className="block truncate text-base font-semibold text-ink"
            />
            <p className={`num truncate text-sm ${roi.negative ? 'text-pomegranate' : 'text-ink/72'}`}>{roi.text}</p>
          </div>
        </div>
        <p className="mt-1 text-sm text-ink/72">{walletStatusLine(wallet.chains, Date.now())}</p>
      </Link>
    </li>
  );
}
