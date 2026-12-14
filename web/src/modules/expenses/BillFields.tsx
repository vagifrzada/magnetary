import {
  CURRENCIES,
  formatMoney,
  type AccountView,
  type BillView,
  type CategoryView,
  type Currency,
} from '@magnetary/shared';
import type { ReactNode } from 'react';
import { SelectField, TextField, type Option } from '../../components/formControls';
import { LoadError } from '../../components/parts';
import { accountLabel } from '../../lib/format';
import type { useFormErrors } from '../../lib/useFormErrors';
import { parseAmountInput } from '../../lib/moneyInput';
import { useAccounts, useAllCategories } from '../money/public';

export type BillFieldValues = {
  name: string;
  amount: string;
  currency: Currency;
  categoryId: string;
  accountId: string;
};

type BillFieldsProps = {
  values: BillFieldValues;
  /** Sets one field. The field's message and the old failure are cleared by the caller's `errors`. */
  onChange: <K extends keyof BillFieldValues>(field: K, value: BillFieldValues[K]) => void;
  errors: ReturnType<typeof useFormErrors>;
  categories: CategoryView[];
  /** The bill being edited, whose own category stays on offer after it was archived; null for a new bill. */
  bill: Pick<BillView, 'categoryId'> | null;
};

/**
 * The amount field of a bill: an empty field is null (the amount changes from month to month and is typed when the
 * bill is paid), a valid amount is its decimal string, and anything else is undefined.
 */
export function parseBillAmount(text: string): string | null | undefined {
  if (text.trim() === '') return null;
  return parseAmountInput(text) ?? undefined;
}

/** A bill's amount for a list: "$100.00", or "Varies" when it changes from month to month. */
export function formatBillAmount(amountMinor: number | null, currency: Currency): string {
  return amountMinor === null ? 'Varies' : formatMoney(amountMinor, currency);
}

/** What is wrong with the fields a bill and a one-off bill share, by field; empty when they are fine. */
export function billFieldErrors(values: BillFieldValues): Record<string, string> {
  const found: Record<string, string> = {};
  const name = values.name.trim();
  if (name === '') found.name = 'Enter a name.';
  else if (name.length > 60) found.name = 'Use 60 characters or fewer.';
  if (parseBillAmount(values.amount) === undefined) found.amount = 'Enter an amount like 100.00.';
  if (values.categoryId === '') found.categoryId = 'Pick a category.';
  return found;
}

/** What the server's answers to saving a bill or a one-off bill mean for the fields they share. */
export const BILL_FIELD_FAILURES = {
  unknown_category: { message: 'Pick an expense category.', field: 'categoryId' },
  category_kind_mismatch: { message: 'Pick an expense category.', field: 'categoryId' },
  account_archived: { message: 'This account is archived.', field: 'accountId' },
  not_found: { message: 'That account no longer exists.' },
  id_conflict: { message: 'An earlier try may have been saved. Check the list, then save again.' },
};

/** A bill's form needs the categories to pick from, so it waits for them. */
export function WithCategories({ children }: { children: (categories: CategoryView[]) => ReactNode }) {
  const categories = useAllCategories();

  if (categories.data === undefined) {
    return categories.isError ? (
      <LoadError
        message="Couldn’t load your categories."
        onRetry={() => void categories.refetch()}
        retrying={categories.isFetching}
      />
    ) : (
      <p className="text-base text-ink/72">Loading your categories…</p>
    );
  }
  return children(categories.data);
}

const CURRENCY_OPTIONS = CURRENCIES.map((code) => ({ value: code, label: code }));

/** Active expense categories, plus the bill's own when it has since been archived. */
function categoryOptions(categories: CategoryView[], bill: Pick<BillView, 'categoryId'> | null): Option[] {
  const options = categories
    .filter((category) => category.kind === 'expense' && !category.archived)
    .map((category) => ({ value: category.id, label: category.name }));
  const own = categories.find((category) => category.id === bill?.categoryId);
  if (own && own.archived) options.push({ value: own.id, label: `${own.name} (archived)` });
  return bill === null ? [{ value: '', label: 'Pick a category' }, ...options] : options;
}

/** No default account, the active accounts, and the bill's own when it is no longer among them. */
function accountOptions(accounts: AccountView[], current: string): Option[] {
  const options = [
    { value: '', label: 'No default account' },
    ...accounts.map((account) => ({ value: account.id, label: accountLabel(account) })),
  ];
  if (current !== '' && !accounts.some((account) => account.id === current)) {
    options.push({ value: current, label: 'Archived account' });
  }
  return options;
}

/** What a bill costs and where it is filed: Name, Amount, Currency, Category and Default account. */
export function BillFields({ values, onChange, errors, categories, bill }: BillFieldsProps) {
  const accounts = useAccounts();

  /** Sets the field and clears its message, and the old failure. */
  function edit<K extends keyof BillFieldValues>(field: K) {
    return (value: BillFieldValues[K]) => {
      onChange(field, value);
      errors.changed(field);
    };
  }

  return (
    <>
      <TextField label="Name" value={values.name} onChange={edit('name')} error={errors.fieldError('name')} />
      <div className="grid grid-cols-[1fr_7rem] gap-3">
        <TextField
          label="Amount"
          value={values.amount}
          onChange={edit('amount')}
          error={errors.fieldError('amount')}
          hint="Leave empty if it changes every month."
          placeholder="Varies"
          inputMode="decimal"
          numeric
        />
        <SelectField
          label="Currency"
          value={values.currency}
          onChange={(value) => onChange('currency', value as Currency)}
          options={CURRENCY_OPTIONS}
        />
      </div>
      <SelectField
        label="Category"
        value={values.categoryId}
        onChange={edit('categoryId')}
        options={categoryOptions(categories, bill)}
        error={errors.fieldError('categoryId')}
      />
      {accounts.data === undefined && accounts.isError ? (
        <LoadError
          message="Couldn’t load your accounts."
          onRetry={() => void accounts.refetch()}
          retrying={accounts.isFetching}
        />
      ) : (
        <SelectField
          label="Default account"
          value={values.accountId}
          onChange={edit('accountId')}
          options={
            accounts.data === undefined
              ? [{ value: values.accountId, label: 'Loading…' }]
              : accountOptions(accounts.data, values.accountId)
          }
          error={errors.fieldError('accountId')}
        />
      )}
    </>
  );
}
