import { CHAIN_NAMES, FAMILY_NAMES, formatMoney, type WalletChainView, type WalletView } from '@magnetary/shared';
import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { DANGER_PILL_CLASS, SaveAlert, TILE_PILL_CLASS } from '../../components/formControls';
import { RollingNumber } from '../../components/RollingNumber';
import { useToast } from '../../components/Toast';
import { ApiError } from '../../lib/api';
import { tr, useT } from '../../lib/i18n';
import { describeSaveError, ratesMissingError, type KnownErrors } from '../../lib/sheetErrors';
import { useAsked } from '../../lib/useAsked';
import { BackLink, LoadError, SkeletonRows } from '../../components/parts';
import { chainStatusLine, formatGain, formatPercent, shortAddress } from './format';
import { usePatchWallet, useRefreshWallet, useWallet, type WalletDetail } from './hooks';
import { messages } from './messages';
import { WalletInsights } from './insights/WalletInsights';
import { TokenList } from './TokenList';
import { DeleteWalletDialog, RenameSheet } from './WalletActions';

/** A pill on the ink hero tile: white text on a lighter ink. */
const HERO_PILL =
  'inline-flex min-h-11 items-center rounded-full bg-white/15 px-4 text-sm font-semibold text-white outline-offset-2 focus-visible:outline-2 focus-visible:outline-white active:bg-white/25';

/** The total steps down a size past this many characters, so a long value still fits a 390 px phone. */
const LONG_VALUE = 11;

/** One wallet: what it holds and returned, how each chain is syncing, and its tokens. */
export function WalletPage() {
  const t = useT(messages);
  const { id = '' } = useParams();
  const query = useWallet(id);
  const detail = query.data;

  return (
    <div aria-busy={query.isPending || undefined} className="flex flex-col gap-3">
      <BackLink to="/accounts">{t.accounts}</BackLink>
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
  const t = useT(messages);
  if (error instanceof ApiError && error.status === 404) {
    return <p className="rounded-[26px] bg-white p-3.5 text-base text-ink">{t.noSuchWallet}</p>;
  }
  const message =
    error instanceof ApiError && error.code === 'rates_missing' ? ratesMissingError() : t.loadWalletFailed;
  return <LoadError message={message} onRetry={onRetry} retrying={retrying} />;
}

/** On the ink tile a gain is mint and a loss is rose; pomegranate would not read on ink. A zero stays white. */
function resultTone(value: number): string {
  return value > 0 ? 'text-gain' : value < 0 ? 'text-loss' : 'text-white';
}

function WalletBody({ detail }: { detail: WalletDetail }) {
  const t = useT(messages);
  const { wallet, currency } = detail;
  const toast = useToast();
  const [renameOpen, setRenameOpen] = useState(false);
  const roi = wallet.roi;
  const rows = [
    { name: t.moneyIn, value: formatMoney(roi.inMinor, currency), tone: 'text-white' },
    // Net in is money in less money out, not a result, so a negative one is not a loss.
    { name: t.netIn, value: formatMoney(roi.netInMinor, currency), tone: 'text-white' },
    { name: t.gain, value: formatGain(roi.roiMinor, currency), tone: resultTone(roi.roiMinor) },
    {
      name: t.return,
      value: roi.roiPct === null ? '—' : formatPercent(roi.roiPct),
      tone: roi.roiPct === null ? 'text-white' : resultTone(roi.roiPct),
    },
  ];
  const big = formatMoney(wallet.valueMinor, currency).length <= LONG_VALUE;

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(wallet.address);
      toast(t.addressCopied);
    } catch {
      toast(t.copyFailed, 'error');
    }
  }

  return (
    <>
      <header className="rounded-[30px] bg-night tile-dark px-[18px] py-4 text-white">
        <div className="flex items-start justify-between gap-3">
          <h1 className="min-w-0 text-xl leading-tight font-extrabold break-words">{wallet.label}</h1>
          <button type="button" onClick={() => setRenameOpen(true)} className={`-mt-1 shrink-0 ${HERO_PILL}`}>
            {t.rename}
          </button>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-white/75">
          <span>{FAMILY_NAMES[wallet.family]}</span>
          <span className="num">{shortAddress(wallet.address)}</span>
          <button type="button" onClick={() => void copyAddress()} className={HERO_PILL}>
            {t.copyAddress}
          </button>
        </div>
        <RollingNumber
          minor={wallet.valueMinor}
          currency={currency}
          className={`mt-2 block leading-none font-extrabold tracking-[-0.03em] wrap-anywhere text-white ${big ? 'text-[44px]' : 'text-[34px]'}`}
        />
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
          {rows.map((row) => (
            <div key={row.name} className="min-w-0">
              <dt className="text-xs font-semibold text-white/75">{row.name}</dt>
              <dd className={`num truncate text-base font-bold ${row.tone}`}>{row.value}</dd>
            </div>
          ))}
        </dl>
      </header>

      <WalletInsights wallet={wallet} tokens={detail.tokens} />

      <section aria-labelledby="wallet-networks" className="rounded-[26px] bg-white p-3.5">
        <h2 id="wallet-networks" className="text-xs font-semibold text-ink/72">
          {t.networks}
        </h2>
        <ul className="divide-y divide-ink/10">
          {wallet.chains.map((chain) => (
            <ChainRow key={chain.chain} wallet={wallet} chain={chain} />
          ))}
        </ul>
      </section>

      <section aria-labelledby="wallet-tokens" className="rounded-[26px] bg-white p-3.5">
        <h2 id="wallet-tokens" className="text-xs font-semibold text-ink/72">
          {t.tokens}
        </h2>
        <TokenList tokens={detail.tokens} currency={currency} />
      </section>

      <ArchiveAction wallet={wallet} />
      <DeleteAction wallet={wallet} />
      <RenameSheet wallet={wallet} open={renameOpen} onClose={() => setRenameOpen(false)} />
    </>
  );
}

const refreshErrors = (): KnownErrors => ({ wallet_archived: { message: tr(messages).unarchiveToRefresh } });

function ChainRow({ wallet, chain }: { wallet: WalletView; chain: WalletChainView }) {
  const t = useT(messages);
  const refresh = useRefreshWallet();
  const working = chain.status === 'queued' || chain.status === 'syncing';
  return (
    <li aria-label={CHAIN_NAMES[chain.chain]} className="py-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-ink">{CHAIN_NAMES[chain.chain]}</p>
          <p
            className={`text-xs font-semibold break-words ${chain.status === 'error' ? 'text-pomegranate' : 'text-ink/72'}`}
          >
            {chainStatusLine(chain, Date.now())}
          </p>
        </div>
        <button
          type="button"
          disabled={wallet.archived || working || refresh.isPending}
          onClick={() => refresh.mutate(wallet.id)}
          className={`shrink-0 ${TILE_PILL_CLASS}`}
        >
          {t.refresh}
        </button>
      </div>
      <SaveAlert message={refresh.isError ? describeSaveError(refresh.error, [], refreshErrors()).general : null} />
    </li>
  );
}

/** Archiving takes two taps, as deleting does: the first asks, the second archives. Unarchiving takes one. */
function ArchiveAction({ wallet }: { wallet: WalletView }) {
  const t = useT(messages);
  const toast = useToast();
  const navigate = useNavigate();
  const patch = usePatchWallet();
  const [asked, setAsked] = useAsked();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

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
          toast(archived ? t.walletArchived : t.walletUnarchived);
          if (archived) void navigate('/accounts');
        },
      },
    );
  }

  const idle = wallet.archived
    ? 'bg-white text-ink ring-1 ring-ink/20 active:bg-mist focus-visible:outline-teal'
    : 'bg-white text-pomegranate ring-1 ring-pomegranate/60 active:bg-pomegranate/10 focus-visible:outline-pomegranate';
  const label = wallet.archived ? t.unarchiveWallet : asked ? t.tapToArchive : t.archiveWallet;

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={press}
        disabled={patch.isPending}
        className={`h-12 w-full rounded-full text-base font-semibold outline-offset-2 focus-visible:outline-2 disabled:opacity-60 ${
          asked ? 'bg-pomegranate text-white focus-visible:outline-pomegranate' : idle
        }`}
      >
        {label}
      </button>
      <SaveAlert message={patch.isError ? describeSaveError(patch.error, []).general : null} />
    </div>
  );
}

/** Deletes the wallet after a confirmation, then leaves for Accounts. */
function DeleteAction({ wallet }: { wallet: WalletView }) {
  const t = useT(messages);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${DANGER_PILL_CLASS} self-center`}>
        {t.deleteConfirm}
      </button>
      <DeleteWalletDialog
        wallet={wallet}
        open={open}
        onClose={() => setOpen(false)}
        onDeleted={() => void navigate('/accounts')}
      />
    </>
  );
}
