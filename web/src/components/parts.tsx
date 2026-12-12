import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';

type SectionProps = {
  title: string;
  /** A short note on the right of the heading, such as "1 of 4 paid". */
  aside?: string;
  busy?: boolean;
  children: ReactNode;
};

/** A board section: a quiet heading over its rows, lined up with the check boxes below it. */
export function Section({ title, aside, busy = false, children }: SectionProps) {
  const titleId = useId();

  return (
    <section aria-labelledby={titleId} aria-busy={busy || undefined}>
      <div className="mb-1 flex items-baseline justify-between gap-4 px-2">
        <h2 id={titleId} className="text-lg font-semibold text-ink">
          {title}
        </h2>
        {aside && <p className="num text-sm text-ink/72">{aside}</p>}
      </div>
      {children}
    </section>
  );
}

const SKELETON_WIDTHS = ['58%', '40%', '50%', '34%'];

/** Still placeholder rows while a section loads: no spinner, no shimmer. */
export function SkeletonRows({ count }: { count: number }) {
  return (
    <div aria-hidden="true">
      {SKELETON_WIDTHS.slice(0, count).map((width) => (
        <div key={width} className="flex min-h-12 items-center gap-3 px-2">
          <span className="size-6 shrink-0 rounded-md bg-ink/8" />
          <span className="h-3 rounded-full bg-ink/8" style={{ width }} />
        </div>
      ))}
    </div>
  );
}

type LoadErrorProps = {
  message: string;
  onRetry: () => void;
  retrying: boolean;
};

/** Says what didn't load and offers to ask again. */
export function LoadError({ message, onRetry, retrying }: LoadErrorProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-2 py-3">
      <p className="text-base text-ink">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        disabled={retrying}
        className="min-h-11 rounded-full border border-teal/60 px-4 text-sm font-semibold text-teal outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/10 disabled:opacity-60"
      >
        {retrying ? 'Trying…' : 'Try again'}
      </button>
    </div>
  );
}

/** A way back up one level: a link of 44 px height with a chevron, for the top of a page. */
export function BackLink({ to, children }: { to: string; children: string }) {
  return (
    <Link
      to={to}
      className="-ml-1 inline-flex min-h-11 items-center gap-1 self-start rounded-full pr-3 pl-1 text-sm font-semibold text-teal outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4">
        <path
          d="m12 4-6 6 6 6"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {children}
    </Link>
  );
}
