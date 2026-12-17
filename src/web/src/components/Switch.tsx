import { useId, type ReactNode } from 'react';

type SwitchProps = {
  label: string;
  /** Quiet text under the label; a screen reader reads it with the switch. */
  hint?: ReactNode;
  checked: boolean;
  onChange(next: boolean): void;
  disabled?: boolean;
};

/** An on and off switch: a native checkbox with the switch role, so the keyboard and screen readers treat it as one. */
export function Switch({ label, hint, checked, onChange, disabled }: SwitchProps) {
  const labelId = useId();
  const hintId = useId();

  return (
    <label className="group flex min-h-12 items-center justify-between gap-4">
      <span>
        <span id={labelId} className="block text-base font-medium text-ink">
          {label}
        </span>
        {hint && (
          <span id={hintId} className="block text-sm text-ink/72">
            {hint}
          </span>
        )}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        aria-labelledby={labelId}
        aria-describedby={hint ? hintId : undefined}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className="relative h-8 w-14 shrink-0 rounded-full border border-teal/55 bg-white transition-colors group-has-[:checked]:border-teal group-has-[:checked]:bg-teal group-has-[:disabled]:opacity-60 group-hover:group-has-[:enabled]:border-teal group-hover:group-has-[:enabled]:shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-teal)_12%,transparent)] group-has-[:focus-visible]:outline-2 group-has-[:focus-visible]:outline-offset-2 group-has-[:focus-visible]:outline-teal"
      >
        <span className="absolute top-0.5 left-0.5 size-6 rounded-full bg-teal transition-transform group-has-[:checked]:translate-x-6 group-has-[:checked]:bg-white" />
      </span>
    </label>
  );
}
