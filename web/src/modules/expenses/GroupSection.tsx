import { useId, type ReactNode } from 'react';

type GroupSectionProps = {
  label: string;
  count: number;
  children: ReactNode;
};

/** One category’s bills under its name and how many there are. The rows are the `li`s passed in. */
export function GroupSection({ label, count, children }: GroupSectionProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="pt-2 first:pt-0">
      <h3 id={headingId} className="flex items-baseline gap-2 px-2 pt-2 pb-1 text-sm font-extrabold text-ink">
        {label}
        <span className="num num-public text-xs font-semibold text-ink/72">{count}</span>
      </h3>
      <ul aria-labelledby={headingId}>{children}</ul>
    </section>
  );
}
