import { CURRENCIES, parseMoneyInput, type CategoryView, type Currency } from '@board/shared';
import {
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
} from 'react';

/** The amount as the API wants it ('12,50' gives '12.50'), or null when it is empty, zero or not an amount. */
export function parseAmount(raw: string): string | null {
  const parsed = parseMoneyInput(raw);
  return parsed !== null && /[1-9]/.test(parsed) ? parsed : null;
}

export const AMOUNT_MESSAGE = 'Enter an amount like 12.50.';

const REGULAR = 'h-12 text-base';
const INPUT =
  'block w-full rounded-xl border border-caspian/55 bg-surface px-3.5 text-ink placeholder:text-ink/65 focus:border-caspian focus:outline-2 focus:-outline-offset-2 focus:outline-caspian disabled:opacity-50 aria-invalid:border-pomegranate';

type A11y = { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string };

type FieldProps = {
  label: string;
  error?: string | null;
  children: (a11y: A11y) => ReactNode;
};

/** A label over a control, with the problem (if any) written under it and tied to it for screen readers. */
export function Field({ label, error, children }: FieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <div className="mt-1.5">
        {children({
          id,
          'aria-invalid': error ? true : undefined,
          'aria-describedby': error ? errorId : undefined,
        })}
      </div>
      {error && (
        <p id={errorId} className="mt-1.5 text-sm text-pomegranate">
          {error}
        </p>
      )}
    </div>
  );
}

type AmountInputProps = A11y & {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  /** The currency the amount is typed in, shown at the end of the field. */
  currency: Currency;
  disabled?: boolean;
  inputRef?: Ref<HTMLInputElement>;
};

/** A money field: decimal keypad on a phone, the currency code at its end. */
export function AmountInput({
  value,
  onChange,
  onBlur,
  currency,
  disabled,
  inputRef,
  ...a11y
}: AmountInputProps) {
  return (
    <div className="relative">
      <input
        {...a11y}
        ref={inputRef}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        className={`${INPUT} ${REGULAR} num pr-14`}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-sm font-medium text-ink/65"
      >
        {currency}
      </span>
    </div>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${INPUT} ${REGULAR}`} />;
}

/** A select with its own chevron, so it looks the same on every phone. `compact` is for filters. */
export function Select({
  children,
  compact = false,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { compact?: boolean }) {
  return (
    <div className="relative">
      <select
        {...props}
        className={`${INPUT} ${compact ? 'h-10 text-sm' : REGULAR} appearance-none pr-10`}
      >
        {children}
      </select>
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-caspian"
      >
        <path
          d="m5 8 5 5 5-5"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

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
export function CategoryChips({
  categories,
  value,
  onChange,
  error,
  emptyMessage,
  limit,
}: CategoryChipsProps) {
  const [expanded, setExpanded] = useState(false);
  const shown = limit === undefined || expanded ? categories : categories.slice(0, limit);
  const labelId = useId();
  const group = useId();
  const errorId = `${group}-error`;
  return (
    <div>
      <p id={labelId} className="text-sm font-medium text-ink">
        Category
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
            {shown.map((category) => (
              <label key={category.id} className="cursor-pointer">
                <input
                  type="radio"
                  name={group}
                  checked={value === category.id}
                  onChange={() => onChange(category.id)}
                  className="peer sr-only"
                />
                <span className="flex min-h-11 items-center rounded-full border border-caspian/55 bg-surface px-4 text-base text-ink select-none peer-checked:border-caspian peer-checked:bg-caspian peer-checked:text-surface peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-caspian">
                  {category.name}
                </span>
              </label>
            ))}
          </div>
          {shown.length < categories.length && (
            <button
              type="button"
              aria-expanded={false}
              onClick={() => setExpanded(true)}
              className="mt-1 inline-flex min-h-11 items-center rounded-full text-base font-medium text-caspian outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian"
            >
              More categories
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
  /** The account's own currency, which is not offered as "another" one. */
  accountCurrency: Currency;
  currency: Currency | '';
  amount: string;
  onCurrencyChange: (currency: Currency | '') => void;
  onAmountChange: (amount: string) => void;
  amountError?: string | null;
};

/** For an expense paid in a currency other than the account's: the amount as it was paid. */
export function OtherCurrency({
  accountCurrency,
  currency,
  amount,
  onCurrencyChange,
  onAmountChange,
  amountError,
}: OtherCurrencyProps) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-sm font-medium text-ink">Paid in another currency</legend>
      <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3">
        <Field label="Currency">
          {(a11y) => (
            <Select
              {...a11y}
              value={currency}
              onChange={(event) => onCurrencyChange(event.target.value as Currency | '')}
            >
              <option value="">Same as account</option>
              {CURRENCIES.filter((code) => code !== accountCurrency).map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Amount paid" error={amountError}>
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

/** The main action of a sheet: a full-width caspian pill. */
export const PRIMARY_BUTTON =
  'h-12 w-full rounded-full bg-caspian text-base font-semibold text-surface outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian active:bg-caspian/90 disabled:opacity-60';
