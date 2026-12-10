import type { Currency } from '@board/shared';
import {
  useId,
  type ComponentProps,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
} from 'react';

// The fields and buttons the sheets share. Every field has a visible label, an optional hint on the
// right of it (a currency code, say) and an error under it; both are read out with the field.

const CONTROL =
  'block w-full rounded-xl border border-caspian/55 bg-surface px-3.5 text-ink placeholder:text-ink/65 focus:border-caspian focus:outline-2 focus:-outline-offset-2 focus:outline-caspian disabled:opacity-50 aria-invalid:border-pomegranate';
const REGULAR = 'h-12 text-base';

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
          <span id={hintId} className="num text-sm text-ink/65">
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

type AmountInputProps = ControlProps & {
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
  ...control
}: AmountInputProps) {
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
        className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-sm font-medium text-ink/65"
      >
        {currency}
      </span>
    </div>
  );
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
        className={`${CONTROL} ${compact ? 'h-11 text-sm' : REGULAR} appearance-none pr-10`}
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
  options: Option[];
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
        className="mt-1.5 flex h-12 gap-1 rounded-full border border-caspian/55 bg-surface p-1"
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
            <span className="flex h-full cursor-pointer items-center justify-center rounded-full px-3 text-base font-medium text-ink peer-checked:bg-caspian peer-checked:text-surface peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-caspian">
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

const BUTTON_CLASS =
  'h-12 rounded-full px-6 text-base font-semibold outline-offset-2 focus-visible:outline-2 focus-visible:outline-caspian disabled:opacity-60';

export const PRIMARY_BUTTON_CLASS = `${BUTTON_CLASS} bg-caspian text-surface active:bg-caspian/90`;
export const SECONDARY_BUTTON_CLASS = `${BUTTON_CLASS} border border-caspian/60 text-caspian active:bg-caspian/10`;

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
