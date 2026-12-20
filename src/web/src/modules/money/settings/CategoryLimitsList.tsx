import {
  DISPLAY_CURRENCIES,
  formatMoney,
  fromMinor,
  type CategoryCreate,
  type CategoryPatch,
  type CategoryView,
  type DisplayCurrency,
} from '@magnetary/shared';
import { useId, useRef, useState, type FormEvent } from 'react';
import { ArchivedGroup } from '../../../components/ArchivedGroup';
import { BottomSheet } from '../../../components/BottomSheet';
import {
  SaveAlert,
  Segmented,
  SECONDARY_BUTTON_CLASS,
  SubmitButton,
  TextField,
  DANGER_PILL_CLASS,
  PlusIcon,
  TILE_PILL_CLASS,
} from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { useCurrency } from '../../../lib/currency';
import { tr, useT } from '../../../lib/i18n';
import { parseAmountInput } from '../../../lib/moneyInput';
import { newId } from '../../../lib/newId';
import { useWhenQueued } from '../../../offline';
import { useAllCategories } from '../hooks';
import { offlineError } from '../../../lib/sheetErrors';
import { useFormErrors } from '../../../lib/useFormErrors';
import { LoadError, SkeletonRows } from '../../../components/parts';
import { DeleteCategoryDialog } from './DeleteCategoryDialog';
import { useCreateCategory, useUpdateCategory } from './hooks';
import { messages } from './messages';

/** What to change in the category sheet: a category to edit, or 'new'. */
type Target = CategoryView | 'new';

/** Expense, income and both-kind categories, with the monthly limit of each one that holds expenses. */
export function CategoryLimitsList() {
  const t = useT(messages);
  const categories = useAllCategories();
  const update = useUpdateCategory();
  const toast = useToast();
  const [target, setTarget] = useState<Target>('new');
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<CategoryView | null>(null);
  const titleId = useId();

  // The system category (Unrecorded) belongs to the app and is never edited here.
  const editable = categories.data?.filter((category) => category.kind !== 'system') ?? [];
  const active = editable.filter((category) => !category.archived);
  const archived = editable.filter((category) => category.archived);

  function openSheet(next: Target) {
    setTarget(next);
    setOpen(true);
  }

  function unarchive(category: CategoryView) {
    update.mutate({ id: category.id, patch: { archived: false } }, { onSuccess: () => toast(t.categoryUnarchived) });
  }

  const failureOf = (category: CategoryView): string | null =>
    update.isError && update.variables?.id === category.id ? unarchiveError(update.error) : null;

  return (
    <section
      aria-labelledby={titleId}
      aria-busy={categories.isPending || undefined}
      className="rounded-[26px] bg-white p-3.5"
    >
      <div className="flex min-h-10 items-center justify-between gap-3">
        <h2 id={titleId} className="text-xl font-extrabold tracking-[-0.01em] text-ink">
          {t.categoriesAndLimits}
        </h2>
        {categories.data !== undefined && (
          <button type="button" onClick={() => openSheet('new')} className={TILE_PILL_CLASS}>
            <PlusIcon />
            {t.newCategory}
          </button>
        )}
      </div>
      {categories.data === undefined ? (
        categories.isError ? (
          <LoadError
            message={t.loadFailed}
            onRetry={() => void categories.refetch()}
            retrying={categories.isFetching}
          />
        ) : (
          <SkeletonRows count={4} />
        )
      ) : (
        <>
          {active.length === 0 && <p className="py-3 text-base text-ink/72">{t.noCategories}</p>}
          <CategoryGroup
            title={t.expenses}
            categories={active.filter((category) => category.kind === 'expense')}
            onEdit={openSheet}
          />
          <CategoryGroup
            title={t.expensesAndIncome}
            categories={active.filter((category) => category.kind === 'both')}
            onEdit={openSheet}
          />
          <CategoryGroup
            title={t.income}
            categories={active.filter((category) => category.kind === 'income')}
            onEdit={openSheet}
          />
          {archived.length > 0 && (
            <ArchivedGroup count={archived.length} listClassName="divide-y divide-ink/10">
              {archived.map((category) => (
                <li key={category.id} aria-label={category.name} className="py-2">
                  <div className="flex min-h-12 items-center justify-between gap-4">
                    <span className="min-w-0 truncate text-base text-ink/72">{category.name}</span>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        aria-label={t.unarchiveNamed(category.name)}
                        disabled={update.isPending && update.variables?.id === category.id}
                        onClick={() => unarchive(category)}
                        className={TILE_PILL_CLASS}
                      >
                        {t.unarchive}
                      </button>
                      <button
                        type="button"
                        aria-label={t.deleteNamed(category.name)}
                        onClick={() => setDeleting(category)}
                        className={DANGER_PILL_CLASS}
                      >
                        {t.delete}
                      </button>
                    </div>
                  </div>
                  {failureOf(category) && (
                    <p role="alert" className="pb-1 text-sm text-pomegranate">
                      {failureOf(category)}
                    </p>
                  )}
                </li>
              ))}
            </ArchivedGroup>
          )}
        </>
      )}
      <BottomSheet open={open} onClose={() => setOpen(false)} title={target === 'new' ? t.newCategory : t.editCategory}>
        <CategoryForm category={target === 'new' ? null : target} onDone={() => setOpen(false)} />
      </BottomSheet>
      <DeleteCategoryDialog category={deleting} categories={categories.data ?? []} onClose={() => setDeleting(null)} />
    </section>
  );
}

function unarchiveError(error: unknown): string {
  return error instanceof ApiError && error.status === 0 ? offlineError() : tr(messages).unarchiveFailed;
}

type CategoryGroupProps = {
  title: string;
  categories: CategoryView[];
  onEdit: (category: CategoryView) => void;
};

function CategoryGroup({ title, categories, onEdit }: CategoryGroupProps) {
  const t = useT(messages);
  const titleId = useId();
  if (categories.length === 0) return null;

  return (
    <div className="mt-3">
      <h3 id={titleId} className="text-xs font-semibold text-ink/72">
        {title}
      </h3>
      <ul aria-labelledby={titleId} className="divide-y divide-ink/10">
        {categories.map((category) => (
          <li key={category.id} aria-label={category.name}>
            <button
              type="button"
              aria-label={t.editNamed(category.name)}
              onClick={() => onEdit(category)}
              className="block min-h-12 w-full rounded-[16px] px-1 py-2 text-left outline-offset-0 focus-visible:outline-2 focus-visible:outline-teal active:bg-mist"
            >
              <span className="flex items-center justify-between gap-4">
                <span className="min-w-0 truncate text-base font-semibold text-ink">{category.name}</span>
                {category.kind !== 'income' && (
                  <span className="num shrink-0 text-xs font-semibold text-ink/72">
                    {category.limitMinor === null || category.limitCurrency === null
                      ? t.noLimit
                      : t.limitOf(formatMoney(category.limitMinor, category.limitCurrency))}
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const LIMIT_CURRENCIES = DISPLAY_CURRENCIES.map((code) => ({ value: code, label: code }));
const FIELDS = ['name', 'limitAmount'];
const known = () => ({
  duplicate_name: { message: tr(messages).duplicateName, field: 'name' },
  system_category: { message: tr(messages).systemCategory },
  not_found: { message: tr(messages).categoryGone },
  kind_in_use: { message: tr(messages).kindInUse },
});

/** True when the change takes the limit away and nothing else, so the toast can say so. */
function onlyRemovesLimit(change: CategoryPatch): boolean {
  return change.limitAmount === null && change.limitCurrency === null && Object.keys(change).length === 2;
}

type CategoryFormProps = {
  /** The category to edit, or null for a new one. */
  category: CategoryView | null;
  onDone: () => void;
};

function CategoryForm({ category, onDone }: CategoryFormProps) {
  const t = useT(messages);
  const kinds = [
    { value: 'expense', label: t.kindExpense },
    { value: 'income', label: t.kindIncome },
    { value: 'both', label: t.kindBoth },
  ];
  const { currency: displayCurrency } = useCurrency();
  const [name, setName] = useState(category?.name ?? '');
  const [kind, setKind] = useState<CategoryCreate['kind']>(
    category && category.kind !== 'system' ? category.kind : 'expense',
  );
  const [limit, setLimit] = useState(category?.limitMinor != null ? fromMinor(category.limitMinor) : '');
  const [limitCurrency, setLimitCurrency] = useState<DisplayCurrency>(category?.limitCurrency ?? displayCurrency);
  const create = useCreateCategory();
  const update = useUpdateCategory();
  const errors = useFormErrors(category ? update : create, FIELDS, known());
  const toast = useToast();
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);
  const hasLimit = category !== null && category.limitMinor !== null;
  // A change that waits in the offline queue closes the sheet at once (the toast comes from the hook).
  useWhenQueued(category ? update : create, onDone);

  /** Sends a change to the category being edited, once, and closes the sheet when it is saved. */
  function patch(change: CategoryPatch, done: string) {
    if (category === null || sending.current) return;
    sending.current = true;
    update.mutate(
      { id: category.id, patch: change },
      {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast(done);
          onDone();
        },
      },
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const trimmed = name.trim();
    const withLimit = kind !== 'income' && limit.trim() !== '';
    const limitAmount = withLimit ? parseAmountInput(limit) : null;
    const found: Record<string, string> = {};
    if (trimmed === '') found.name = t.enterName;
    else if (trimmed.length > 40) found.name = t.nameTooLong;
    if (withLimit && limitAmount === null) found.limitAmount = t.limitInvalid;
    if (!errors.check(found)) return;

    if (category === null) {
      sending.current = true;
      const id = newId();
      const body: CategoryCreate & { id: string } =
        limitAmount === null ? { id, name: trimmed, kind } : { id, name: trimmed, kind, limitAmount, limitCurrency };
      create.mutate(body, {
        onSettled: () => {
          sending.current = false;
        },
        onSuccess: () => {
          toast(t.categoryAdded);
          onDone();
        },
      });
      return;
    }

    // Only what changed goes to the server; the two limit fields always travel together.
    const change: CategoryPatch = {};
    if (trimmed !== category.name) change.name = trimmed;
    // Turning it into an income category drops its limit on the server.
    if (kind !== category.kind) change.kind = kind;
    if (kind !== 'income') {
      const current = category.limitMinor === null ? null : fromMinor(category.limitMinor);
      if (limitAmount === null) {
        if (current !== null) Object.assign(change, { limitAmount: null, limitCurrency: null });
      } else if (limitAmount !== current || limitCurrency !== category.limitCurrency) {
        Object.assign(change, { limitAmount, limitCurrency });
      }
    }
    if (Object.keys(change).length === 0) onDone();
    else patch(change, onlyRemovesLimit(change) ? t.limitRemoved : t.categorySaved);
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <TextField
        label={t.name}
        value={name}
        onChange={(value) => {
          setName(value);
          errors.changed('name');
        }}
        error={errors.fieldError('name')}
      />
      <Segmented
        legend={t.kind}
        value={kind}
        onChange={(value) => setKind(value as CategoryCreate['kind'])}
        options={kinds}
      />
      {kind !== 'income' && (
        <>
          <TextField
            label={t.limit}
            value={limit}
            onChange={(value) => {
              setLimit(value);
              errors.changed('limitAmount');
            }}
            error={errors.fieldError('limitAmount')}
            inputMode="decimal"
            placeholder={t.noLimit}
            numeric
          />
          <Segmented
            legend={t.limitCurrency}
            value={limitCurrency}
            onChange={(value) => setLimitCurrency(value as DisplayCurrency)}
            options={LIMIT_CURRENCIES}
          />
        </>
      )}
      <SubmitButton
        pending={create.isPending || update.isPending}
        label={category === null ? t.addCategory : t.save}
        pendingLabel={category === null ? t.addingCategory : t.saving}
      />
      {category !== null && (
        <div className="flex flex-wrap gap-3">
          {hasLimit && (
            <button
              type="button"
              disabled={update.isPending}
              onClick={() => patch({ limitAmount: null, limitCurrency: null }, t.limitRemoved)}
              className={SECONDARY_BUTTON_CLASS}
            >
              {t.removeLimit}
            </button>
          )}
          <button
            type="button"
            disabled={update.isPending}
            onClick={() => patch({ archived: true }, t.categoryArchived)}
            className={SECONDARY_BUTTON_CLASS}
          >
            {t.archiveCategory}
          </button>
        </div>
      )}
      <SaveAlert message={errors.general} />
    </form>
  );
}
