import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';

export type TileTone = 'plain' | 'white' | 'teal' | 'ink' | 'butter' | 'blush' | 'lilac' | 'mint';

/* The tone sets the background and the text color; the label sits under it at 72 % (75 % on the dark tiles, which keep their light-mode colors in dark mode: `tile-dark`). */
const TONE: Record<TileTone, { surface: string; label: string }> = {
  plain: { surface: 'text-ink', label: 'text-ink/72' },
  white: { surface: 'bg-white text-ink', label: 'text-ink/72' },
  teal: { surface: 'bg-teal tile-dark text-white', label: 'text-white/75' },
  ink: { surface: 'bg-night tile-dark text-white', label: 'text-white/75' },
  butter: { surface: 'bg-butter text-ink', label: 'text-ink/72' },
  blush: { surface: 'bg-blush text-ink', label: 'text-ink/72' },
  lilac: { surface: 'bg-lilac text-ink', label: 'text-ink/72' },
  mint: { surface: 'bg-mint text-ink', label: 'text-ink/72' },
};

type TileFrameProps = {
  title: string;
  /**
   * Where the tile opens. The whole tile is the tap target; anything interactive inside it needs `relative z-10`.
   * Ignored with `hideTitle`, which would leave a link that cannot be seen.
   */
  to?: string;
  tone?: TileTone;
  /** Names the tile for a screen reader only, for a tile whose content speaks for itself. */
  hideTitle?: boolean;
  /** `label` is a small caption (the default); `heading` is the 16 px / 800 title of a chart tile. */
  titleStyle?: 'label' | 'heading';
  /** A short note on the right of the title, such as "2 of 5 paid". */
  aside?: string;
  /** Marks the tile as loading for a screen reader. */
  busy?: boolean;
  /** Added after the default shape (`rounded-[26px] p-3.5`); override it with the `!` modifier. */
  className?: string;
  children: ReactNode;
};

/** One tile of Home: a colored, rounded section named by its title, which is a link when the tile opens a page. */
export function TileFrame({
  title,
  to,
  tone = 'white',
  hideTitle,
  titleStyle = 'label',
  aside,
  busy,
  className,
  children,
}: TileFrameProps) {
  const titleId = useId();
  const { surface, label } = TONE[tone];
  const titleClass = titleStyle === 'heading' ? 'text-base font-extrabold' : `text-xs font-semibold ${label}`;
  // A long title wraps before it reaches the note on its right.
  const titleRoom = aside === undefined ? '' : ' pr-24';

  return (
    <section
      aria-labelledby={titleId}
      aria-busy={busy || undefined}
      className={`relative h-full min-w-0 rounded-[26px] p-3.5 ${surface} ${
        to !== undefined && !hideTitle ? 'card-link' : ''
      } ${className ?? ''}`}
    >
      <h2 id={titleId} className={hideTitle ? 'sr-only' : titleClass + titleRoom}>
        {to === undefined || hideTitle ? (
          title
        ) : (
          // The link's own box is 44 px tall, as a thumb needs; its stretched ::after makes the whole tile tappable.
          <Link
            to={to}
            className="card-link-target -my-3.5 inline-flex min-h-11 min-w-11 items-center outline-offset-4 after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-2 focus-visible:outline-current"
          >
            {title}
          </Link>
        )}
      </h2>
      {aside !== undefined && (
        <p className={`num num-public absolute top-3.5 right-3.5 text-xs font-semibold ${label}`}>{aside}</p>
      )}
      {children}
    </section>
  );
}
