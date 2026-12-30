import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useT } from '../lib/i18n';
import { RETRY_PILL_CLASS } from './formControls';
import { messages } from './messages';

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

/** Still placeholder rows while a section loads, shaped like check rows and light enough for mist, white and butter. */
export function SkeletonRows({ count }: { count: number }) {
  return (
    <div aria-hidden="true">
      {SKELETON_WIDTHS.slice(0, count).map((width) => (
        <div key={width} className="flex min-h-12 items-center gap-3 px-2">
          <span className="size-[22px] shrink-0 rounded-[7px] bg-ink/10" />
          <span className="h-3 rounded-full bg-ink/10" style={{ width }} />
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
  const t = useT(messages);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-2 py-3">
      <p className="text-base text-ink">{message}</p>
      <button type="button" onClick={onRetry} disabled={retrying} className={RETRY_PILL_CLASS}>
        {retrying ? t.trying : t.tryAgain}
      </button>
    </div>
  );
}

/** A way back up one level, at the top left of a page: a white pill of 44 px height with a chevron and where it goes. */
export function BackLink({ to, children }: { to: string; children: string }) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-full bg-white pr-4 pl-3 text-sm font-semibold text-ink ring-1 ring-ink/10 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-track"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 text-teal">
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

/** Cards three to a row on a desktop, two on a tablet, one on a phone. */
export const CARD_GRID = 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3';

/** The empty card at the end of a grid of cards that adds another: a dashed outline the shape of the cards beside it. */
export function AddCard({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-full min-h-[120px] w-full sm:min-h-[196px] flex-col items-center justify-center gap-2 rounded-[20px] border-2 border-dashed border-ink/18 text-base font-semibold text-ink/72 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-track"
    >
      <span
        aria-hidden="true"
        className="grid size-10 place-items-center rounded-full bg-white text-2xl leading-none text-teal"
      >
        +
      </span>
      {children}
    </button>
  );
}
