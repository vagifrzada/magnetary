import { CHAIN_NAMES, type Currency, type TokenView } from '@board/shared';
import { ArchivedGroup } from '../../components/ArchivedGroup';
import { RollingNumber } from '../../components/RollingNumber';
import { describeSaveError } from '../../lib/sheetErrors';
import { formatTokenAmount, tokenTitle } from './format';
import { useTokenMode } from './hooks';

type TokenListProps = {
  tokens: TokenView[];
  /** The currency `valueMinor` is in. */
  currency: Currency;
};

const ROW_BUTTON =
  'min-h-11 shrink-0 rounded-full px-3 text-sm font-semibold text-caspian outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian active:bg-caspian/10 disabled:opacity-60';

/** The tokens a wallet shows, then a closed fold with the ones it hides. */
export function TokenList({ tokens, currency }: TokenListProps) {
  const setMode = useTokenMode();
  const shown = tokens.filter((token) => token.visible);
  const hidden = tokens.filter((token) => !token.visible);

  const row = (token: TokenView) => {
    const last = setMode.variables;
    const isLast = last?.chain === token.chain && last.token === token.token;
    return (
      <TokenRow
        key={`${token.chain}:${token.token}`}
        token={token}
        currency={currency}
        busy={setMode.isPending && isLast}
        failure={setMode.isError && isLast ? describeSaveError(setMode.error, []).general : null}
        onChange={(mode) => setMode.mutate({ chain: token.chain, token: token.token, mode })}
      />
    );
  };

  return (
    <div className="flex flex-col gap-2">
      {shown.length > 0 ? (
        <ul>{shown.map(row)}</ul>
      ) : (
        <p className="px-2 text-base text-ink/65">No tokens to show yet.</p>
      )}
      {hidden.length > 0 && (
        <ArchivedGroup count={hidden.length} label="Hidden tokens">
          {hidden.map(row)}
        </ArchivedGroup>
      )}
    </div>
  );
}

type TokenRowProps = {
  token: TokenView;
  currency: Currency;
  busy: boolean;
  failure: string | null;
  onChange: (mode: 'hidden' | 'shown') => void;
};

function TokenRow({ token, currency, busy, failure, onChange }: TokenRowProps) {
  const title = tokenTitle(token);
  return (
    <li aria-label={title} className="border-b border-ink/10 px-2 py-2 last:border-b-0">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-medium text-ink">{title}</p>
          <p className="truncate text-sm text-ink/65">{CHAIN_NAMES[token.chain]}</p>
        </div>
        <div className="max-w-[45%] min-w-0 shrink-0 text-right">
          <p className="num truncate text-base text-ink">{formatTokenAmount(token.amount)}</p>
          <p className="num truncate text-sm text-ink/65">
            {token.valueMinor === null ? '—' : <RollingNumber minor={token.valueMinor} currency={currency} />}
          </p>
        </div>
        <button
          type="button"
          aria-label={`${token.visible ? 'Hide' : 'Show'} ${title}`}
          disabled={busy}
          onClick={() => onChange(token.visible ? 'hidden' : 'shown')}
          className={ROW_BUTTON}
        >
          {token.visible ? 'Hide' : 'Show'}
        </button>
      </div>
      {failure && (
        <p role="alert" className="text-sm text-pomegranate">
          {failure}
        </p>
      )}
    </li>
  );
}
