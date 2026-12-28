import type { Currency } from '@magnetary/shared';
import { useId, type ComponentProps, type ReactNode, type Ref, type SelectHTMLAttributes } from 'react';

// The fields and buttons the sheets share. Every field has a visible label, an optional hint on the
// right of it (a currency code, say) and an error under it; both are read out with the field.

const CONTROL =
  'block w-full border bg-white px-3.5 text-ink placeholder:text-ink/72 focus:border-teal focus:outline-2 focus:-outline-offset-2 focus:outline-teal disabled:opacity-50 aria-invalid:border-pomegranate';
const FIELD = 'rounded-[14px] border-teal/55';
const REGULAR = `h-12 text-base ${FIELD}`;

/** What `Field` hands its control so the label, hint and error are tied to it. */
export type ControlProps = {
  id: string;
  'aria-invalid': true | undefined;
  'aria-describedby': string | undefined;
};

type FieldProps = {
  label: string;
  hint?: string;
  error?: string | null;
  children: (control: ControlProps) => ReactNode;
};

/** The label, hint and error around one control, wired to it with `for` and `aria-describedby`. */
export function Field({ label, hint, error, children }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ');

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
        {hint && (
          <span id={hintId} className="num text-sm text-ink/72">
            {hint}
          </span>
        )}
      </div>
      <div className="mt-1.5">
        {children({
          id,
          'aria-invalid': error ? true : undefined,
          'aria-describedby': describedBy || undefined,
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

/** A text box in the shared look; `className` adds to it. */
export function TextInput({ className = '', ...props }: ComponentProps<'input'>) {
  return <input {...props} className={`${CONTROL} ${REGULAR} ${className}`} />;
}

/** A multi-line box in the shared look; it grows with what is typed. */
export function TextArea({ className = '', ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea {...props} className={`${CONTROL} ${FIELD} min-h-24 py-3 text-base field-sizing-content ${className}`} />
  );
}

type AmountInputProps = ControlProps & {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  /** The currency the amount is typed in, or % for a share, shown at the end of the field. */
  currency: Currency | '%';
  disabled?: boolean;
  inputRef?: Ref<HTMLInputElement>;
};

/** A money field: decimal keypad on a phone, the currency code at its end. */
export function AmountInput({ value, onChange, onBlur, currency, disabled, inputRef, ...control }: AmountInputProps) {
  return (
    <div className="relative">
      <TextInput
        {...control}
        ref={inputRef}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        className="num pr-14"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-sm font-medium text-ink/72"
      >
        {currency}
      </span>
    </div>
  );
}

/** What a select looks like in each size: a field, a compact field, or a white pill for filters. */
const SELECT_SIZE = {
  regular: REGULAR,
  compact: `h-11 text-sm ${FIELD}`,
  pill: 'h-11 rounded-full border-transparent pl-4 text-sm font-semibold',
};

/** A select with its own chevron, so it looks the same on every phone. `compact` and `pill` are for filters. */
export function Select({
  children,
  compact = false,
  pill = false,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { compact?: boolean; pill?: boolean }) {
  const size = pill ? SELECT_SIZE.pill : compact ? SELECT_SIZE.compact : SELECT_SIZE.regular;
  return (
    <div className="relative">
      <select {...props} className={`${CONTROL} ${size} appearance-none pr-10`}>
        {children}
      </select>
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-teal"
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

type TextFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string | null;
  /** 'decimal' brings up the number pad; leave it out where a minus sign must be typeable. */
  inputMode?: 'decimal' | 'numeric';
  placeholder?: string;
  /** Amounts: tabular digits. */
  numeric?: boolean;
};

export function TextField({
  label,
  value,
  onChange,
  hint,
  error,
  inputMode,
  placeholder,
  numeric = false,
}: TextFieldProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(control) => (
        <TextInput
          {...control}
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          inputMode={inputMode}
          placeholder={placeholder}
          autoComplete="off"
          className={numeric ? 'num' : ''}
        />
      )}
    </Field>
  );
}

export type Option = { value: string; label: string };

type SelectFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  hint?: string;
  error?: string | null;
};

export function SelectField({ label, value, onChange, options, hint, error }: SelectFieldProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(control) => (
        <Select {...control} value={value} onChange={(event) => onChange(event.target.value)}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

type SegmentedProps = {
  legend: string;
  value: string;
  onChange: (value: string) => void;
  /** `emoji` stands before the label, for the eye only. */
  options: (Option & { emoji?: string })[];
};

/** A few exclusive choices as one pill: native radios, so the arrow keys move between them. */
export function Segmented({ legend, value, onChange, options }: SegmentedProps) {
  const name = useId();
  const legendId = useId();

  return (
    <div>
      <p id={legendId} className="text-sm font-medium text-ink">
        {legend}
      </p>
      <div
        role="radiogroup"
        aria-labelledby={legendId}
        className="mt-1.5 flex h-12 gap-1 rounded-full border border-teal/55 bg-white p-1"
      >
        {options.map((option) => (
          <label key={option.value} className="relative -my-1 flex-1 py-1">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="peer sr-only"
            />
            <span className="flex h-full cursor-pointer items-center justify-center gap-2 rounded-full px-3 text-base font-medium text-ink peer-[:not(:checked)]:hover:bg-ink/7 peer-checked:bg-ink peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-teal">
              {option.emoji && <span aria-hidden="true">{option.emoji}</span>}
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

const BUTTON_CLASS =
  'h-12 rounded-full px-6 text-base font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal disabled:opacity-60';

export const PRIMARY_BUTTON_CLASS = `${BUTTON_CLASS} bg-teal text-white active:bg-teal/90`;
export const SECONDARY_BUTTON_CLASS = `${BUTTON_CLASS} bg-white text-ink ring-1 ring-ink/20 active:bg-mist`;
/**
 * The quiet action on a white tile (New category, Add a bill, Unarchive, Refresh): a soft teal pill with teal text,
 * darker on hover. Every secondary action in the app looks like this.
 */
export const TILE_PILL_CLASS =
  'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-teal/[0.07] px-4 text-sm font-semibold whitespace-nowrap text-teal outline-offset-2 transition-colors hover:bg-teal/[0.13] focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/[0.18] disabled:opacity-60';

/** The same pill for an action that deletes: pomegranate instead of teal. */
export const DANGER_PILL_CLASS =
  'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-pomegranate/[0.07] px-4 text-sm font-semibold whitespace-nowrap text-pomegranate outline-offset-2 transition-colors hover:bg-pomegranate/[0.13] focus-visible:outline-2 focus-visible:outline-pomegranate active:bg-pomegranate/[0.18] disabled:opacity-60';

/** A plus sign for the actions that add something (New category, Add a bill). */
export function PlusIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" stroke="currentColor">
      <path d="M8 3.5v9M3.5 8h9" strokeWidth={2} strokeLinecap="round" />
    </svg>
  );
}

/** A small main action beside an error message (Try again): teal on mist, white or butter, 44 px tall. */
export const RETRY_PILL_CLASS =
  'inline-flex min-h-11 items-center rounded-full bg-teal px-5 text-sm font-semibold text-white outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/90 disabled:opacity-60';

type PrimaryButtonProps = {
  pending: boolean;
  label: string;
  pendingLabel: string;
  /** Held back while the form cannot be sent, whatever is pending. */
  disabled?: boolean;
};

/** The sheet's one main action: it says what it is doing while it works and can't be tapped twice. */
export function SubmitButton({ pending, label, pendingLabel, disabled = false }: PrimaryButtonProps) {
  return (
    <button type="submit" disabled={pending || disabled} className={`mt-2 ${PRIMARY_BUTTON_CLASS}`}>
      {pending ? pendingLabel : label}
    </button>
  );
}

/** A failed save, under the main button of the sheet that is still open. */
export function SaveAlert({ message }: { message: string | null }) {
  if (message === null) return null;
  return (
    <p role="alert" className="text-sm text-pomegranate">
      {message}
    </p>
  );
}

/** A row of tabs as one white pill (Monthly bills | Analytics, Week | Month | Year). Sized to its labels. */
export const SEGMENTED_CLASS = 'inline-flex max-w-full gap-1 rounded-full bg-white p-1';

/** One tab of a `SEGMENTED_CLASS` row: ink when chosen, quiet otherwise. */
export function segmentClass(active: boolean): string {
  return `min-h-10 rounded-full px-4 text-sm font-semibold whitespace-nowrap outline-offset-2 transition-colors focus-visible:outline-2 focus-visible:outline-teal ${
    active ? 'bg-ink text-white' : 'text-ink/72 hover:bg-mist hover:text-ink'
  }`;
}

/** A link or button beside a page's title (Templates, All bills): the tile pill's look, white on the gray page. */
export const PAGE_ACTION_CLASS =
  'inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold whitespace-nowrap text-teal ring-1 ring-teal/10 outline-offset-2 transition-colors hover:bg-teal/[0.05] hover:ring-teal/25 focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/[0.1] disabled:opacity-60';

/** A page's title. */
export const PAGE_TITLE_CLASS = 'text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ink';
