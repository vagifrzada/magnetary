import { CURRENCIES, type CategoryView, type Currency, type TransactionView } from '@magnetary/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { AmountInput, Field, Select } from '../../../components/formControls';
import { useT } from '../../../lib/i18n';
import { messages } from './messages';

// The pickers only the transaction sheets use; the plain fields come from the shared form controls.

type CategoryChipsProps = {
  categories: CategoryView[];
  value: string | null;
  onChange: (id: string) => void;
  error?: string | null;
  /** Said when there is nothing to pick, for example "Add a category in Settings first.". */
  emptyMessage: string;
  /** Show only this many at first, with a button for the rest. */
  limit?: number;
};

/** Categories as big tap targets in one radio group, so arrow keys move through them. */
export function CategoryChips({ categories, value, onChange, error, emptyMessage, limit }: CategoryChipsProps) {
  const t = useT(messages);
  const [expanded, setExpanded] = useState(false);
  const shown = limit === undefined || expanded ? categories : categories.slice(0, limit);
  const labelId = useId();
  const group = useId();
  const errorId = `${group}-error`;
  // "More categories" goes away when pressed; focus moves on to the first category it brought.
  const firstMore = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (expanded) firstMore.current?.focus();
  }, [expanded]);
  return (
    <div>
      <p id={labelId} className="text-sm font-medium text-ink">
        {t.category}
      </p>
      {categories.length === 0 ? (
        <p className="mt-1.5 text-base text-ink">{emptyMessage}</p>
      ) : (
        <>
          <div
            role="radiogroup"
            aria-labelledby={labelId}
            aria-describedby={error ? errorId : undefined}
            className="mt-2 flex flex-wrap gap-2"
          >
            {shown.map((category, index) => (
              <label key={category.id} className="cursor-pointer">
                <input
                  ref={index === limit ? firstMore : undefined}
                  type="radio"
                  name={group}
                  checked={value === category.id}
                  onChange={() => onChange(category.id)}
                  className="peer sr-only"
                />
                <span className="flex min-h-11 items-center rounded-full border border-teal/55 bg-white px-4 text-base text-ink select-none peer-[:not(:checked)]:hover:border-teal peer-[:not(:checked)]:hover:bg-mist peer-checked:border-ink peer-checked:bg-ink peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal">
                  {category.name}
                </span>
              </label>
            ))}
          </div>
          {shown.length < categories.length && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="mt-1 inline-flex min-h-11 items-center rounded-full text-base font-medium text-teal outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
            >
              {t.moreCategories}
            </button>
          )}
        </>
      )}
      {error && (
        <p id={errorId} className="mt-1.5 text-sm text-pomegranate">
          {error}
        </p>
      )}
    </div>
  );
}

type OtherCurrencyProps = {
  /** Income is received, not paid, and the fields say so. */
  kind: TransactionView['kind'];
  /** The account's own currency, which is not offered as "another" one. */
  accountCurrency: Currency;
  currency: Currency | '';
  amount: string;
  onCurrencyChange: (currency: Currency | '') => void;
  onAmountChange: (amount: string) => void;
  amountError?: string | null;
};

/** For money paid or received in a currency other than the account's: the amount as it was. */
export function OtherCurrency({
  kind,
  accountCurrency,
  currency,
  amount,
  onCurrencyChange,
  onAmountChange,
  amountError,
}: OtherCurrencyProps) {
  const t = useT(messages);
  const income = kind === 'income';
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-sm font-medium text-ink">{income ? t.receivedOther : t.paidOther}</legend>
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3">
        <Field label={t.currency}>
          {(a11y) => (
            <Select
              {...a11y}
              value={currency}
              onChange={(event) => onCurrencyChange(event.target.value as Currency | '')}
            >
              <option value="">{t.sameAsAccount}</option>
              {CURRENCIES.filter((code) => code !== accountCurrency).map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={income ? t.amountReceived : t.amountPaid} error={amountError}>
          {(a11y) => (
            <AmountInput
              {...a11y}
              value={amount}
              onChange={onAmountChange}
              currency={currency || accountCurrency}
              disabled={currency === ''}
            />
          )}
        </Field>
      </div>
    </fieldset>
  );
}
