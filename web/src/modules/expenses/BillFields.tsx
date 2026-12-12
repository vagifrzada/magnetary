import { CURRENCIES, type AccountView, type BillView, type CategoryView, type Currency } from '@board/shared';
import { SelectField, TextField, type Option } from '../../components/formControls';
import { LoadError } from '../../components/parts';
import { accountLabel } from '../../lib/format';
import type { useFormErrors } from '../../lib/useFormErrors';
import { useAccounts } from '../money/public';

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
