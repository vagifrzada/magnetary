import {
  addDays,
  CURRENCIES,
  MAX_EXTRA_CATEGORIES,
  MAX_TAGS,
  TagName,
  type CategoryView,
  type Currency,
  type TagView,
  type TransactionView,
} from '@magnetary/shared';
import { useId, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { DATE_FIELD_CLASS, DatePicker } from '../../../components/DatePicker';
import { AmountInput, Field, PlusIcon, Select, TextInput } from '../../../components/formControls';
import { ApiError } from '../../../lib/api';
import { useT } from '../../../lib/i18n';
import { newId } from '../../../lib/newId';
import { useWhenQueued } from '../../../offline';
import { useTags } from '../hooks';
import { useCreateCategory } from '../settings/hooks';
import { useCreateTag } from '../tags/hooks';
import { messages } from './messages';

/** The longest category name the server takes. */
const CATEGORY_NAME_MAX = 40;

// The pickers only the transaction sheets use; the plain fields come from the shared form controls.

type CategoryPickerProps = {
  /** The kind a category made here gets; the sheet's own. */
  kind: 'expense' | 'income';
  /** The categories to offer, in the order to show them. */
  categories: CategoryView[];
  /** The main category: the one the amount counts in. */
  value: string | null;
  /** More categories; the amount never counts in them. */
  extras: string[];
  onChange: (value: string | null, extras: string[]) => void;
  /** Told about a category made here, after it is picked. */
  onCreated?: (category: CategoryView) => void;
  error?: string | null;
  className?: string;
};

/** Case and the spaces around a name don't make it another category. */
function fold(text: string): string {
  return text.trim().toLocaleLowerCase();
}

/**
 * Categories as big tap targets under a box that filters them as it is typed in. Several can be picked: the first is
 * the main category (the amount counts in it alone), the others are extra categories. Unpicking the main one makes the first extra one
 * main. A name no category has yet can be made on the spot: it joins the person's categories with the sheet's kind
 * and is picked. Enter in the box picks the one category it matches, or makes the new one. The chips are one tab stop;
 * the arrow keys move between them and Space picks or unpicks.
 */
export function CategoryPicker({
  kind,
  categories,
  value,
  extras,
  onChange,
  onCreated,
  error,
  className = '',
}: CategoryPickerProps) {
  const t = useT(messages);
  const create = useCreateCategory();
  const [query, setQuery] = useState('');
  const [focusId, setFocusId] = useState<string | null>(null);
  const chips = useRef<HTMLDivElement>(null);
  const labelId = useId();
  const group = useId();
  const hintId = `${group}-hint`;
  const mainId = `${group}-main`;
  const errorId = `${group}-error`;
  const createErrorId = `${group}-create-error`;

  const needle = fold(query);
  const shown = needle === '' ? categories : categories.filter((category) => fold(category.name).includes(needle));
  const exact = categories.find((category) => fold(category.name) === needle);
  const canCreate = needle !== '' && exact === undefined;
  const full = value !== null && extras.length >= MAX_EXTRA_CATEGORIES;
  // The chip Tab lands on: the last one focused, else the main category, else the first.
  const tabStop =
    shown.find((category) => category.id === focusId)?.id ??
    shown.find((category) => category.id === value)?.id ??
    shown[0]?.id;

  const failedName = create.variables?.name ?? '';
  const createError =
    create.error === null
      ? null
      : create.error instanceof ApiError && create.error.code === 'duplicate_name'
        ? t.categoryTaken(failedName)
        : t.createCategoryFailed;

  /** Adds a category: as the main one while there is none, else as an extra one. */
  function add(id: string) {
    if (id === value || extras.includes(id)) return;
    if (value === null) onChange(id, extras);
    else if (!full) onChange(value, [...extras, id]);
  }

  function toggle(id: string) {
    if (id === value) onChange(extras[0] ?? null, extras.slice(1));
    else if (extras.includes(id))
      onChange(
        value,
        extras.filter((extra) => extra !== id),
      );
    else add(id);
    setQuery('');
    create.reset();
  }

  function pick(id: string) {
    add(id);
    setQuery('');
    create.reset();
  }

  // A create that waits in the offline queue is picked at once (the category is already in the list); the one that
  // finishes later must not pick it a second time.
  const finished = useRef<string | null>(null);
  function finish(category: CategoryView) {
    if (finished.current === category.id) return;
    finished.current = category.id;
    setQuery('');
    add(category.id);
    onCreated?.(category);
  }

  useWhenQueued(
    create,
    () => {
      const body = create.variables;
      if (!body) return;
      finish({
        id: body.id,
        name: body.name,
        kind: body.kind,
        limitMinor: null,
        limitCurrency: null,
        position: 0,
        archived: false,
      });
    },
    { quiet: true },
  );

  function make() {
    const name = query.trim().slice(0, CATEGORY_NAME_MAX);
    if (name === '' || create.isPending) return;
    create.mutate({ id: newId(), name, kind }, { onSuccess: finish });
  }

  function onSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    // Escape empties the box first; only a second one closes the sheet.
    if (event.key === 'Escape' && query !== '') {
      event.preventDefault();
      event.stopPropagation();
      setQuery('');
      return;
    }
    if (event.key !== 'Enter') return;
    // Enter here never sends the whole form.
    event.preventDefault();
    const only = exact ?? (shown.length === 1 ? shown[0] : undefined);
    if (only) pick(only.id);
    else if (canCreate) make();
  }

  function onChipsKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (step === undefined) return;
    const boxes = [...(chips.current?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? [])];
    const at = boxes.indexOf(document.activeElement as HTMLInputElement);
    if (at === -1) return;
    event.preventDefault();
    boxes[(at + step + boxes.length) % boxes.length]?.focus();
  }

  return (
    <div className={`flex min-w-0 flex-col ${className}`}>
      <p id={labelId} className="text-sm font-medium text-ink">
        {t.category}
      </p>
      <p id={hintId} className="text-sm text-ink/72">
        {t.extrasHint}
      </p>
      <span id={mainId} className="sr-only">
        {t.mainCategory}
      </span>
      <div className="relative mt-2">
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-ink/72"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
        >
          <circle cx="8.5" cy="8.5" r="5.5" />
          <path d="m13 13 4 4" />
        </svg>
        <TextInput
          type="search"
          aria-label={t.findCategory}
          aria-describedby={createError ? createErrorId : undefined}
          placeholder={t.findCategory}
          autoComplete="off"
          enterKeyHint="done"
          maxLength={CATEGORY_NAME_MAX}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (create.error !== null) create.reset();
          }}
          onKeyDown={onSearchKey}
          className="pl-10"
        />
      </div>

      {canCreate && (
        <button
          type="button"
          onClick={make}
          disabled={create.isPending || full}
          className="mt-2.5 flex min-h-14 w-full items-center gap-3 rounded-[14px] border border-dashed border-teal/55 bg-teal/[0.04] px-3.5 py-2 text-left outline-offset-2 transition-colors hover:bg-teal/[0.09] focus-visible:outline-2 focus-visible:outline-teal disabled:opacity-60"
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-teal text-white">
            <PlusIcon />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-base font-semibold text-teal">
              {create.isPending ? t.creatingCategory : t.createCategory(query.trim())}
            </span>
            <span className="block text-sm text-ink/72">{t.newCategoryOfKind[kind]}</span>
          </span>
        </button>
      )}
      {createError && (
        <p id={createErrorId} role="alert" className="mt-1.5 text-sm text-pomegranate">
          {createError}
        </p>
      )}

      {categories.length === 0
        ? !canCreate && <p className="mt-3 text-base text-ink/72">{t.noCategoriesYet}</p>
        : shown.length > 0 && (
            // The list scrolls inside its own box; the padding keeps the focus ring of an edge chip in view.
            <div
              ref={chips}
              role="group"
              aria-labelledby={labelId}
              aria-describedby={[hintId, error ? errorId : null].filter(Boolean).join(' ')}
              onKeyDown={onChipsKey}
              className="-mx-1 mt-2 flex max-h-56 flex-wrap content-start gap-2 overflow-y-auto overscroll-contain p-1 md:max-h-[19.5rem]"
            >
              {shown.map((category) => {
                const main = category.id === value;
                const extra = extras.includes(category.id);
                return (
                  <label key={category.id} className="cursor-pointer">
                    <input
                      type="checkbox"
                      checked={main || extra}
                      disabled={full && !main && !extra}
                      tabIndex={category.id === tabStop ? 0 : -1}
                      aria-describedby={main ? mainId : undefined}
                      onFocus={() => setFocusId(category.id)}
                      onChange={() => toggle(category.id)}
                      className="peer sr-only"
                    />
                    <span
                      className={`flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-base select-none peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal peer-disabled:opacity-50 ${
                        main
                          ? 'border-ink bg-ink text-white'
                          : extra
                            ? 'border-ink bg-ink/[0.07] text-ink'
                            : 'border-teal/55 bg-white text-ink hover:border-teal hover:bg-mist'
                      }`}
                    >
                      {extra && (
                        <svg aria-hidden="true" viewBox="0 0 16 16" className="-ml-1 size-4 shrink-0" fill="none">
                          <path
                            d="m3.5 8.5 3 3 6-7"
                            stroke="currentColor"
                            strokeWidth={2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                      {category.name}
                      {main && (
                        <span
                          aria-hidden="true"
                          className="-mr-1.5 ml-0.5 rounded-full bg-white/20 px-2 py-0.5 text-xs font-semibold"
                        >
                          {t.main}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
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
  /** The legend is read out but not shown, for when a button with the same words opened the fields. */
  legendHidden?: boolean;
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
  legendHidden = false,
}: OtherCurrencyProps) {
  const t = useT(messages);
  const income = kind === 'income';
  return (
    <fieldset className="min-w-0">
      <legend className={legendHidden ? 'sr-only' : 'mb-1.5 text-sm font-medium text-ink'}>
        {income ? t.receivedOther : t.paidOther}
      </legend>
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

// The layout both transaction sheets share (Add expense or income, and opening a row): one column on a phone, and on
// a desktop the amount and its details on the left with the categories filling the right column.

/** The form: five rows on the left, the last one taking what is left, so the fields never spread apart. */
export const SHEET_GRID_CLASS = 'grid grid-cols-1 gap-5 md:grid-cols-2 md:grid-rows-[repeat(5,auto)_1fr] md:gap-x-10';
/** The categories: the right column, from the top to the last row. */
export const CATEGORY_COLUMN_CLASS = 'md:col-start-2 md:row-span-6 md:row-start-1';
/**
 * The buttons at the foot: they stay in reach while the fields scroll under them, and the sheet's bottom padding is
 * covered too, so nothing peeks out below.
 */
export const SHEET_FOOTER_CLASS =
  'sticky bottom-0 -mx-5 bg-white px-5 pt-2 after:absolute after:inset-x-0 after:top-full after:h-[calc(1.5rem+env(safe-area-inset-bottom))] after:bg-white sm:-mx-7 sm:px-7 md:col-span-2';

type DateFieldProps = {
  error: string | null;
  value: string;
  onChange: (value: string) => void;
  /** The user's today, which Today and Yesterday count from. */
  today: string;
};

/** The day of the row, with Today and Yesterday a tap away. */
export function DateField({ error, value, onChange, today }: DateFieldProps) {
  const t = useT(messages);
  const yesterday = addDays(today, -1);
  return (
    <Field label={t.date} error={error}>
      {(a11y) => (
        <div className="flex flex-wrap gap-2">
          <DatePicker {...a11y} value={value} onChange={onChange} className={`${DATE_FIELD_CLASS} min-w-48 flex-1`} />
          <DayButton label={t.today} pressed={value === today} onClick={() => onChange(today)} />
          <DayButton label={t.yesterday} pressed={value === yesterday} onClick={() => onChange(yesterday)} />
        </div>
      )}
    </Field>
  );
}

type OtherCurrencySectionProps = OtherCurrencyProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** The other currency behind a button with its own name ("Paid in another currency"), shut until it is wanted. */
export function OtherCurrencySection({ open, onOpenChange, ...fields }: OtherCurrencySectionProps) {
  const t = useT(messages);
  const id = useId();
  return (
    <div className="self-start">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => onOpenChange(!open)}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full text-base font-medium text-teal outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
      >
        {fields.kind === 'income' ? t.receivedOther : t.paidOther}
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`}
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
      </button>
      {open && (
        <div id={id} className="mt-2">
          <OtherCurrency {...fields} legendHidden />
        </div>
      )}
    </div>
  );
}

/** A value that can't be changed here, shown where its field would be (the account of a saved row). */
export function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-sm font-medium text-ink">{label}</p>
      <p className="mt-1.5 flex h-12 items-center truncate rounded-[14px] bg-mist px-3.5 text-base text-ink">{value}</p>
    </div>
  );
}

type AmountHeroProps = {
  label: string;
  error: string | null;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  currency: Currency;
  /** The panel's fill: mist for an expense, mint for income. */
  tone: string;
  inputRef?: Ref<HTMLInputElement>;
};

/** The amount as the sheet's one big figure: a large field on a tinted panel, the currency beside it. */
export function AmountHero({ label, error, value, onChange, onBlur, currency, tone, inputRef }: AmountHeroProps) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div>
      <div
        className={`rounded-[22px] px-4 pt-3 pb-2 outline-offset-2 outline-teal focus-within:outline-2 ${tone} ${
          error ? 'ring-2 ring-pomegranate' : ''
        }`}
      >
        <label htmlFor={id} className="text-sm font-medium text-ink/72">
          {label}
        </label>
        <div className="flex items-center gap-3">
          <input
            ref={inputRef}
            data-autofocus=""
            id={id}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onBlur={onBlur}
            className="num h-14 min-w-0 flex-1 bg-transparent text-[40px] leading-none font-extrabold tracking-[-0.02em] text-ink placeholder:text-ink/72 focus:outline-none"
          />
          <span
            aria-hidden="true"
            className="shrink-0 rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-ink"
          >
            {currency}
          </span>
        </div>
      </div>
      {error && (
        <p id={errorId} className="mt-1.5 text-sm text-pomegranate">
          {error}
        </p>
      )}
    </div>
  );
}

/** A one-tap date (Today, Yesterday): ink while it is the chosen day. */
function DayButton({ label, pressed, onClick }: { label: string; pressed: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`h-12 shrink-0 rounded-full px-4 text-sm font-semibold outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-teal ${
        pressed ? 'bg-ink text-white' : 'bg-teal/[0.07] text-teal hover:bg-teal/[0.13]'
      }`}
    >
      {label}
    </button>
  );
}

/** How many of the tags not yet picked are offered under the box. */
const TAG_SUGGESTIONS = 12;

/** A tag's name as typed or stored, for matching: no leading #, no spaces around it, any case. */
function foldTag(text: string): string {
  return text.trim().replace(/^#+/, '').trim().toLocaleLowerCase();
}

type TagPickerProps = {
  value: string[];
  onChange: (ids: string[]) => void;
};

/**
 * Tags: the user's own labels, separate from categories. The picked ones sit in the box as removable chips; typing
 * filters the others offered under it, and a name no tag has yet can be made on the spot. Enter picks the tag the
 * text names (or the only one it matches), or makes the new one; Backspace in an empty box takes off the last tag.
 */
export function TagPicker({ value, onChange }: TagPickerProps) {
  const t = useT(messages);
  const tags = useTags();
  const create = useCreateTag();
  const [query, setQuery] = useState('');
  const inputId = useId();
  const suggestionsId = useId();
  const errorId = `${inputId}-error`;

  const all = tags.data ?? [];
  const needle = foldTag(query);
  const picked = value.flatMap((id) => all.find((tag) => tag.id === id) ?? []);
  const matches = all.filter((tag) => !value.includes(tag.id) && foldTag(tag.name).includes(needle));
  const exact = all.find((tag) => foldTag(tag.name) === needle);
  const canCreate = needle !== '' && exact === undefined;
  const full = value.length >= MAX_TAGS;
  const name = query.trim().replace(/^#+/, '').trim();

  const createError =
    create.error === null
      ? null
      : create.error instanceof ApiError && create.error.code === 'duplicate_name'
        ? t.tagTaken(create.variables?.name ?? '')
        : t.createTagFailed;

  function add(id: string) {
    if (!value.includes(id) && !full) onChange([...value, id]);
    setQuery('');
    create.reset();
  }

  // A create that waits in the offline queue is picked at once (the tag is already in the list); the one that
  // finishes later must not pick it a second time.
  const finished = useRef<string | null>(null);
  function finishTag(tag: TagView) {
    if (finished.current === tag.id) return;
    finished.current = tag.id;
    add(tag.id);
  }

  useWhenQueued(
    create,
    () => {
      if (create.variables) finishTag({ id: create.variables.id, name: create.variables.name, uses: 0 });
    },
    { quiet: true },
  );

  function make() {
    const parsed = TagName.safeParse(query);
    if (!parsed.success || create.isPending || full) return;
    create.mutate({ id: newId(), name: parsed.data }, { onSuccess: finishTag });
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' && query !== '') {
      event.preventDefault();
      event.stopPropagation();
      setQuery('');
      return;
    }
    if (event.key === 'Backspace' && query === '' && value.length > 0) {
      onChange(value.slice(0, -1));
      return;
    }
    if (event.key !== 'Enter') return;
    // Enter here never sends the whole form.
    event.preventDefault();
    if (needle === '') return;
    const only = exact ?? (matches.length === 1 ? matches[0] : undefined);
    if (only) add(only.id);
    else if (canCreate) make();
  }

  const offered = matches.slice(0, TAG_SUGGESTIONS);
  const describedBy = [offered.length > 0 || canCreate ? suggestionsId : null, createError ? errorId : null]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="min-w-0">
      <label htmlFor={inputId} className="text-sm font-medium text-ink">
        {t.tags}
      </label>
      <div className="mt-1.5 flex min-h-12 flex-wrap items-center gap-1.5 rounded-[14px] border border-teal/55 bg-white px-2 py-1.5 focus-within:border-teal focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-teal">
        {picked.map((tag) => (
          <span
            key={tag.id}
            className="inline-flex h-8 max-w-full min-w-0 items-center gap-0.5 rounded-full bg-teal/[0.09] pr-1 pl-2.5 text-sm font-semibold text-teal"
          >
            <span className="truncate">#{tag.name}</span>
            <button
              type="button"
              aria-label={t.removeTag(tag.name)}
              onClick={() => onChange(value.filter((id) => id !== tag.id))}
              className="relative grid size-6 shrink-0 place-items-center rounded-full outline-offset-1 after:absolute after:-inset-2.5 hover:bg-teal/15 focus-visible:outline-2 focus-visible:outline-teal"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5">
                <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
              </svg>
            </button>
          </span>
        ))}
        <input
          id={inputId}
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={41}
          disabled={full}
          placeholder={full ? t.tagsFull : value.length === 0 ? t.tagPlaceholder : ''}
          aria-describedby={describedBy || undefined}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (create.error !== null) create.reset();
          }}
          onKeyDown={onKey}
          className="h-8 min-w-32 flex-1 bg-transparent px-1.5 text-base text-ink outline-none placeholder:text-ink/72 disabled:cursor-not-allowed"
        />
      </div>
      {createError && (
        <p id={errorId} role="alert" className="mt-1.5 text-sm text-pomegranate">
          {createError}
        </p>
      )}
      {!full && (offered.length > 0 || canCreate) && (
        <div id={suggestionsId} role="group" aria-label={t.tagSuggestions} className="mt-2 flex flex-wrap gap-1.5">
          {canCreate && (
            <button
              type="button"
              onClick={make}
              disabled={create.isPending}
              className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-dashed border-teal/55 bg-teal/[0.04] px-3.5 text-sm font-semibold text-teal outline-offset-2 hover:bg-teal/[0.09] focus-visible:outline-2 focus-visible:outline-teal disabled:opacity-60"
            >
              <PlusIcon />
              <span className="truncate">{create.isPending ? t.creatingTag : t.createTag(name)}</span>
            </button>
          )}
          {offered.map((tag) => (
            <button
              key={tag.id}
              type="button"
              onClick={() => add(tag.id)}
              className="inline-flex min-h-11 max-w-full items-center rounded-full bg-mist px-3.5 text-sm font-medium text-ink outline-offset-2 hover:bg-ink/10 focus-visible:outline-2 focus-visible:outline-teal"
            >
              <span className="truncate">#{tag.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
