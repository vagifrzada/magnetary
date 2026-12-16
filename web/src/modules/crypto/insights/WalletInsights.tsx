import type { TokenView, WalletView } from '@magnetary/shared';
import { LoadError, SkeletonRows } from '../../../components/parts';
import { useT } from '../../../lib/i18n';
import { useWalletInsights } from '../hooks';
import { Activity } from './Activity';
import { Allocation } from './Allocation';
import { messages } from './messages';
import { MonthFlows } from './MonthFlows';
import { TokenResults } from './TokenResults';
import { WorthChart } from './WorthChart';

/** An archived wallet is never synced, so it never counts as waiting, whatever its chains say. */
const isSyncing = (wallet: WalletView) =>
  !wallet.archived && wallet.chains.some((chain) => chain.status === 'queued' || chain.status === 'syncing');

/** The wallet's worth over time, what it holds, its money by month, each token's result and its latest transfers. */
export function WalletInsights({ wallet, tokens }: { wallet: WalletView; tokens: TokenView[] }) {
  const t = useT(messages);
  const query = useWalletInsights(wallet.id, isSyncing(wallet));
  const data = query.data;

  if (data === undefined) {
    return query.isError ? (
      <LoadError message={t.loadFailed} onRetry={() => void query.refetch()} retrying={query.isFetching} />
    ) : (
      <SkeletonRows count={2} />
    );
  }

  return (
    <>
      <WorthChart points={data.worth} currency={data.currency} estimated={data.worthEstimated} />
      <div className="flex flex-col gap-3 lg:grid lg:grid-cols-2 lg:items-start">
        <Allocation tokens={tokens} currency={data.currency} />
        <MonthFlows months={data.months} currency={data.currency} />
      </div>
      <TokenResults tokens={data.tokens} currency={data.currency} />
      <Activity rows={data.activity} total={data.transfers} currency={data.currency} />
    </>
  );
}
