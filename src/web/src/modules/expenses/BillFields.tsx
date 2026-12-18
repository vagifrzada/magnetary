import {
  categoryFits,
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
import { tr, useT } from '../../lib/i18n';
import type { useFormErrors } from '../../lib/useFormErrors';
import { parseAmountInput } from '../../lib/moneyInput';
import { useAccounts, useAllCategories } from '../money/public';
import { messages } from './messages';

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
  return amountMinor === null ? tr(messages).varies : formatMoney(amountMinor, currency);
}

/** What is wrong with the fields a bill and a one-off bill share, by field; empty when they are fine. */
export function billFieldErrors(values: BillFieldValues): Record<string, string> {
  const t = tr(messages);
  const found: Record<string, string> = {};
  const name = values.name.trim();
  if (name === '') found.name = t.enterName;
  else if (name.length > 60) found.name = t.nameTooLong;
  if (parseBillAmount(values.amount) === undefined) found.amount = t.enterAmount;
  if (values.categoryId === '') found.categoryId = t.pickCategoryError;
  return found;
}

/** What the server's answers to saving a bill or a one-off bill mean for the fields they share. */
export function billFieldFailures() {
  const t = tr(messages);
  return {
    unknown_category: { message: t.pickExpenseCategory, field: 'categoryId' },
    category_kind_mismatch: { message: t.pickExpenseCategory, field: 'categoryId' },
    account_archived: { message: t.accountArchived, field: 'accountId' },
    not_found: { message: t.accountGone },
    id_conflict: { message: t.idConflict },
  };
}

/** A bill's form needs the categories to pick from, so it waits for them. */
export function WithCategories({ children }: { children: (categories: CategoryView[]) => ReactNode }) {
  const t = useT(messages);
  const categories = useAllCategories();

  if (categories.data === undefined) {
    return categories.isError ? (
      <LoadError
        message={t.categoriesFailed}
        onRetry={() => void categories.refetch()}
        retrying={categories.isFetching}
      />
    ) : (
      <p className="text-base text-ink/72">{t.categoriesLoading}</p>
    );
  }
  return children(categories.data);
}

const CURRENCY_OPTIONS = CURRENCIES.map((code) => ({ value: code, label: code }));

/** Active expense categories, plus the bill's own when it has since been archived. */
function categoryOptions(categories: CategoryView[], bill: Pick<BillView, 'categoryId'> | null): Option[] {
  const t = tr(messages);
  const options = categories
    .filter((category) => categoryFits(category.kind, 'expense') && !category.archived)
    .map((category) => ({ value: category.id, label: category.name }));
  const own = categories.find((category) => category.id === bill?.categoryId);
  if (own && own.archived) options.push({ value: own.id, label: t.archivedSuffix(own.name) });
  return bill === null ? [{ value: '', label: t.pickCategory }, ...options] : options;
}

/** No default account, the active accounts, and the bill's own when it is no longer among them. */
function accountOptions(accounts: AccountView[], current: string): Option[] {
  const t = tr(messages);
  const options = [
    { value: '', label: t.noDefaultAccount },
    ...accounts.map((account) => ({ value: account.id, label: accountLabel(account) })),
  ];
  if (current !== '' && !accounts.some((account) => account.id === current)) {
    options.push({ value: current, label: t.archivedAccount });
  }
  return options;
}

/** What a bill costs and where it is filed: Name, Amount, Currency, Category and Default account. */
export function BillFields({ values, onChange, errors, categories, bill }: BillFieldsProps) {
  const t = useT(messages);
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
      <TextField label={t.name} value={values.name} onChange={edit('name')} error={errors.fieldError('name')} />
      <div className="grid grid-cols-[1fr_7rem] gap-3">
        <TextField
          label={t.amount}
          value={values.amount}
          onChange={edit('amount')}
          error={errors.fieldError('amount')}
          hint={t.amountHint}
          placeholder={t.varies}
          inputMode="decimal"
          numeric
        />
        <SelectField
          label={t.currency}
          value={values.currency}
          onChange={(value) => onChange('currency', value as Currency)}
          options={CURRENCY_OPTIONS}
        />
      </div>
      <SelectField
        label={t.category}
        value={values.categoryId}
        onChange={edit('categoryId')}
        options={categoryOptions(categories, bill)}
        error={errors.fieldError('categoryId')}
      />
      {accounts.data === undefined && accounts.isError ? (
        <LoadError message={t.accountsFailed} onRetry={() => void accounts.refetch()} retrying={accounts.isFetching} />
      ) : (
        <SelectField
          label={t.defaultAccount}
          value={values.accountId}
          onChange={edit('accountId')}
          options={
            accounts.data === undefined
              ? [{ value: values.accountId, label: t.loading }]
              : accountOptions(accounts.data, values.accountId)
          }
          error={errors.fieldError('accountId')}
        />
      )}
    </>
  );
}
