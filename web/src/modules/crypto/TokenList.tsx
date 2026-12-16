import { CHAIN_NAMES, type Currency, type TokenView } from '@magnetary/shared';
import { ArchivedGroup } from '../../components/ArchivedGroup';
import { TILE_PILL_CLASS } from '../../components/formControls';
import { RollingNumber } from '../../components/RollingNumber';
import { useT } from '../../lib/i18n';
import { describeSaveError } from '../../lib/sheetErrors';
import { formatTokenAmount, tokenTitle } from './format';
import { TokenIcon } from './TokenIcon';
import { useTokenMode } from './hooks';
import { messages } from './messages';

type TokenListProps = {
  tokens: TokenView[];
  /** The currency `valueMinor` is in. */
  currency: Currency;
};

/** The tokens a wallet shows, then a closed fold with the ones it hides. */
export function TokenList({ tokens, currency }: TokenListProps) {
  const t = useT(messages);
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
    <div className="flex flex-col">
      {shown.length > 0 ? (
        <ul className="divide-y divide-ink/10">{shown.map(row)}</ul>
      ) : (
        <p className="py-2 text-base text-ink/72">{t.noTokens}</p>
      )}
      {hidden.length > 0 && (
        <ArchivedGroup count={hidden.length} label={t.hiddenTokens} listClassName="divide-y divide-ink/10">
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
  const t = useT(messages);
  const title = tokenTitle(token);
  return (
    <li aria-label={title} className="py-2">
      <div className="flex items-center justify-between gap-3">
        <TokenIcon token={token} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold text-ink">{title}</p>
          <p className="truncate text-xs font-semibold text-ink/72">{CHAIN_NAMES[token.chain]}</p>
        </div>
        <div className="max-w-[45%] min-w-0 shrink-0 text-right">
          <p className="num truncate text-base font-bold text-ink">{formatTokenAmount(token.amount)}</p>
          <p className="num truncate text-xs font-semibold text-ink/72">
            {token.valueMinor === null ? '—' : <RollingNumber minor={token.valueMinor} currency={currency} />}
          </p>
        </div>
        <button
          type="button"
          aria-label={token.visible ? t.hideNamed(title) : t.showNamed(title)}
          disabled={busy}
          onClick={() => onChange(token.visible ? 'hidden' : 'shown')}
          className={`shrink-0 ${TILE_PILL_CLASS}`}
        >
          {token.visible ? t.hide : t.show}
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
