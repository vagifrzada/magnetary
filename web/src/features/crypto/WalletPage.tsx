import { CHAIN_NAMES, FAMILY_NAMES, formatMoney, type WalletChainView, type WalletView } from '@board/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { BottomSheet } from '../../components/BottomSheet';
import { SaveAlert, SubmitButton, TextField } from '../../components/formControls';
import { RollingNumber } from '../../components/RollingNumber';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { describeSaveError, RATES_MISSING_ERROR, type KnownErrors } from '../../lib/sheetErrors';
import { useFormErrors } from '../../lib/useFormErrors';
import { LoadError, SkeletonRows } from '../board/parts';
import { chainStatusLine, formatGain, formatPercent, shortAddress } from './format';
import { usePatchWallet, useRefreshWallet, useWallet, type WalletDetail } from './hooks';
import { SECRET_ERROR, useWalletLabel } from './labelGuard';
import { TokenList } from './TokenList';

const LINK_CLASS =
  'inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-caspian outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian active:bg-caspian/10 disabled:opacity-60';

/** One wallet: what it holds and returned, how each chain is syncing, and its tokens. */
export function WalletPage() {
  const { id = '' } = useParams();
  const query = useWallet(id);
  const detail = query.data;

  return (
    <div aria-busy={query.isPending || undefined} className="flex flex-col gap-6">
      <Link to="/accounts" className={`-mb-2 -ml-3 self-start ${LINK_CLASS}`}>
        Accounts
      </Link>
      {detail === undefined ? (
        query.isError ? (
          <LoadFailure error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
        ) : (
          <SkeletonRows count={3} />
        )
      ) : (
        <WalletBody detail={detail} />
      )}
    </div>
  );
}

function LoadFailure({ error, onRetry, retrying }: { error: unknown; onRetry: () => void; retrying: boolean }) {
  if (error instanceof ApiError && error.status === 404) {
    return <p className="px-2 text-base text-ink">That wallet isn’t on the board.</p>;
  }
  const message =
    error instanceof ApiError && error.code === 'rates_missing' ? RATES_MISSING_ERROR : 'Couldn’t load this wallet.';
  return <LoadError message={message} onRetry={onRetry} retrying={retrying} />;
}

function WalletBody({ detail }: { detail: WalletDetail }) {
  const { wallet, currency } = detail;
  const toast = useToast();
  const [renameOpen, setRenameOpen] = useState(false);
  const roi = wallet.roi;
  const rows = [
    { name: 'Money in', value: formatMoney(roi.inMinor, currency), negative: false },
    // Net in is money in less money out, not a result, so a negative one is not a loss.
    { name: 'Net in', value: formatMoney(roi.netInMinor, currency), negative: false },
    { name: 'Gain', value: formatGain(roi.roiMinor, currency), negative: roi.roiMinor < 0 },
    {
      name: 'Return',
      value: roi.roiPct === null ? '—' : formatPercent(roi.roiPct),
      negative: roi.roiPct !== null && roi.roiPct < 0,
    },
  ];

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(wallet.address);
      toast('Address copied');
    } catch {
      toast('Couldn’t copy the address');
    }
  }

  return (
    <>
      <header className="flex flex-col gap-1 px-2">
        <div className="flex items-start justify-between gap-3">
          <h1 className="min-w-0 text-2xl font-semibold break-words text-ink">{wallet.label}</h1>
          <button type="button" onClick={() => setRenameOpen(true)} className={`-mr-3 shrink-0 ${LINK_CLASS}`}>
            Rename
          </button>
        </div>
        <div className="-ml-3 flex flex-wrap items-center gap-x-1">
          <span className="pl-3 text-sm text-ink/65">{FAMILY_NAMES[wallet.family]}</span>
          <span className="num text-sm text-ink/65">{shortAddress(wallet.address)}</span>
          <button type="button" onClick={() => void copyAddress()} className={LINK_CLASS}>
            Copy address
          </button>
        </div>
        <RollingNumber minor={wallet.valueMinor} currency={currency} className="mt-2 text-3xl font-semibold text-ink" />
      </header>

      <div className="px-2">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          {rows.map((row) => (
            <div key={row.name} className="min-w-0">
              <dt className="text-sm text-ink/65">{row.name}</dt>
              <dd className={`num truncate text-base font-medium ${row.negative ? 'text-pomegranate' : 'text-ink'}`}>
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <section aria-labelledby="wallet-networks" className="flex flex-col">
        <h2 id="wallet-networks" className="mb-1 px-2 text-lg font-semibold text-ink">
          Networks
        </h2>
        <ul>
          {wallet.chains.map((chain) => (
            <ChainRow key={chain.chain} wallet={wallet} chain={chain} />
          ))}
        </ul>
      </section>

      <section aria-labelledby="wallet-tokens" className="flex flex-col">
        <h2 id="wallet-tokens" className="mb-1 px-2 text-lg font-semibold text-ink">
          Tokens
        </h2>
        <TokenList tokens={detail.tokens} currency={currency} />
      </section>

      <ArchiveAction wallet={wallet} />
      <RenameSheet wallet={wallet} open={renameOpen} onClose={() => setRenameOpen(false)} />
    </>
  );
}

const REFRESH_ERRORS: KnownErrors = { wallet_archived: { message: 'Unarchive this wallet to refresh it.' } };

function ChainRow({ wallet, chain }: { wallet: WalletView; chain: WalletChainView }) {
  const refresh = useRefreshWallet();
  const working = chain.status === 'queued' || chain.status === 'syncing';
  return (
    <li aria-label={CHAIN_NAMES[chain.chain]} className="border-b border-ink/10 px-2 py-2 last:border-b-0">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-base font-medium text-ink">{CHAIN_NAMES[chain.chain]}</p>
          <p className={`text-sm break-words ${chain.status === 'error' ? 'text-pomegranate' : 'text-ink/65'}`}>
            {chainStatusLine(chain, Date.now())}
          </p>
        </div>
        <button
          type="button"
          disabled={wallet.archived || working || refresh.isPending}
          onClick={() => refresh.mutate(wallet.id)}
          className={`shrink-0 ${LINK_CLASS}`}
        >
          Refresh
        </button>
      </div>
      <SaveAlert message={refresh.isError ? describeSaveError(refresh.error, [], REFRESH_ERRORS).general : null} />
    </li>
  );
}

/** How long the second tap has to come after the first. */
const CONFIRM_MS = 3000;

/** Archiving takes two taps, as deleting does: the first asks, the second archives. An archived wallet can be unarchived at once. */
function ArchiveAction({ wallet }: { wallet: WalletView }) {
  const toast = useToast();
  const navigate = useNavigate();
  const patch = usePatchWallet();
  const [asked, setAsked] = useState(false);
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setAsked(false), CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [asked]);

  function press() {
    if (sending.current) return;
    if (wallet.archived) {
      send(false);
    } else if (asked) {
      setAsked(false);
      send(true);
    } else {
      patch.reset();
      setAsked(true);
    }
  }

  function send(archived: boolean) {
    sending.current = true;
    patch.mutate(
      { id: wallet.id, patch: { archived } },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast(archived ? 'Wallet archived' : 'Wallet unarchived');
          if (archived) void navigate('/accounts');
        },
      },
    );
  }

  const idle = wallet.archived
    ? 'border-caspian/60 text-caspian active:bg-caspian/10 focus-visible:outline-caspian'
    : 'border-pomegranate/60 text-pomegranate active:bg-pomegranate/10 focus-visible:outline-pomegranate';
  const label = wallet.archived ? 'Unarchive wallet' : asked ? 'Tap again to archive' : 'Archive wallet';

  return (
    <div className="flex flex-col gap-3 px-2">
      <button
        type="button"
        onClick={press}
        disabled={patch.isPending}
        className={`h-12 w-full rounded-full border text-base font-semibold outline-offset-2 focus-visible:outline-2 disabled:opacity-60 ${
          asked ? 'border-pomegranate bg-pomegranate text-surface focus-visible:outline-pomegranate' : idle
        }`}
      >
        {label}
      </button>
      <SaveAlert message={patch.isError ? describeSaveError(patch.error, []).general : null} />
    </div>
  );
}

function RenameSheet({ wallet, open, onClose }: { wallet: WalletView; open: boolean; onClose: () => void }) {
  return (
    <BottomSheet open={open} onClose={onClose} title="Rename wallet">
      <RenameForm wallet={wallet} onRenamed={onClose} />
    </BottomSheet>
  );
}

function RenameForm({ wallet, onRenamed }: { wallet: WalletView; onRenamed: () => void }) {
  const { label, refused, change: changeLabel } = useWalletLabel(wallet.label);
  const patch = usePatchWallet();
  const errors = useFormErrors(patch, ['label']);
  const toast = useToast();
  const sending = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || refused) return;
    const trimmed = label.trim();
    const found: Record<string, string> = {};
    if (trimmed === '') found.label = 'Enter a name.';
    else if (trimmed.length > 60) found.label = 'Use 60 characters or fewer.';
    if (!errors.check(found)) return;
    if (trimmed === wallet.label) {
      onRenamed();
      return;
    }

    sending.current = true;
    patch.mutate(
      { id: wallet.id, patch: { label: trimmed } },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast('Wallet renamed');
          onRenamed();
        },
      },
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <TextField
        label="Label"
        value={label}
        onChange={(value) => {
          changeLabel(value);
          errors.changed('label');
        }}
        error={refused ? SECRET_ERROR : errors.fieldError('label')}
      />
      <SubmitButton pending={patch.isPending} disabled={refused} label="Save" pendingLabel="Saving…" />
      <SaveAlert message={errors.general} />
    </form>
  );
}
